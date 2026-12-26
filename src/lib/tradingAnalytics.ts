import {
  DEFAULT_SESSION_LABEL,
  type Asset,
  type DrawdownType,
  type Portfolio,
  type System,
  type Trade,
} from "@/types/trading";

/**
 * RACHA · MOTOR ESTADÍSTICO (Fase 2)
 * ============================================================================
 * Funciones puras, sin dependencias del navegador ni de Supabase. Reciben las
 * operaciones del portafolio activo, el portafolio y los activos marcados como
 * activos en la simulación, y devuelven todas las métricas listas para pintar.
 *
 * Decisiones y convenciones (importantes para leer los números):
 *
 *  · Universo: solo cuentan las operaciones cuya sesión configurada pertenece
 *    a `assets` (las sesiones activas en la simulación). La identidad principal
 *    es `system_asset_id`; si falta, se conserva el respaldo legado por
 *    `(system_id, asset_id, sesion)`. Las sesiones pausadas/eliminadas se
 *    excluyen y se informan en `meta`.
 *
 *  · Orden canónico: fecha_operativa ↑, orden_intradia del activo ↑,
 *    created_at ↑, id ↑.
 *
 *  · 1R en dinero = equity × riesgo_por_operacion si interes_compuesto = true;
 *    si es false, 1R = capital_base × riesgo_por_operacion. Con interés
 *    compuesto, cada operación arriesga el mismo % del equity disponible antes
 *    de ella; por eso el equity en $ se multiplica por (1 + R × riesgo).
 *
 *  · Curva diaria: un punto por cada fecha operativa con operaciones (días de
 *    actividad), ordenada de forma ascendente. No se rellenan días sin trades.
 *    Rentabilidades diarias en R = suma de resultado_r del día.
 *    Desviación estándar = muestral (n − 1); desviación a la baja = sqrt(Σ
 *    min(0, r)² / n) con MAR = 0; Sharpe y Sortino se anualizan con √252 y
 *    rentabilidad libre de riesgo 0. Si no hay muestra suficiente o el
 *    denominador es cero, el resultado es null (nunca NaN/Infinity).
 *
 *  · Salud de la cuenta: se valúa a la fecha de HOY en America/Bogota. Solo
 *    cuentan las operaciones con fecha_operativa <= hoy; las que tienen fecha
 *    operativa futura (p. ej. un activo con desplazamiento_dia = 1 operado hoy)
 *    quedan pendientes y se informan en `accountHealth.pendingFutureTrades`.
 *    El drawdown diario actual es la pérdida desde el equity de inicio de hoy.
 *    El drawdown total estático se mide contra capital_base; el trailing,
 *    contra el máximo equity alcanzado. Los límites porcentuales se aplican
 *    sobre esa misma referencia. `remainingR` convierte el margen restante a R
 *    usando el riesgo por R vigente (al equity actual).
 *
 *  · El drawdown máximo de la sección diaria se calcula con cierres diarios;
 *    el drawdown diario "actual" incluye el mínimo intradía observable con las
 *    operaciones de hoy (orden created_at) para saber si se tocó el límite.
 *
 *  · Percentil 5 y mediana: interpolación lineal (equivalente a PERCENTILE.INC
 *    en hojas de cálculo) sobre los R diarios.
 */

export const BOGOTA_TIME_ZONE = "America/Bogota" as const;
export const ANNUALIZATION_DAYS = 252 as const;

const DAY_MS = 86_400_000;
const EPSILON = 1e-9;

/* ========================================================================== */
/*  Tipos de entrada                                                          */
/* ========================================================================== */

export type AnalyticsPortfolio = Pick<
  Portfolio,
  | "id"
  | "nombre"
  | "capital_base"
  | "riesgo_por_operacion"
  | "interes_compuesto"
  | "moneda"
  | "max_daily_dd_pct"
  | "max_total_dd_pct"
  | "tipo_dd_total"
> & {
  /**
   * Corte operativo opcional de la cuenta (YYYY-MM-DD). Si está presente, el
   * motor ignora las operaciones anteriores a esa fecha. Ausente o null =
   * todo el historial (compatibilidad con llamadas anteriores).
   */
  fecha_inicio?: string | null;
  /**
   * Prop Firm: corte opcional de la etapa o ciclo vigente. Si existe, tiene
   * prioridad sobre `fecha_inicio` (COALESCE), igual que en el seguimiento.
   */
  prop_fecha_inicio_etapa?: string | null;
};

export type SimulationAsset = Pick<
  Asset,
  "id"
> & {
  simbolo: string;
  rr_objetivo: number;
  desplazamiento_dia: number;
  orden_intradia: number;
  /**
   * Sistema operativo al que pertenece este activo. El vínculo
   * `system_asset_id` identifica la sesión concreta; ya no basta el par
   * (system_id, asset_id) porque un símbolo puede operar en varias sesiones.
   * Opcional solo por compatibilidad con el motor anterior.
   */
  system_id?: string | null;
  /** Id de la configuración `system_assets` que representa esta sesión. */
  system_asset_id?: number | null;
  /** Etiqueta de sesión visible; «Única» cuando el origen es legado. */
  sesion?: string;
  /** Si se incluye false, el activo no se considera dentro de la simulación. */
  activo_en_simulacion?: boolean;
};

export type AnalyticsTrade = Pick<
  Trade,
  | "id"
  | "asset_id"
  | "fecha_operativa"
  | "resultado_r"
  | "rr_planificado"
  | "created_at"
> & {
  /** Sistema operativo de la operación. Sin él se conserva el comportamiento por asset_id. */
  system_id?: string | null;
  /** Configuración de sesión que originó la operación (clave principal). */
  system_asset_id?: number | null;
  /** Etiqueta de sesión; respaldo cuando no hay system_asset_id. */
  sesion?: string | null;
  /** Opcional: respaldo si el activo no está en la lista de simulación. */
  asset?: { id: number; simbolo: string; orden_intradia?: number } | null;
};

export type TradingAnalyticsInput = {
  trades: readonly AnalyticsTrade[];
  portfolio: AnalyticsPortfolio;
  /**
   * Activos marcados como activos en la simulación. Si pasas los vínculos de
   * portfolio_assets, puedes usar `simulationAssetsFromLinks` para convertirlos.
   * Para el modelo de Bitácora Maestra usa `buildSimulationAssetsForRules`.
   */
  assets: readonly SimulationAsset[];
  /** Inyectable para pruebas; por defecto, el instante actual. */
  now?: Date | string | number;
};

/** Convierte los vínculos activos de portfolio_assets en la lista que espera el motor. */
export function simulationAssetsFromLinks(
  links: readonly {
    activo_en_simulacion: boolean;
    asset: {
      id: number;
      simbolo: string;
      rr_objetivo: number;
      desplazamiento_dia: number;
      orden_intradia: number;
    };
  }[],
): SimulationAsset[] {
  return links
    .filter((link) => link.activo_en_simulacion)
    .map((link) => ({ ...link.asset, activo_en_simulacion: true }));
}

/**
 * Clave interna del par sistema + activo. Los datos antiguos sin `system_id`
 * comparten la misma clave vacía, de modo que el motor sigue siendo compatible.
 */
function simulationPairKey(systemId: unknown, assetId: unknown): string {
  const systemPart =
    systemId === null || systemId === undefined || systemId === ""
      ? ""
      : String(systemId);
  return `${systemPart}::${Number(assetId)}`;
}

type SessionIdentity = {
  system_id?: string | null;
  system_asset_id?: number | null;
  sesion?: string | null;
};

/**
 * Clave interna de una sesión configurada. `system_asset_id` es la identidad
 * principal; el respaldo reproduce la clave histórica sistema + activo y, si
 * existe, añade la etiqueta de sesión para no mezclar horarios sin id.
 */
function simulationSessionKey(
  systemId: unknown,
  assetId: unknown,
  systemAssetId?: unknown,
  sesion?: unknown,
): string {
  const linkId = Number(systemAssetId);
  if (Number.isFinite(linkId) && linkId > 0) return `sa:${Math.trunc(linkId)}`;

  const legacy = simulationPairKey(systemId, assetId);
  const rawSession = typeof sesion === "string" ? sesion.trim() : "";
  return rawSession ? `${legacy}::${rawSession}` : legacy;
}

function identityOf(entity: SessionIdentity, assetId: unknown): string {
  return simulationSessionKey(
    entity.system_id,
    assetId,
    entity.system_asset_id,
    entity.sesion,
  );
}

function normalizedSessionLabel(value: unknown): string {
  return typeof value === "string" && value.trim() ? value.trim() : DEFAULT_SESSION_LABEL;
}

/* ========================================================================== */
/*  Fecha / hora en America/Bogota y fecha operativa automática               */
/* ========================================================================== */

export type BogotaDateTime = {
  timeZone: typeof BOGOTA_TIME_ZONE;
  /** Fecha calendario en Bogotá: YYYY-MM-DD. */
  date: string;
  /** Hora en Bogotá: HH:mm:ss (24 h). */
  time: string;
  /** Instante local de Bogotá con su offset fijo -05:00. */
  dateTime: string;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

export type OperationalDateInfo = {
  timeZone: typeof BOGOTA_TIME_ZONE;
  bogotaDate: string;
  bogotaTime: string;
  bogotaDateTime: string;
  offsetDays: number;
  /** Fecha que debe guardarse en trades.fecha_operativa: YYYY-MM-DD. */
  operationalDate: string;
};

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function normalizeNow(value?: Date | string | number): Date {
  if (value === undefined) return new Date();
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

/**
 * Fecha y hora actuales en America/Bogota, independientes de la zona horaria
 * del servidor o del navegador. Colombia no aplica horario de verano (UTC−5).
 */
export function getBogotaDateTime(now: Date | string | number = new Date()): BogotaDateTime {
  const date = normalizeNow(now);

  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: BOGOTA_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes): number => {
    const found = parts.find((part) => part.type === type)?.value;
    if (!found) throw new RangeError(`No se pudo leer la parte «${type}» de la fecha de Bogotá.`);
    return Number(found);
  };

  const year = read("year");
  const month = read("month");
  const day = read("day");
  const hour = read("hour") % 24;
  const minute = read("minute");
  const second = read("second");

  const isoDate = `${String(year).padStart(4, "0")}-${pad2(month)}-${pad2(day)}`;
  const isoTime = `${pad2(hour)}:${pad2(minute)}:${pad2(second)}`;

  return {
    timeZone: BOGOTA_TIME_ZONE,
    date: isoDate,
    time: isoTime,
    dateTime: `${isoDate}T${isoTime}-05:00`,
    year,
    month,
    day,
    hour,
    minute,
    second,
  };
}

/** Valida que una cadena sea una fecha calendario real con formato YYYY-MM-DD. */
export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const [year, month, day] = value.split("-").map(Number);
  if (month < 1 || month > 12 || day < 1) return false;

  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

/**
 * Normaliza la fecha de inicio operativa de una cuenta. Devuelve `null` cuando
 * no hay corte configurado (o el valor recibido no es una fecha ISO válida),
 * de modo que la cuenta conserva todo el historial.
 */
export function normalizePortfolioStartDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return isValidIsoDate(trimmed) ? trimmed : null;
}

/**
 * Corte operativo efectivo de una cuenta:
 * `COALESCE(prop_fecha_inicio_etapa, fecha_inicio)`. Se usa en el motor
 * estadístico y en el Monte Carlo para que una etapa/ciclo Prop Firm no
 * arrastre operaciones anteriores.
 */
export function normalizeEffectivePortfolioStartDate(portfolio: unknown): string | null {
  if (portfolio === null || typeof portfolio !== "object") return null;
  const row = portfolio as { fecha_inicio?: unknown; prop_fecha_inicio_etapa?: unknown };
  return (
    normalizePortfolioStartDate(row.prop_fecha_inicio_etapa) ??
    normalizePortfolioStartDate(row.fecha_inicio)
  );
}

/**
 * Una operación pertenece a la ventana operativa de la cuenta cuando su
 * `fecha_operativa` es igual o posterior a `fecha_inicio`. Sin corte (null,
 * undefined o inválido) entran todas. El corte es inclusivo: el día indicado
 * ya cuenta para la cuenta.
 */
export function isTradeIncludedByPortfolioStartDate(
  trade: Pick<AnalyticsTrade, "fecha_operativa">,
  fechaInicio: string | null | undefined,
): boolean {
  const cutoff = normalizePortfolioStartDate(fechaInicio);
  if (!cutoff) return true;
  const tradeDate = String(trade.fecha_operativa ?? "");
  return isValidIsoDate(tradeDate) && tradeDate >= cutoff;
}

/**
 * Filtra una lista de operaciones por el corte operativo de la cuenta sin
 * mutar la original. Sin corte devuelve una copia con todas las operaciones.
 */
export function filterTradesByPortfolioStartDate<
  T extends Pick<AnalyticsTrade, "fecha_operativa">,
>(trades: readonly T[], fechaInicio: string | null | undefined): T[] {
  const cutoff = normalizePortfolioStartDate(fechaInicio);
  if (!cutoff) return [...trades];
  return trades.filter((trade) => isTradeIncludedByPortfolioStartDate(trade, cutoff));
}

/** Cuenta las operaciones que quedarían excluidas por el corte de la cuenta. */
export function countTradesExcludedByPortfolioStartDate<
  T extends Pick<AnalyticsTrade, "fecha_operativa">,
>(trades: readonly T[], fechaInicio: string | null | undefined): number {
  const cutoff = normalizePortfolioStartDate(fechaInicio);
  if (!cutoff) return 0;
  let excluded = 0;
  for (const trade of trades) {
    if (!isTradeIncludedByPortfolioStartDate(trade, cutoff)) excluded += 1;
  }
  return excluded;
}

function isoDateToUtcMs(value: string): number {
  const [year, month, day] = value.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

function utcMsToIsoDate(ms: number): string {
  const date = new Date(ms);
  return `${String(date.getUTCFullYear()).padStart(4, "0")}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

/** Suma (o resta) días calendario a una fecha YYYY-MM-DD sin pasar por zonas horarias. */
export function addDaysToIsoDate(isoDate: string, days: number): string {
  if (!isValidIsoDate(isoDate)) throw new RangeError(`Fecha ISO inválida: ${isoDate}`);

  const wholeDays = Number.isFinite(days) ? Math.trunc(days) : 0;
  return utcMsToIsoDate(isoDateToUtcMs(isoDate) + wholeDays * DAY_MS);
}

/** Día ISO de la semana: 1 = lunes … 7 = domingo. Se calcula sobre la fecha calendario. */
export function isoWeekdayFromDate(isoDate: string): number {
  const jsDay = new Date(isoDateToUtcMs(isoDate)).getUTCDay();
  return jsDay === 0 ? 7 : jsDay;
}

/**
 * Fecha operativa automática: toma la fecha/hora actual en America/Bogota y le
 * suma `desplazamientoDia` (0 = mismo día; 1 = día siguiente).
 */
export function getOperationalDate(
  desplazamientoDia: number,
  now: Date | string | number = new Date(),
): OperationalDateInfo {
  const bogota = getBogotaDateTime(now);
  const offsetDays = Number.isFinite(desplazamientoDia) ? Math.trunc(desplazamientoDia) : 0;

  return {
    timeZone: BOGOTA_TIME_ZONE,
    bogotaDate: bogota.date,
    bogotaTime: bogota.time,
    bogotaDateTime: bogota.dateTime,
    offsetDays,
    operationalDate: addDaysToIsoDate(bogota.date, offsetDays),
  };
}

/** Igual que getOperationalDate, leyendo el desplazamiento del activo (UK100 = 0; XAUUSD/JP225/HK50 = 1). */
export function getOperationalDateForAsset(
  asset: Pick<SimulationAsset, "desplazamiento_dia">,
  now: Date | string | number = new Date(),
): OperationalDateInfo {
  const offset = Number(asset.desplazamiento_dia) === 1 ? 1 : 0;
  return getOperationalDate(offset, now);
}

/* ========================================================================== */
/*  Tipos de salida                                                           */
/* ========================================================================== */

export type EdgeAnalytics = {
  totalOps: number;
  winningOps: number;
  losingOps: number;
  breakEvenOps: number;
  /** 0–100; null si no hay operaciones. */
  winRatePct: number | null;
  /** Tasa real de pérdidas: perdedoras / total, en fracción 0–1. */
  lossRate: number | null;
  /** Tasa real de pérdidas: perdedoras / total, en 0–100. */
  lossRatePct: number | null;
  averageWinR: number | null;
  /** Pérdida media con signo negativo. */
  averageLossR: number | null;
  /** averageWinR / |averageLossR|. Null si falta alguna de las dos muestras. */
  payoffReal: number | null;
  /** Media aritmética de rr_objetivo de los activos activos en la simulación. */
  averageRRObjetivo: number | null;
  /** Media aritmética del rr_planificado de las operaciones incluidas. */
  averagePlannedRR: number | null;
  /** payoffReal − averageRRObjetivo. */
  payoffVsTargetRR: number | null;
  /**
   * Acierto de equilibrio sobre el TOTAL de operaciones, en fracción 0–1:
   * (1 − tasa de break-even) / (1 + payoffReal). Los 0R son neutros: no se
   * cuentan como pérdidas, pero tampoco como aciertos.
   */
  breakEvenWinRate: number | null;
  breakEvenWinRatePct: number | null;
  /** winRatePct − breakEvenWinRatePct, en puntos porcentuales. */
  marginOverBreakEvenPct: number | null;
  expectancyR: number | null;
  profitFactor: number | null;
  /** Kelly completo: winRate − lossRate / payoff. Puede ser negativo (sin ventaja). */
  kellyFraction: number | null;
  kellyPct: number | null;
  maxWinningStreak: number;
  maxLosingStreak: number;
  totalR: number;
  grossProfitR: number;
  grossLossR: number;
  bestR: number | null;
  worstR: number | null;
};

export type DailyEquityPoint = {
  date: string;
  trades: number;
  winningTrades: number;
  losingTrades: number;
  breakEvenTrades: number;
  dailyR: number;
  cumulativeR: number;
  startEquityUsd: number;
  endEquityUsd: number;
  dailyPnlUsd: number;
  dailyReturnPct: number | null;
  /** 1R en $ al inicio del día. */
  riskPerRUsd: number;
  drawdownR: number;
  drawdownUsd: number;
  inDrawdown: boolean;
  /** Equity máximo observado dentro del día (incluye apertura y cada trade). */
  highEquityUsd: number;
  /** Equity mínimo observado dentro del día (incluye apertura y cada trade). */
  lowEquityUsd: number;
};

export type DailyAnalytics = {
  tradingDays: number;
  series: DailyEquityPoint[];
  finalEquityUsd: number;
  finalCumulativeR: number;
  netProfitUsd: number;
  netReturnPct: number | null;
  averageDailyR: number | null;
  /** Desviación estándar muestral (n − 1). */
  stdDailyR: number | null;
  /** sqrt(Σ min(0, r)² / n), con MAR = 0. */
  downsideDeviationR: number | null;
  sharpeAnnualized: number | null;
  sortinoAnnualized: number | null;
  /** Caída máxima desde un máximo previo usando cierres diarios, en R y $. */
  maxDrawdownR: number;
  maxDrawdownUsd: number;
  /**
   * Caída máxima desde un máximo previo de equity, en porcentaje del máximo.
   * Se mide con los cierres diarios, igual que `maxDrawdownUsd`.
   */
  maxDrawdownPct: number;
  /** Net profit / max drawdown. `recoveryFactor` usa $; se añade la versión en R. */
  recoveryFactor: number | null;
  recoveryFactorR: number | null;
  pctDaysInDrawdown: number | null;
  percentile5DailyR: number | null;
  medianDailyR: number | null;
  bestDayR: number | null;
  worstDayR: number | null;
  positiveDays: number;
  negativeDays: number;
  flatDays: number;
  annualizationDays: typeof ANNUALIZATION_DAYS;
};

export type DailyAccountHealth = {
  date: string;
  limitPct: number | null;
  startEquityUsd: number;
  currentEquityUsd: number;
  pnlTodayR: number;
  pnlTodayUsd: number;
  /** Pérdida desde el inicio de hoy hasta el equity actual (0 si hoy va ganando). */
  drawdownUsd: number;
  drawdownPct: number | null;
  /** Peor caída intradía observable hoy respecto al inicio del día. */
  maxDrawdownUsd: number;
  maxDrawdownPct: number | null;
  /** Límite en $ = limitPct % × equity al inicio de hoy. */
  limitUsd: number | null;
  /** Equity en el que se tocaría el límite diario. */
  limitEquityUsd: number | null;
  /** Margen desde el equity actual hasta el límite (nunca negativo; 0 = límite tocado). */
  remainingUsd: number | null;
  /** Margen restante expresado en R con el riesgo por R vigente. */
  remainingR: number | null;
  breached: boolean;
  tradesToday: number;
};

export type TotalAccountHealth = {
  asOfDate: string;
  drawdownType: DrawdownType;
  /** capital_base para estático; máximo equity histórico para trailing. */
  referenceEquityUsd: number;
  peakEquityUsd: number;
  currentEquityUsd: number;
  currentCumulativeR: number;
  drawdownUsd: number;
  drawdownPct: number | null;
  limitPct: number | null;
  limitUsd: number | null;
  limitEquityUsd: number | null;
  remainingUsd: number | null;
  remainingR: number | null;
  breached: boolean;
};

export type AccountHealth = {
  asOfDate: string;
  countedTrades: number;
  pendingFutureTrades: number;
  currentEquityUsd: number;
  currentCumulativeR: number;
  /** 1R en $ al equity actual (0 si el equity es <= 0 con interés compuesto). */
  riskPerRUsd: number;
  daily: DailyAccountHealth;
  total: TotalAccountHealth;
  /**
   * Umbral de riesgo por operación (fracción 0–1) al que se habría violado cada
   * límite al reproducir el historial incluido hasta hoy. `null` significa que
   * no hay límite configurado, que no hay historial o que ni al 100 % se viola.
   */
  riskThresholds: {
    daily: number | null;
    total: number | null;
  };
};

export type PerformanceBucket = {
  key: string;
  label: string;
  days: number;
  trades: number;
  wins: number;
  losses: number;
  breakEven: number;
  totalR: number;
  /** PnL neto en la moneda de la cuenta (suma de los cierres diarios del periodo). */
  totalUsd: number;
  grossProfitR: number;
  grossLossR: number;
  /** R medio por operación. */
  expectancyR: number | null;
  /** R medio por día de actividad. */
  averageDailyR: number | null;
  winRatePct: number | null;
  profitFactor: number | null;
  positiveDays: number;
  negativeDays: number;
  flatDays: number;
  bestDayR: number | null;
  worstDayR: number | null;
  weekday?: number;
  weekStart?: string;
  weekEnd?: string;
  month?: string;
};

export type BreakdownAnalytics = {
  /** Siempre 5 buckets, de lunes a viernes, aunque estén vacíos. */
  byWeekday: PerformanceBucket[];
  /** Sábado + domingo agrupados; se muestra aparte para no perder operaciones. */
  weekend: PerformanceBucket;
  /** De la primera a la última semana con actividad, rellenando semanas vacías. */
  byWeek: PerformanceBucket[];
  /** Del primer al último mes con actividad, rellenando meses vacíos. */
  byMonth: PerformanceBucket[];
  /** Rendimiento por configuración de activo + sesión activa. */
  byAsset: AssetPerformanceBreakdown[];
  /** Rendimiento agregado por etiqueta de sesión y desplazamiento operativo. */
  bySession: SessionPerformanceBreakdown[];
};

export type AssetPerformanceBreakdown = {
  /** Clave de identidad de la sesión configurada. */
  key: string;
  systemAssetId: number | null;
  systemId: string | null;
  assetId: number;
  simbolo: string;
  sesion: string;
  desplazamientoDia: number;
  ordenIntradia: number;
  rrObjetivo: number;
  trades: number;
  wins: number;
  losses: number;
  breakEven: number;
  totalR: number;
  winRatePct: number | null;
  expectancyR: number | null;
  profitFactor: number | null;
  bestR: number | null;
  worstR: number | null;
};

export type SessionPerformanceBreakdown = {
  /** `sesion + desplazamiento_dia`: separa, p. ej., Noche +1d de Día 0d. */
  key: string;
  sesion: string;
  desplazamientoDia: number;
  /** Activos distintos incluidos en este horario, etiquetados con su sesión. */
  assets: string[];
  days: number;
  trades: number;
  wins: number;
  losses: number;
  breakEven: number;
  totalR: number;
  grossProfitR: number;
  grossLossR: number;
  winRatePct: number | null;
  expectancyR: number | null;
  profitFactor: number | null;
  bestR: number | null;
  worstR: number | null;
};

export type LosingStreakBucket = {
  key: "1" | "2" | "3" | "4" | "5+";
  label: string;
  minLength: number;
  maxLength: number | null;
  realCount: number;
  expectedCount: number;
};

export type LosingStreakAnalysis = {
  totalOps: number;
  /** Probabilidad empírica de pérdida usada por el modelo: losingOps / totalOps. */
  lossProbability: number | null;
  realRuns: number;
  expectedRuns: number;
  realMaxLength: number;
  /** Distribución agrupada de rachas perdedoras reales vs. esperadas (Bernoulli). */
  buckets: LosingStreakBucket[];
};

export type NextDayState = "afterWin" | "afterLoss" | "afterZero";

export type NextDayBucket = {
  state: NextDayState;
  label: string;
  occurrences: number;
  positiveNextDays: number;
  averageNextDayR: number | null;
  positivePct: number | null;
};

export type NextDayAnalysis = {
  buckets: NextDayBucket[];
};

export type AnalyticsOperationalDate = {
  assetId: number;
  simbolo: string;
  systemId: string | null;
  systemAssetId: number | null;
  sesion: string;
  desplazamientoDia: number;
  operationalDate: string;
};

export type AnalyticsMeta = {
  generatedAt: string;
  timeZone: typeof BOGOTA_TIME_ZONE;
  bogotaDateTime: BogotaDateTime;
  bogotaToday: string;
  totalInputTrades: number;
  includedTrades: number;
  /** Operaciones de activos que no están activos en la simulación. */
  excludedInactiveAssetTrades: number;
  /** Operaciones con fecha o resultado inválidos (no deberían existir tras las constraints). */
  excludedInvalidTrades: number;
  /**
   * Operaciones válidas de pares activos que quedaron fuera por ser anteriores
   * a la `fecha_inicio` de la cuenta. No se borran: siguen en la Bitácora.
   */
  excludedBeforeStartTrades: number;
  activeAssets: SimulationAsset[];
  capitalBase: number;
  riskPerOperation: number;
  interestedCompounded: boolean;
  currency: string;
  maxDailyDdPct: number | null;
  maxTotalDdPct: number | null;
  drawdownType: DrawdownType;
  operationalDates: AnalyticsOperationalDate[];
};

export type TradingAnalytics = {
  meta: AnalyticsMeta;
  edge: EdgeAnalytics;
  accountHealth: AccountHealth;
  daily: DailyAnalytics;
  breakdowns: BreakdownAnalytics;
  losingStreaks: LosingStreakAnalysis;
  nextDay: NextDayAnalysis;
};

/* ========================================================================== */
/*  Helpers numéricos y de fechas                                             */
/* ========================================================================== */

type NormalizedTrade = {
  id: string;
  assetId: number;
  assetKey: string;
  sesion: string;
  fecha: string;
  resultadoR: number;
  rrPlanificado: number;
  createdAt: string;
  assetOrder: number;
};

type DayStats = {
  date: string;
  trades: number;
  wins: number;
  losses: number;
  breakEven: number;
  grossProfitR: number;
  grossLossR: number;
  totalR: number;
  pnlUsd: number;
};

function finiteNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function signOf(value: number): -1 | 0 | 1 {
  if (Math.abs(value) <= EPSILON) return 0;
  return value > 0 ? 1 : -1;
}

function average(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}

function sampleStd(values: readonly number[]): number | null {
  if (values.length < 2) return null;
  const mean = average(values);
  if (mean === null) return null;

  let sumSquares = 0;
  for (const value of values) {
    const diff = value - mean;
    sumSquares += diff * diff;
  }

  return Math.sqrt(Math.max(0, sumSquares / (values.length - 1)));
}

function downsideDeviation(values: readonly number[]): number | null {
  if (values.length === 0) return null;

  let sumSquares = 0;
  for (const value of values) {
    if (value < 0) sumSquares += value * value;
  }

  return Math.sqrt(sumSquares / values.length);
}

/** Cuantil con interpolación lineal (tipo 7; PERCENTILE.INC). Asume `sorted` ascendente. */
function quantileFromSorted(sorted: readonly number[], q: number): number | null {
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return sorted[0];

  const position = (sorted.length - 1) * clamp(q, 0, 1);
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const weight = position - lower;

  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

function riskDollarsAtEquity(
  equity: number,
  compounding: boolean,
  capitalBase: number,
  riskFraction: number,
): number {
  const base = compounding ? Math.max(0, equity) : capitalBase;
  return Math.max(0, base) * riskFraction;
}

function normalizeLimitPct(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = finiteNumber(value, Number.NaN);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return clamp(parsed, 0, 100);
}

/* ========================================================================== */
/*  Simulación de equity y salud de cuenta                                    */
/* ========================================================================== */

type PortfolioParams = {
  capitalBase: number;
  riskFraction: number;
  compounding: boolean;
  drawdownType: DrawdownType;
  maxDailyDdPct: number | null;
  maxTotalDdPct: number | null;
  currency: string;
};

function computeDailyAnalytics(
  sortedTrades: readonly NormalizedTrade[],
  params: PortfolioParams,
): { daily: DailyAnalytics; dayStats: Map<string, DayStats> } {
  const { capitalBase, riskFraction, compounding } = params;

  const byDate = new Map<string, NormalizedTrade[]>();
  for (const trade of sortedTrades) {
    const bucket = byDate.get(trade.fecha);
    if (bucket) bucket.push(trade);
    else byDate.set(trade.fecha, [trade]);
  }

  const dates = [...byDate.keys()].sort((a, b) => a.localeCompare(b));
  const dayStats = new Map<string, DayStats>();
  const series: DailyEquityPoint[] = [];

  let equity = capitalBase;
  let cumulativeR = 0;
  let peakR = 0;
  let peakEquity = capitalBase;
  let maxDrawdownR = 0;
  let maxDrawdownUsd = 0;
  let maxDrawdownPct = 0;
  let daysInDrawdown = 0;
  let positiveDays = 0;
  let negativeDays = 0;
  let flatDays = 0;

  for (const date of dates) {
    const dayTrades = byDate.get(date) ?? [];
    const startEquity = equity;
    const riskPerRAtStart = riskDollarsAtEquity(
      startEquity,
      compounding,
      capitalBase,
      riskFraction,
    );

    let dailyR = 0;
    let wins = 0;
    let losses = 0;
    let breakEven = 0;
    let grossProfitR = 0;
    let grossLossR = 0;
    let highEquity = startEquity;
    let lowEquity = startEquity;

    for (const trade of dayTrades) {
      const risk = riskDollarsAtEquity(equity, compounding, capitalBase, riskFraction);
      equity += trade.resultadoR * risk;
      if (equity > highEquity) highEquity = equity;
      if (equity < lowEquity) lowEquity = equity;
      dailyR += trade.resultadoR;
      cumulativeR += trade.resultadoR;

      if (trade.resultadoR > 0) {
        wins += 1;
        grossProfitR += trade.resultadoR;
      } else if (trade.resultadoR < 0) {
        losses += 1;
        grossLossR += Math.abs(trade.resultadoR);
      } else {
        breakEven += 1;
      }
    }

    if (cumulativeR > peakR) peakR = cumulativeR;
    if (equity > peakEquity) peakEquity = equity;

    const drawdownR = Math.max(0, peakR - cumulativeR);
    const drawdownUsd = Math.max(0, peakEquity - equity);
    const drawdownPct = peakEquity > 0 ? (drawdownUsd / peakEquity) * 100 : 0;
    if (drawdownR > maxDrawdownR) maxDrawdownR = drawdownR;
    if (drawdownUsd > maxDrawdownUsd) maxDrawdownUsd = drawdownUsd;
    if (drawdownPct > maxDrawdownPct) maxDrawdownPct = drawdownPct;

    const inDrawdown = drawdownR > EPSILON;
    if (inDrawdown) daysInDrawdown += 1;

    const daySign = signOf(dailyR);
    if (daySign > 0) positiveDays += 1;
    else if (daySign < 0) negativeDays += 1;
    else flatDays += 1;

    const dailyPnlUsd = equity - startEquity;

    series.push({
      date,
      trades: dayTrades.length,
      winningTrades: wins,
      losingTrades: losses,
      breakEvenTrades: breakEven,
      dailyR,
      cumulativeR,
      startEquityUsd: startEquity,
      endEquityUsd: equity,
      dailyPnlUsd,
      dailyReturnPct: startEquity > 0 ? (dailyPnlUsd / startEquity) * 100 : null,
      riskPerRUsd: riskPerRAtStart,
      drawdownR,
      drawdownUsd,
      inDrawdown,
      highEquityUsd: highEquity,
      lowEquityUsd: lowEquity,
    });

    dayStats.set(date, {
      date,
      trades: dayTrades.length,
      wins,
      losses,
      breakEven,
      grossProfitR,
      grossLossR,
      totalR: dailyR,
      pnlUsd: dailyPnlUsd,
    });
  }

  const dailyRValues = series.map((point) => point.dailyR);
  const sortedDailyR = [...dailyRValues].sort((a, b) => a - b);
  const countDays = series.length;
  const averageDailyR = average(dailyRValues);
  const stdDailyR = sampleStd(dailyRValues);
  const downsideDeviationR = downsideDeviation(dailyRValues);

  const sharpeAnnualized =
    averageDailyR !== null &&
    stdDailyR !== null &&
    stdDailyR > EPSILON
      ? (averageDailyR / stdDailyR) * Math.sqrt(ANNUALIZATION_DAYS)
      : null;

  const sortinoAnnualized =
    countDays >= 2 &&
    averageDailyR !== null &&
    downsideDeviationR !== null &&
    downsideDeviationR > EPSILON
      ? (averageDailyR / downsideDeviationR) * Math.sqrt(ANNUALIZATION_DAYS)
      : null;

  const finalEquityUsd = equity;
  const netProfitUsd = finalEquityUsd - capitalBase;

  const daily: DailyAnalytics = {
    tradingDays: countDays,
    series,
    finalEquityUsd,
    finalCumulativeR: cumulativeR,
    netProfitUsd,
    netReturnPct: capitalBase > 0 ? (netProfitUsd / capitalBase) * 100 : null,
    averageDailyR,
    stdDailyR,
    downsideDeviationR,
    sharpeAnnualized,
    sortinoAnnualized,
    maxDrawdownR,
    maxDrawdownUsd,
    maxDrawdownPct,
    recoveryFactor: maxDrawdownUsd > EPSILON ? netProfitUsd / maxDrawdownUsd : null,
    recoveryFactorR: maxDrawdownR > EPSILON ? cumulativeR / maxDrawdownR : null,
    pctDaysInDrawdown: countDays > 0 ? (daysInDrawdown / countDays) * 100 : null,
    percentile5DailyR: quantileFromSorted(sortedDailyR, 0.05),
    medianDailyR: quantileFromSorted(sortedDailyR, 0.5),
    bestDayR: sortedDailyR.length > 0 ? sortedDailyR[sortedDailyR.length - 1] : null,
    worstDayR: sortedDailyR.length > 0 ? sortedDailyR[0] : null,
    positiveDays,
    negativeDays,
    flatDays,
    annualizationDays: ANNUALIZATION_DAYS,
  };

  return { daily, dayStats };
}

type RiskBreachFlags = {
  daily: boolean;
  total: boolean;
};

/**
 * Reproduce el historial con una fracción de riesgo concreta y responde si en
 * algún momento se habría tocado el límite diario o el total. Se usa solo para
 * encontrar el umbral de riesgo; no altera la simulación principal.
 */
function replayRiskBreach(
  sortedTrades: readonly NormalizedTrade[],
  params: PortfolioParams,
  riskFraction: number,
): RiskBreachFlags {
  const { capitalBase, compounding, drawdownType, maxDailyDdPct, maxTotalDdPct } = params;

  let equity = capitalBase;
  let peakEquity = capitalBase;
  let dailyBreached = false;
  let totalBreached = false;
  let index = 0;

  while (index < sortedTrades.length && !(dailyBreached && totalBreached)) {
    const date = sortedTrades[index].fecha;
    const startEquity = equity;
    let lowEquity = startEquity;

    while (index < sortedTrades.length && sortedTrades[index].fecha === date) {
      const trade = sortedTrades[index];
      const risk = riskDollarsAtEquity(equity, compounding, capitalBase, riskFraction);
      equity += trade.resultadoR * risk;
      if (equity < lowEquity) lowEquity = equity;
      if (equity > peakEquity) peakEquity = equity;

      if (!totalBreached && maxTotalDdPct !== null) {
        const reference = drawdownType === "trailing" ? peakEquity : capitalBase;
        if (reference > 0) {
          const drawdownPct = (Math.max(0, reference - equity) / reference) * 100;
          if (drawdownPct >= maxTotalDdPct - EPSILON) totalBreached = true;
        }
      }

      index += 1;
    }

    if (!dailyBreached && maxDailyDdPct !== null && startEquity > 0) {
      const drawdownPct = (Math.max(0, startEquity - lowEquity) / startEquity) * 100;
      if (drawdownPct >= maxDailyDdPct - EPSILON) dailyBreached = true;
    }
  }

  return { daily: dailyBreached, total: totalBreached };
}

/**
 * Busca el menor riesgo al que se perfora un límite con el historial contado.
 * El muestreo logarítmico evita asumir monotonía con interés compuesto; tras
 * el primer punto que perfora se afina el umbral con bisección.
 */
function computeRiskThresholds(
  sortedTrades: readonly NormalizedTrade[],
  params: PortfolioParams,
  bogotaToday: string,
): AccountHealth["riskThresholds"] {
  const thresholds: AccountHealth["riskThresholds"] = { daily: null, total: null };
  if (params.maxDailyDdPct === null && params.maxTotalDdPct === null) return thresholds;

  // Mismo corte que la salud: las fechas operativas futuras todavía no cuentan.
  let firstFutureIndex = sortedTrades.length;
  for (let i = 0; i < sortedTrades.length; i += 1) {
    if (sortedTrades[i].fecha > bogotaToday) {
      firstFutureIndex = i;
      break;
    }
  }
  const countedTrades = sortedTrades.slice(0, firstFutureIndex);
  if (countedTrades.length === 0) return thresholds;

  const MIN_RISK = 0.00001; // 0,001 %: mínimo positivo que admite numeric(6,5).
  const MAX_RISK = 1;
  const GRID_STEPS = 160;

  const findThreshold = (kind: keyof RiskBreachFlags): number | null => {
    const limit = kind === "daily" ? params.maxDailyDdPct : params.maxTotalDdPct;
    if (limit === null) return null;

    const breachesAt = (riskFraction: number): boolean =>
      replayRiskBreach(countedTrades, params, riskFraction)[kind];

    if (!breachesAt(MAX_RISK)) return null;
    if (breachesAt(MIN_RISK)) return MIN_RISK;

    let previous = MIN_RISK;
    for (let step = 1; step <= GRID_STEPS; step += 1) {
      const candidate =
        MIN_RISK * Math.pow(MAX_RISK / MIN_RISK, step / GRID_STEPS);
      if (!breachesAt(candidate)) {
        previous = candidate;
        continue;
      }

      let low = previous;
      let high = candidate;
      for (let iteration = 0; iteration < 32; iteration += 1) {
        const middle = (low + high) / 2;
        if (breachesAt(middle)) high = middle;
        else low = middle;
      }
      return high;
    }

    return null;
  };

  thresholds.daily = findThreshold("daily");
  thresholds.total = findThreshold("total");
  return thresholds;
}

function computeAccountHealth(
  sortedTrades: readonly NormalizedTrade[],
  params: PortfolioParams,
  bogotaToday: string,
): AccountHealth {
  const { capitalBase, riskFraction, compounding, drawdownType } = params;

  // As-of hoy: las fechas operativas futuras todavía no afectan la salud actual.
  let firstFutureIndex = sortedTrades.length;
  for (let i = 0; i < sortedTrades.length; i += 1) {
    if (sortedTrades[i].fecha > bogotaToday) {
      firstFutureIndex = i;
      break;
    }
  }

  const countedTrades = sortedTrades.slice(0, firstFutureIndex);
  const pendingFutureTrades = sortedTrades.length - countedTrades.length;
  const todayTrades = countedTrades.filter((trade) => trade.fecha === bogotaToday);
  const previousTrades = countedTrades.filter((trade) => trade.fecha < bogotaToday);

  let previousEquity = capitalBase;
  let previousR = 0;
  let peakEquity = capitalBase;

  for (const trade of previousTrades) {
    const risk = riskDollarsAtEquity(previousEquity, compounding, capitalBase, riskFraction);
    previousEquity += trade.resultadoR * risk;
    previousR += trade.resultadoR;
    if (previousEquity > peakEquity) peakEquity = previousEquity;
  }

  const startEquity = previousEquity;
  let currentEquity = startEquity;
  let currentR = previousR;
  let lowEquity = startEquity;

  for (const trade of todayTrades) {
    const risk = riskDollarsAtEquity(currentEquity, compounding, capitalBase, riskFraction);
    currentEquity += trade.resultadoR * risk;
    currentR += trade.resultadoR;
    if (currentEquity < lowEquity) lowEquity = currentEquity;
    if (currentEquity > peakEquity) peakEquity = currentEquity;
  }

  const riskPerRNow = riskDollarsAtEquity(currentEquity, compounding, capitalBase, riskFraction);

  const dailyPnlUsd = currentEquity - startEquity;
  const dailyDrawdownUsd = Math.max(0, startEquity - currentEquity);
  const dailyDrawdownPct = startEquity > 0 ? (dailyDrawdownUsd / startEquity) * 100 : null;
  const dailyMaxDrawdownUsd = Math.max(0, startEquity - lowEquity);
  const dailyMaxDrawdownPct =
    startEquity > 0 ? (dailyMaxDrawdownUsd / startEquity) * 100 : null;

  const dailyLimitPct = params.maxDailyDdPct;
  const dailyLimitUsd =
    dailyLimitPct !== null ? Math.max(0, startEquity) * (dailyLimitPct / 100) : null;
  const dailyLimitEquityUsd =
    dailyLimitUsd !== null ? startEquity - dailyLimitUsd : null;
  const dailyRemainingUsd =
    dailyLimitEquityUsd !== null
      ? Math.max(0, currentEquity - dailyLimitEquityUsd)
      : null;
  const dailyBreached =
    dailyLimitPct !== null &&
    dailyMaxDrawdownPct !== null &&
    dailyMaxDrawdownPct >= dailyLimitPct - EPSILON;

  const daily: DailyAccountHealth = {
    date: bogotaToday,
    limitPct: dailyLimitPct,
    startEquityUsd: startEquity,
    currentEquityUsd: currentEquity,
    pnlTodayR: currentR - previousR,
    pnlTodayUsd: dailyPnlUsd,
    drawdownUsd: dailyDrawdownUsd,
    drawdownPct: dailyDrawdownPct,
    maxDrawdownUsd: dailyMaxDrawdownUsd,
    maxDrawdownPct: dailyMaxDrawdownPct,
    limitUsd: dailyLimitUsd,
    limitEquityUsd: dailyLimitEquityUsd,
    remainingUsd: dailyRemainingUsd,
    remainingR:
      dailyRemainingUsd !== null && riskPerRNow > EPSILON
        ? dailyRemainingUsd / riskPerRNow
        : null,
    breached: dailyBreached,
    tradesToday: todayTrades.length,
  };

  const totalReferenceEquity = drawdownType === "trailing" ? peakEquity : capitalBase;
  const totalDrawdownUsd = Math.max(0, totalReferenceEquity - currentEquity);
  const totalDrawdownPct =
    totalReferenceEquity > 0 ? (totalDrawdownUsd / totalReferenceEquity) * 100 : null;

  const totalLimitPct = params.maxTotalDdPct;
  const totalLimitUsd =
    totalLimitPct !== null
      ? Math.max(0, totalReferenceEquity) * (totalLimitPct / 100)
      : null;
  const totalLimitEquityUsd =
    totalLimitUsd !== null ? totalReferenceEquity - totalLimitUsd : null;
  const totalRemainingUsd =
    totalLimitEquityUsd !== null
      ? Math.max(0, currentEquity - totalLimitEquityUsd)
      : null;
  const totalBreached =
    totalLimitEquityUsd !== null && currentEquity <= totalLimitEquityUsd + EPSILON;

  const total: TotalAccountHealth = {
    asOfDate: bogotaToday,
    drawdownType,
    referenceEquityUsd: totalReferenceEquity,
    peakEquityUsd: peakEquity,
    currentEquityUsd: currentEquity,
    currentCumulativeR: currentR,
    drawdownUsd: totalDrawdownUsd,
    drawdownPct: totalDrawdownPct,
    limitPct: totalLimitPct,
    limitUsd: totalLimitUsd,
    limitEquityUsd: totalLimitEquityUsd,
    remainingUsd: totalRemainingUsd,
    remainingR:
      totalRemainingUsd !== null && riskPerRNow > EPSILON
        ? totalRemainingUsd / riskPerRNow
        : null,
    breached: totalBreached,
  };

  return {
    asOfDate: bogotaToday,
    countedTrades: countedTrades.length,
    pendingFutureTrades,
    currentEquityUsd: currentEquity,
    currentCumulativeR: currentR,
    riskPerRUsd: riskPerRNow,
    daily,
    total,
    riskThresholds: computeRiskThresholds(sortedTrades, params, bogotaToday),
  };
}

/* ========================================================================== */
/*  Edge por operación                                                        */
/* ========================================================================== */

function computeEdge(
  sortedTrades: readonly NormalizedTrade[],
  activeAssets: readonly SimulationAsset[],
): EdgeAnalytics {
  const totalOps = sortedTrades.length;
  let winningOps = 0;
  let losingOps = 0;
  let breakEvenOps = 0;
  let grossProfitR = 0;
  let grossLossR = 0;
  let totalR = 0;
  let bestR: number | null = null;
  let worstR: number | null = null;
  let maxWinningStreak = 0;
  let maxLosingStreak = 0;
  let currentWinningStreak = 0;
  let currentLosingStreak = 0;

  for (const trade of sortedTrades) {
    const result = trade.resultadoR;
    totalR += result;

    if (bestR === null || result > bestR) bestR = result;
    if (worstR === null || result < worstR) worstR = result;

    if (result > 0) {
      winningOps += 1;
      grossProfitR += result;
      currentWinningStreak += 1;
      currentLosingStreak = 0;
      if (currentWinningStreak > maxWinningStreak) maxWinningStreak = currentWinningStreak;
    } else if (result < 0) {
      losingOps += 1;
      grossLossR += Math.abs(result);
      currentLosingStreak += 1;
      currentWinningStreak = 0;
      if (currentLosingStreak > maxLosingStreak) maxLosingStreak = currentLosingStreak;
    } else {
      // Un 0R no es ganancia ni pérdida: corta ambas rachas.
      breakEvenOps += 1;
      currentWinningStreak = 0;
      currentLosingStreak = 0;
    }
  }

  const winRatePct = totalOps > 0 ? (winningOps / totalOps) * 100 : null;
  const lossRate = totalOps > 0 ? losingOps / totalOps : null;
  const lossRatePct = lossRate !== null ? lossRate * 100 : null;
  const averageWinR = winningOps > 0 ? grossProfitR / winningOps : null;
  const averageLossR = losingOps > 0 ? -(grossLossR / losingOps) : null;
  const payoffReal =
    averageWinR !== null && averageLossR !== null && Math.abs(averageLossR) > 0
      ? averageWinR / Math.abs(averageLossR)
      : null;

  const targetValues = activeAssets
    .map((asset) => finiteNumber(asset.rr_objetivo, Number.NaN))
    .filter((value) => Number.isFinite(value) && value > 0);
  const averageRRObjetivo = average(targetValues);

  const plannedValues = sortedTrades
    .map((trade) => trade.rrPlanificado)
    .filter((value) => Number.isFinite(value) && value > 0);
  const averagePlannedRR = average(plannedValues);

  const payoffVsTargetRR =
    payoffReal !== null && averageRRObjetivo !== null
      ? payoffReal - averageRRObjetivo
      : null;

  // Los break-even (0R) son neutros. El acierto de equilibrio se calcula sobre
  // el total de operaciones descontando la proporción de 0R, de modo que la
  // tasa de pérdidas real es la que exige el payoff (w × payoff = l).
  const breakEvenRate = totalOps > 0 ? breakEvenOps / totalOps : 0;
  const breakEvenWinRate =
    payoffReal !== null && payoffReal > 0
      ? Math.max(0, 1 - breakEvenRate) / (1 + payoffReal)
      : null;
  const breakEvenWinRatePct =
    breakEvenWinRate !== null ? breakEvenWinRate * 100 : null;
  const marginOverBreakEvenPct =
    winRatePct !== null && breakEvenWinRatePct !== null
      ? winRatePct - breakEvenWinRatePct
      : null;

  let kellyFraction: number | null = null;
  if (winRatePct !== null && lossRate !== null && payoffReal !== null && payoffReal > 0) {
    // p − q / payoff, con p = ganadoras / total, q = perdedoras / total
    // (los 0R no son pérdidas) y payoff = ganancia media / |pérdida media|.
    const p = winRatePct / 100;
    kellyFraction = p - lossRate / payoffReal;
  }

  return {
    totalOps,
    winningOps,
    losingOps,
    breakEvenOps,
    winRatePct,
    lossRate,
    lossRatePct,
    averageWinR,
    averageLossR,
    payoffReal,
    averageRRObjetivo,
    averagePlannedRR,
    payoffVsTargetRR,
    breakEvenWinRate,
    breakEvenWinRatePct,
    marginOverBreakEvenPct,
    expectancyR: totalOps > 0 ? totalR / totalOps : null,
    profitFactor: grossLossR > 0 ? grossProfitR / grossLossR : null,
    kellyFraction,
    kellyPct: kellyFraction !== null ? kellyFraction * 100 : null,
    maxWinningStreak,
    maxLosingStreak,
    totalR,
    grossProfitR,
    grossLossR,
    bestR,
    worstR,
  };
}

/* ========================================================================== */
/*  Desgloses: día de la semana, semana (lun–dom) y mes                       */
/* ========================================================================== */

const WEEKDAY_KEYS = ["monday", "tuesday", "wednesday", "thursday", "friday"] as const;
const WEEKDAY_LABELS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes"] as const;
const SHORT_MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const FULL_MONTHS = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

function shortSpanishDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return `${day} ${SHORT_MONTHS[month - 1]} ${year}`;
}

function buildBucket(
  key: string,
  label: string,
  dates: readonly string[],
  statsByDate: ReadonlyMap<string, DayStats>,
  meta?: Partial<Pick<PerformanceBucket, "weekday" | "weekStart" | "weekEnd" | "month">>,
): PerformanceBucket {
  let trades = 0;
  let wins = 0;
  let losses = 0;
  let breakEven = 0;
  let totalR = 0;
  let totalUsd = 0;
  let grossProfitR = 0;
  let grossLossR = 0;
  let positiveDays = 0;
  let negativeDays = 0;
  let flatDays = 0;
  let bestDayR: number | null = null;
  let worstDayR: number | null = null;

  for (const date of dates) {
    const day = statsByDate.get(date);
    if (!day) continue;

    trades += day.trades;
    wins += day.wins;
    losses += day.losses;
    breakEven += day.breakEven;
    totalR += day.totalR;
    totalUsd += day.pnlUsd;
    grossProfitR += day.grossProfitR;
    grossLossR += day.grossLossR;

    if (bestDayR === null || day.totalR > bestDayR) bestDayR = day.totalR;
    if (worstDayR === null || day.totalR < worstDayR) worstDayR = day.totalR;

    const daySign = signOf(day.totalR);
    if (daySign > 0) positiveDays += 1;
    else if (daySign < 0) negativeDays += 1;
    else flatDays += 1;
  }

  const days = dates.length;

  return {
    key,
    label,
    days,
    trades,
    wins,
    losses,
    breakEven,
    totalR,
    totalUsd,
    grossProfitR,
    grossLossR,
    expectancyR: trades > 0 ? totalR / trades : null,
    averageDailyR: days > 0 ? totalR / days : null,
    winRatePct: trades > 0 ? (wins / trades) * 100 : null,
    profitFactor: grossLossR > 0 ? grossProfitR / grossLossR : null,
    positiveDays,
    negativeDays,
    flatDays,
    bestDayR,
    worstDayR,
    ...meta,
  };
}

function startOfWeekUtcMs(isoDate: string): number {
  const ms = isoDateToUtcMs(isoDate);
  const isoDay = isoWeekdayFromDate(isoDate);
  return ms - (isoDay - 1) * DAY_MS;
}

function computeBreakdowns(
  dayStats: ReadonlyMap<string, DayStats>,
  sortedTrades: readonly NormalizedTrade[],
  activeAssets: readonly SimulationAsset[],
): BreakdownAnalytics {
  const activeDates = [...dayStats.keys()].sort((a, b) => a.localeCompare(b));
  const activeDateSet = new Set(activeDates);

  const weekdayDateKeys: string[][] = WEEKDAY_KEYS.map(() => []);
  const weekendDateKeys: string[] = [];

  for (const date of activeDates) {
    const isoDay = isoWeekdayFromDate(date);
    if (isoDay >= 1 && isoDay <= 5) weekdayDateKeys[isoDay - 1].push(date);
    else weekendDateKeys.push(date);
  }

  const byWeekday = WEEKDAY_KEYS.map((key, index) =>
    buildBucket(key, WEEKDAY_LABELS[index], weekdayDateKeys[index], dayStats, {
      weekday: index + 1,
    }),
  );

  const weekend = buildBucket("weekend", "Fin de semana", weekendDateKeys, dayStats);

  // Semanas de lunes a domingo, desde la primera hasta la última con actividad.
  const byWeek: PerformanceBucket[] = [];
  if (activeDates.length > 0) {
    const firstMonday = startOfWeekUtcMs(activeDates[0]);
    const lastMonday = startOfWeekUtcMs(activeDates[activeDates.length - 1]);

    for (let monday = firstMonday; monday <= lastMonday; monday += 7 * DAY_MS) {
      const weekStart = utcMsToIsoDate(monday);
      const weekEnd = utcMsToIsoDate(monday + 6 * DAY_MS);
      const dates = activeDates.filter((date) => {
        if (!activeDateSet.has(date)) return false;
        const ms = isoDateToUtcMs(date);
        return ms >= monday && ms < monday + 7 * DAY_MS;
      });

      byWeek.push(
        buildBucket(
          weekStart,
          `${shortSpanishDate(weekStart)} – ${shortSpanishDate(weekEnd)}`,
          dates,
          dayStats,
          { weekStart, weekEnd },
        ),
      );
    }
  }

  // Meses desde el primero hasta el último con actividad.
  const byMonth: PerformanceBucket[] = [];
  if (activeDates.length > 0) {
    const firstMonthKey = activeDates[0].slice(0, 7);
    const lastMonthKey = activeDates[activeDates.length - 1].slice(0, 7);
    let [year, month] = firstMonthKey.split("-").map(Number);

    while (`${String(year).padStart(4, "0")}-${pad2(month)}` <= lastMonthKey) {
      const monthKey = `${String(year).padStart(4, "0")}-${pad2(month)}`;
      const dates = activeDates.filter((date) => date.startsWith(`${monthKey}-`));

      byMonth.push(
        buildBucket(monthKey, `${FULL_MONTHS[month - 1]} ${year}`, dates, dayStats, {
          month: monthKey,
        }),
      );

      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    }
  }

  const activeAssetByKey = new Map(
    activeAssets.map((asset) => [identityOf(asset, asset.id), asset]),
  );
  type GroupAccumulator = {
    trades: number;
    wins: number;
    losses: number;
    breakEven: number;
    totalR: number;
    grossProfitR: number;
    grossLossR: number;
    bestR: number | null;
    worstR: number | null;
  };
  type AssetAccumulator = GroupAccumulator & {
    asset: SimulationAsset;
  };
  type SessionAccumulator = GroupAccumulator & {
    sesion: string;
    offset: number;
    dates: Set<string>;
    assets: Set<string>;
  };

  const emptyGroup = (): GroupAccumulator => ({
    trades: 0,
    wins: 0,
    losses: 0,
    breakEven: 0,
    totalR: 0,
    grossProfitR: 0,
    grossLossR: 0,
    bestR: null,
    worstR: null,
  });
  const addResult = (group: GroupAccumulator, result: number) => {
    group.trades += 1;
    group.totalR += result;
    if (result > 0) {
      group.wins += 1;
      group.grossProfitR += result;
    } else if (result < 0) {
      group.losses += 1;
      group.grossLossR += Math.abs(result);
    } else {
      group.breakEven += 1;
    }
    if (group.bestR === null || result > group.bestR) group.bestR = result;
    if (group.worstR === null || result < group.worstR) group.worstR = result;
  };

  const byAssetAcc = new Map<string, AssetAccumulator>();
  const bySessionAcc = new Map<string, SessionAccumulator>();
  for (const trade of sortedTrades) {
    const asset = activeAssetByKey.get(trade.assetKey);
    if (!asset) continue;

    let assetGroup = byAssetAcc.get(trade.assetKey);
    if (!assetGroup) {
      assetGroup = { ...emptyGroup(), asset };
      byAssetAcc.set(trade.assetKey, assetGroup);
    }
    addResult(assetGroup, trade.resultadoR);

    const sesion = normalizedSessionLabel(asset.sesion);
    const offset = asset.desplazamiento_dia === 1 ? 1 : 0;
    const sessionKey = `${encodeURIComponent(sesion)}::${offset}`;
    let sessionGroup = bySessionAcc.get(sessionKey);
    if (!sessionGroup) {
      sessionGroup = {
        ...emptyGroup(),
        sesion,
        offset,
        dates: new Set<string>(),
        assets: new Set<string>(),
      };
      bySessionAcc.set(sessionKey, sessionGroup);
    }
    addResult(sessionGroup, trade.resultadoR);
    sessionGroup.dates.add(trade.fecha);
    sessionGroup.assets.add(`${asset.simbolo} · ${sesion}`);
  }

  const sharedMetrics = (group: GroupAccumulator) => ({
    trades: group.trades,
    wins: group.wins,
    losses: group.losses,
    breakEven: group.breakEven,
    totalR: group.totalR,
    grossProfitR: group.grossProfitR,
    grossLossR: group.grossLossR,
    winRatePct: group.trades > 0 ? (group.wins / group.trades) * 100 : null,
    expectancyR: group.trades > 0 ? group.totalR / group.trades : null,
    profitFactor: group.grossLossR > 0 ? group.grossProfitR / group.grossLossR : null,
    bestR: group.bestR,
    worstR: group.worstR,
  });

  const byAsset: AssetPerformanceBreakdown[] = [...byAssetAcc.entries()]
    .map(([key, group]): AssetPerformanceBreakdown => {
      const { asset } = group;
      const linkId = Number(asset.system_asset_id);
      const order = finiteNumber(asset.orden_intradia, 0);
      const rr = finiteNumber(asset.rr_objetivo, 0);
      return {
        key,
        systemAssetId: Number.isFinite(linkId) && linkId > 0 ? Math.trunc(linkId) : null,
        systemId:
          asset.system_id === null || asset.system_id === undefined
            ? null
            : String(asset.system_id),
        assetId: finiteNumber(asset.id, 0),
        simbolo: String(asset.simbolo || ""),
        sesion: normalizedSessionLabel(asset.sesion),
        desplazamientoDia: asset.desplazamiento_dia === 1 ? 1 : 0,
        ordenIntradia: order,
        rrObjetivo: rr,
        ...sharedMetrics(group),
      };
    })
    .sort(
      (a, b) =>
        b.totalR - a.totalR ||
        b.trades - a.trades ||
        a.simbolo.localeCompare(b.simbolo) ||
        a.sesion.localeCompare(b.sesion) ||
        a.rrObjetivo - b.rrObjetivo,
    );

  const bySession: SessionPerformanceBreakdown[] = [...bySessionAcc.values()]
    .map((group): SessionPerformanceBreakdown => {
      const { grossProfitR, grossLossR } = sharedMetrics(group);
      return {
        key: `${encodeURIComponent(group.sesion)}::${group.offset}`,
        sesion: group.sesion,
        desplazamientoDia: group.offset,
        assets: [...group.assets].sort((a, b) => a.localeCompare(b)),
        days: group.dates.size,
        trades: group.trades,
        wins: group.wins,
        losses: group.losses,
        breakEven: group.breakEven,
        totalR: group.totalR,
        grossProfitR,
        grossLossR,
        winRatePct: group.trades > 0 ? (group.wins / group.trades) * 100 : null,
        expectancyR: group.trades > 0 ? group.totalR / group.trades : null,
        profitFactor: grossLossR > 0 ? grossProfitR / grossLossR : null,
        bestR: group.bestR,
        worstR: group.worstR,
      };
    })
    .sort(
      (a, b) =>
        b.totalR - a.totalR ||
        b.trades - a.trades ||
        a.sesion.localeCompare(b.sesion) ||
        a.desplazamientoDia - b.desplazamientoDia,
    );

  return { byWeekday, weekend, byWeek, byMonth, byAsset, bySession };
}

/* ========================================================================== */
/*  Rachas perdedoras: reales vs. esperadas teóricas                          */
/* ========================================================================== */

/**
 * Número esperado de rachas (runs) de pérdidas de longitud exactamente k en N
 * ensayos Bernoulli independientes con probabilidad de pérdida q, contando
 * rachas maximales (incluidas las que tocan los extremos de la serie).
 */
function expectedLossRunsExactLength(n: number, k: number, q: number): number {
  if (n <= 0 || k < 1 || k > n) return 0;
  if (k === n) return q ** n;

  const p = 1 - q;
  const interiors = Math.max(n - k - 1, 0);
  return q ** k * (2 * p + interiors * p * p);
}

function computeLosingStreaks(sortedTrades: readonly NormalizedTrade[]): LosingStreakAnalysis {
  const totalOps = sortedTrades.length;

  let currentRun = 0;
  const realRunsLengths: number[] = [];
  for (const trade of sortedTrades) {
    if (trade.resultadoR < 0) {
      currentRun += 1;
    } else if (currentRun > 0) {
      realRunsLengths.push(currentRun);
      currentRun = 0;
    }
  }
  if (currentRun > 0) realRunsLengths.push(currentRun);

  const lossProbability = totalOps > 0 ? sortedTrades.filter((t) => t.resultadoR < 0).length / totalOps : null;
  const expectedByLength: number[] = [];
  if (totalOps > 0 && lossProbability !== null) {
    for (let k = 1; k <= totalOps; k += 1) {
      expectedByLength.push(expectedLossRunsExactLength(totalOps, k, lossProbability));
    }
  }

  const buckets: LosingStreakBucket[] = [
    { key: "1", label: "1", minLength: 1, maxLength: 1, realCount: 0, expectedCount: 0 },
    { key: "2", label: "2", minLength: 2, maxLength: 2, realCount: 0, expectedCount: 0 },
    { key: "3", label: "3", minLength: 3, maxLength: 3, realCount: 0, expectedCount: 0 },
    { key: "4", label: "4", minLength: 4, maxLength: 4, realCount: 0, expectedCount: 0 },
    { key: "5+", label: "5 o más", minLength: 5, maxLength: null, realCount: 0, expectedCount: 0 },
  ];

  const bucketIndexForLength = (length: number): number => Math.min(length, 5) - 1;

  for (const length of realRunsLengths) {
    const index = bucketIndexForLength(length);
    buckets[index].realCount += 1;
  }

  expectedByLength.forEach((expected, index) => {
    const length = index + 1;
    buckets[bucketIndexForLength(length)].expectedCount += expected;
  });

  const expectedRuns = buckets.reduce((sum, bucket) => sum + bucket.expectedCount, 0);

  return {
    totalOps,
    lossProbability,
    realRuns: realRunsLengths.length,
    expectedRuns,
    realMaxLength: realRunsLengths.length > 0 ? Math.max(...realRunsLengths) : 0,
    buckets,
  };
}

/* ========================================================================== */
/*  Análisis «día siguiente»                                                  */
/* ========================================================================== */

function computeNextDayAnalysis(series: readonly DailyEquityPoint[]): NextDayAnalysis {
  const labels: Record<NextDayState, string> = {
    afterWin: "Tras día ganador",
    afterLoss: "Tras día perdedor",
    afterZero: "Tras día 0R",
  };

  const buckets: NextDayBucket[] = [
    {
      state: "afterWin",
      label: labels.afterWin,
      occurrences: 0,
      positiveNextDays: 0,
      averageNextDayR: null,
      positivePct: null,
    },
    {
      state: "afterLoss",
      label: labels.afterLoss,
      occurrences: 0,
      positiveNextDays: 0,
      averageNextDayR: null,
      positivePct: null,
    },
    {
      state: "afterZero",
      label: labels.afterZero,
      occurrences: 0,
      positiveNextDays: 0,
      averageNextDayR: null,
      positivePct: null,
    },
  ];

  const indexByState: Record<NextDayState, number> = {
    afterWin: 0,
    afterLoss: 1,
    afterZero: 2,
  };
  const nextDaySums = [0, 0, 0];

  // La serie diaria solo contiene fechas con operaciones; el «día siguiente» es
  // la siguiente fecha operativa registrada, no necesariamente el día natural.
  for (let i = 0; i < series.length - 1; i += 1) {
    const previousSign = signOf(series[i].dailyR);
    const nextDayR = series[i + 1].dailyR;
    const state: NextDayState =
      previousSign > 0 ? "afterWin" : previousSign < 0 ? "afterLoss" : "afterZero";
    const bucketIndex = indexByState[state];

    buckets[bucketIndex].occurrences += 1;
    nextDaySums[bucketIndex] += nextDayR;
    if (signOf(nextDayR) > 0) buckets[bucketIndex].positiveNextDays += 1;
  }

  buckets.forEach((bucket, index) => {
    bucket.averageNextDayR =
      bucket.occurrences > 0 ? nextDaySums[index] / bucket.occurrences : null;
    bucket.positivePct =
      bucket.occurrences > 0 ? (bucket.positiveNextDays / bucket.occurrences) * 100 : null;
  });

  return { buckets };
}

/* ========================================================================== */
/*  Punto de entrada                                                          */
/* ========================================================================== */

/**
 * Calcula el motor estadístico completo. Es determinista y segura con 0 trades:
 * los importes y conteos parten de 0 y las métricas sin muestra son null.
 */
export function calculateTradingAnalytics(input: TradingAnalyticsInput): TradingAnalytics {
  const now = normalizeNow(input.now);
  const bogota = getBogotaDateTime(now);
  const bogotaToday = bogota.date;

  const capitalBase = Math.max(0, finiteNumber(input.portfolio.capital_base, 0));
  const riskFraction = clamp(finiteNumber(input.portfolio.riesgo_por_operacion, 0), 0, 1);
  const compounding = Boolean(input.portfolio.interes_compuesto);
  const drawdownType: DrawdownType =
    input.portfolio.tipo_dd_total === "trailing" ? "trailing" : "estatico";
  const currency = String(input.portfolio.moneda || "USD");
  const maxDailyDdPct = normalizeLimitPct(input.portfolio.max_daily_dd_pct);
  const maxTotalDdPct = normalizeLimitPct(input.portfolio.max_total_dd_pct);
  const startDate = normalizeEffectivePortfolioStartDate(input.portfolio);

  const params: PortfolioParams = {
    capitalBase,
    riskFraction,
    compounding,
    drawdownType,
    maxDailyDdPct,
    maxTotalDdPct,
    currency,
  };

  // 1) Activos activos en la simulación (sin duplicados; false = fuera).
  const activeAssetMap = new Map<string, SimulationAsset>();
  for (const rawAsset of input.assets) {
    if (rawAsset.activo_en_simulacion === false) continue;
    const id = finiteNumber(rawAsset.id, Number.NaN);
    const systemId =
      rawAsset.system_id === null || rawAsset.system_id === undefined
        ? null
        : String(rawAsset.system_id);
    const rawLinkId = Number(rawAsset.system_asset_id);
    const linkId =
      Number.isFinite(rawLinkId) && rawLinkId > 0 ? Math.trunc(rawLinkId) : null;
    const explicitSession =
      typeof rawAsset.sesion === "string" && rawAsset.sesion.trim()
        ? rawAsset.sesion.trim()
        : undefined;
    const assetKey = simulationSessionKey(systemId, id, linkId, explicitSession);
    if (!Number.isFinite(id) || activeAssetMap.has(assetKey)) continue;

    const rr = finiteNumber(rawAsset.rr_objetivo, 0);
    activeAssetMap.set(assetKey, {
      ...rawAsset,
      id,
      system_id: systemId,
      system_asset_id: linkId,
      ...(explicitSession !== undefined ? { sesion: explicitSession } : {}),
      simbolo: String(rawAsset.simbolo || ""),
      rr_objetivo: rr,
      desplazamiento_dia: Number(rawAsset.desplazamiento_dia) === 1 ? 1 : 0,
      orden_intradia: finiteNumber(rawAsset.orden_intradia, 0),
      activo_en_simulacion: true,
    });
  }

  const activeAssets = [...activeAssetMap.values()].sort(
    (a, b) =>
      a.orden_intradia - b.orden_intradia ||
      a.simbolo.localeCompare(b.simbolo) ||
      a.id - b.id ||
      String(a.system_id ?? "").localeCompare(String(b.system_id ?? "")) ||
      Number(a.system_asset_id ?? 0) - Number(b.system_asset_id ?? 0),
  );

  // 2) Normalizar y ordenar las operaciones incluidas.
  let excludedInactiveAssetTrades = 0;
  let excludedInvalidTrades = 0;
  let excludedBeforeStartTrades = 0;
  const normalizedTrades: NormalizedTrade[] = [];

  for (const rawTrade of input.trades) {
    const result = Number(rawTrade.resultado_r);
    const assetId = Number(rawTrade.asset_id);
    const systemId =
      rawTrade.system_id === null || rawTrade.system_id === undefined
        ? null
        : String(rawTrade.system_id);
    const assetKey = identityOf(rawTrade, assetId);
    const date = String(rawTrade.fecha_operativa ?? "");

    if (!Number.isFinite(result) || !Number.isFinite(assetId) || !isValidIsoDate(date)) {
      excludedInvalidTrades += 1;
      continue;
    }

    const asset = activeAssetMap.get(assetKey);
    if (!asset) {
      excludedInactiveAssetTrades += 1;
      continue;
    }

    // Corte operativo de la cuenta: los trades anteriores a fecha_inicio no
    // alimentan ninguna métrica, pero se conservan intactos en la Bitácora.
    if (startDate && date < startDate) {
      excludedBeforeStartTrades += 1;
      continue;
    }

    const planned = Number(rawTrade.rr_planificado);
    normalizedTrades.push({
      id: String(rawTrade.id ?? ""),
      assetId,
      assetKey,
      sesion: normalizedSessionLabel(asset.sesion),
      fecha: date,
      resultadoR: result,
      rrPlanificado: Number.isFinite(planned) ? planned : Number.NaN,
      createdAt: String(rawTrade.created_at ?? ""),
      assetOrder: asset.orden_intradia,
    });
  }

  normalizedTrades.sort((a, b) => {
    const byDate = a.fecha.localeCompare(b.fecha);
    if (byDate !== 0) return byDate;

    const byAssetOrder = a.assetOrder - b.assetOrder;
    if (byAssetOrder !== 0) return byAssetOrder;

    const byCreation = a.createdAt.localeCompare(b.createdAt);
    if (byCreation !== 0) return byCreation;

    return a.id.localeCompare(b.id) || a.assetKey.localeCompare(b.assetKey);
  });

  // 3) Fechas operativas sugeridas para los activos activos (hora de Bogotá).
  const operationalDates: AnalyticsOperationalDate[] = activeAssets.map((asset) => ({
    assetId: asset.id,
    simbolo: asset.simbolo,
    systemId:
      asset.system_id === null || asset.system_id === undefined
        ? null
        : String(asset.system_id),
    systemAssetId:
      Number(asset.system_asset_id) > 0 ? Math.trunc(Number(asset.system_asset_id)) : null,
    sesion: normalizedSessionLabel(asset.sesion),
    desplazamientoDia: asset.desplazamiento_dia,
    operationalDate: getOperationalDateForAsset(asset, now).operationalDate,
  }));

  // 4) Cálculos.
  const edge = computeEdge(normalizedTrades, activeAssets);
  const { daily, dayStats } = computeDailyAnalytics(normalizedTrades, params);
  const accountHealth = computeAccountHealth(normalizedTrades, params, bogotaToday);
  const breakdowns = computeBreakdowns(dayStats, normalizedTrades, activeAssets);
  const losingStreaks = computeLosingStreaks(normalizedTrades);
  const nextDay = computeNextDayAnalysis(daily.series);

  const meta: AnalyticsMeta = {
    generatedAt: now.toISOString(),
    timeZone: BOGOTA_TIME_ZONE,
    bogotaDateTime: bogota,
    bogotaToday,
    totalInputTrades: input.trades.length,
    includedTrades: normalizedTrades.length,
    excludedInactiveAssetTrades,
    excludedInvalidTrades,
    excludedBeforeStartTrades,
    activeAssets,
    capitalBase,
    riskPerOperation: riskFraction,
    interestedCompounded: compounding,
    currency,
    maxDailyDdPct,
    maxTotalDdPct,
    drawdownType,
    operationalDates,
  };

  return {
    meta,
    edge,
    accountHealth,
    daily,
    breakdowns,
    losingStreaks,
    nextDay,
  };
}

/* ========================================================================== */
/*  Comparador de sistemas R:R lado a lado                                    */
/* ========================================================================== */

/**
 * RACHA · COMPARADOR DE SISTEMAS
 * ============================================================================
 * Compara dos sistemas (p. ej. 1:0.5 vs 1:0.75) con la misma ventana temporal
 * y el mismo universo de activos. Es una función pura: no consulta Supabase ni
 * modifica el esquema; recibe las operaciones ya cargadas en WorkspaceProvider.
 *
 * Decisiones:
 *
 *  · Universo: TODAS las operaciones de la Bitácora Maestra cuyo system_id sea
 *    el de alguno de los dos sistemas elegidos (la audiencia real/demo la
 *    decide quien llama, igual que en el resto de la app). No se limita a los
 *    pares activos de una cuenta: así la auditoría no queda sesgada por las
 *    reglas de simulación de esa cuenta. Las operaciones con fecha o resultado
 *    inválidos se descartan.
 *
 *  · Filtro de activos: por defecto se comparan solo los activos EN COMÚN, es
 *    decir, los símbolos con al menos una operación en cada sistema dentro del
 *    rango de fechas. También se puede pedir "all" (unión de ambos), un símbolo
 *    concreto o una lista de símbolos. El filtro se aplica por símbolo; los
 *    ids de activo son globales, pero el par sistema + activo es el que
 *    identifica cada instrumento.
 *
 *  · Rango de fechas: inclusivo en ambos extremos (YYYY-MM-DD). Si se omite un
 *    extremo, ese lado queda abierto. Un rango invertido simplemente no
 *    incluye operaciones (no lanza error).
 *
 *  · Métricas en R: cada lado se calcula con el MISMO motor estadístico
 *    (`calculateTradingAnalytics`) sobre sus operaciones filtradas. Por eso
 *    Expectativa, Profit Factor, Kelly, Sharpe, Sortino, drawdown máximo y
 *    racha perdedora coinciden con la definición del Análisis de Cuenta. Los
 *    importes en dinero no forman parte de la comparación: todo se expresa en
 *    R para que ambos sistemas sean comparables sea cual sea su capital.
 *
 *  · Acierto de equilibrio requerido: (1 − tasa de break-even) / (1 + R:R
 *    objetivo) del sistema, sobre el TOTAL de operaciones. Para 1:0.5 sin BE
 *    es 66,7 % y para 1:0.75 es 57,1 %; los 0R son neutros y reducen
 *    proporcionalmente el acierto exigido. Es un umbral TEÓRICO basado en el
 *    objetivo; el margen real (acierto real − umbral) indica si el sistema
 *    supera ese equilibrio.
 *
 *  · Curva superpuesta: unión ordenada de las fechas operativas de ambos
 *    sistemas. El acumulado de cada lado se arrastra (forward-fill) en las
 *    fechas en las que ese sistema no operó, de modo que ambas curvas avanzan
 *    en el mismo eje X sin inventar operaciones. Antes de la primera operación
 *    de un sistema su acumulado es 0.
 *
 *  · Ganadores: solo se marca un ganador cuando AMBOS sistemas tienen muestra
 *    en esa métrica y la diferencia supera la tolerancia numérica. Un empate o
 *    una métrica sin muestra devuelven "none". Para Profit Factor, un sistema
 *    con ganancias y sin pérdidas se considera mejor que uno finito (sin
 *    devolver Infinity: el campo numérico sigue siendo null).
 *
 *  · Todos los números devueltos son finitos o null; nunca NaN/Infinity.
 */

/** Sistema mínimo que necesita el comparador. */
export type ComparisonSystem = Pick<System, "id" | "nombre" | "rr_objetivo">;

/**
 * Filtro de activos del comparador:
 *  · undefined / null / "common" → activos con operaciones en ambos sistemas.
 *  · "all" → todos los activos con operaciones en cualquiera de los dos.
 *  · "XAUUSD" → un único símbolo (sin distinguir mayúsculas/minúsculas).
 *  · ["XAUUSD", "UK100"] → lista exacta de símbolos.
 */
export type ComparisonAssetFilter =
  | "common"
  | "all"
  | string
  | readonly string[]
  | null
  | undefined;

export type TradingSystemComparisonInput = {
  trades: readonly AnalyticsTrade[];
  systems: readonly ComparisonSystem[];
  /**
   * Ids de los sistemas a comparar. Si se omiten, se eligen por defecto los
   * sistemas con R:R objetivo 0.5 (A) y 0.75 (B); si no existen, el primero y
   * el siguiente sistema distinto disponible.
   */
  systemAId?: string;
  systemBId?: string;
  /** Catálogo de activos para resolver el símbolo si la operación no lo trae. */
  assets?: readonly Pick<Asset, "id" | "simbolo">[];
  /**
   * Configuración de sesiones (`system_assets`) para respetar su
   * `orden_intradia` al ordenar operaciones del mismo día. Si se omite, se usa
   * el `orden_intradia` que ya traiga `trade.asset` (hidratado por el workspace).
   */
  systemAssets?: readonly { id: number; orden_intradia?: number | null }[];
  /** Por defecto, activos en común. Ver `ComparisonAssetFilter`. */
  assetFilter?: ComparisonAssetFilter;
  /** Límite inferior inclusivo (YYYY-MM-DD). */
  dateFrom?: string | null;
  /** Límite superior inclusivo (YYYY-MM-DD). */
  dateTo?: string | null;
};

export type ComparisonWinner = "a" | "b" | "tie" | "none";

export type SystemComparisonMetricKey =
  | "winRatePct"
  | "winRateMarginPct"
  | "payoffReal"
  | "payoffVsTargetRR"
  | "expectancyR"
  | "totalR"
  | "profitFactor"
  | "kellyPct"
  | "sharpeAnnualized"
  | "sortinoAnnualized"
  | "maxDrawdownR"
  | "maxLosingStreak";

export type SystemComparisonWinners = Record<SystemComparisonMetricKey, ComparisonWinner>;

export type SystemComparisonMetrics = {
  totalOps: number;
  winningOps: number;
  losingOps: number;
  breakEvenOps: number;
  /** Fechas operativas distintas con al menos una operación. */
  tradingDays: number;
  /** Acierto real: operaciones ganadoras / total, en 0–100. */
  winRatePct: number | null;
  /** Tasa real de pérdidas: perdedoras / total, en 0–100 (excluye los 0R). */
  lossRatePct: number | null;
  /**
   * Acierto de equilibrio requerido sobre el total, dado el R:R objetivo y la
   * tasa de break-even: (1 − BE) × 100 / (1 + R:R). Sin 0R es 100 / (1 + R:R).
   */
  requiredWinRatePct: number | null;
  /** winRatePct − requiredWinRatePct, en puntos porcentuales. */
  winRateMarginPct: number | null;
  averageWinR: number | null;
  /** Pérdida media con signo negativo. */
  averageLossR: number | null;
  payoffReal: number | null;
  /** R:R objetivo del sistema (0.5, 0.75…). */
  targetRR: number | null;
  /** payoffReal − targetRR. */
  payoffVsTargetRR: number | null;
  /** R medio por operación. */
  expectancyR: number | null;
  /** Resultado acumulado: suma de resultado_r. */
  totalR: number;
  grossProfitR: number;
  grossLossR: number;
  /** Ganancia bruta / pérdida bruta. null si no hay pérdidas brutas o muestra. */
  profitFactor: number | null;
  /** Kelly completo: p − q / payoff, con q = tasa real de pérdidas. Puede ser negativo. */
  kellyFraction: number | null;
  kellyPct: number | null;
  sharpeAnnualized: number | null;
  sortinoAnnualized: number | null;
  /** Caída máxima desde un máximo previo con cierres diarios, en R. */
  maxDrawdownR: number;
  maxLosingStreak: number;
  /** Racha máxima de operaciones ganadoras con el orden intradía configurado. */
  maxWinningStreak: number;
};

export type SystemComparisonSide = {
  id: string;
  nombre: string;
  rrObjetivo: number | null;
  metrics: SystemComparisonMetrics;
};

/** Punto de la curva superpuesta. Las fechas sin operación de un lado se arrastran. */
export type OverlayEquityPoint = {
  date: string;
  cumulativeA: number;
  cumulativeB: number;
  /** R del día del Sistema A (0 si no operó ese día). */
  dailyA: number;
  dailyB: number;
  tradesA: number;
  tradesB: number;
  /** Ventaja acumulada de A sobre B: cumulativeA − cumulativeB. */
  advantageR: number;
};

export type AssetComparisonMetrics = {
  totalOps: number;
  winRatePct: number | null;
  expectancyR: number | null;
  /** R neto del activo en este sistema. */
  totalR: number;
};

export type AssetComparisonWinners = {
  winRatePct: ComparisonWinner;
  expectancyR: ComparisonWinner;
  totalR: ComparisonWinner;
};

/** Fila del desglose por activo: Sistema A y B lado a lado. */
export type AssetComparisonRow = {
  simbolo: string;
  a: AssetComparisonMetrics;
  b: AssetComparisonMetrics;
  winners: AssetComparisonWinners;
  /** Ganador por R neto; "none" si falta muestra en algún lado. */
  overallWinner: ComparisonWinner;
};

export type SystemComparisonAssetScope = "common" | "all" | "selected";

export type SystemComparisonMeta = {
  assetScope: SystemComparisonAssetScope;
  /** Símbolos que realmente entraron en la comparación (tras aplicar el filtro). */
  selectedAssets: string[];
  /** Símbolos con operaciones en ambos sistemas dentro del rango de fechas. */
  commonAssets: string[];
  /** Unión de símbolos con operaciones en alguno de los dos sistemas en el rango. */
  availableAssets: string[];
  dateFrom: string | null;
  dateTo: string | null;
  /** Primera y última fecha operativa incluidas en la comparación. */
  firstDate: string | null;
  lastDate: string | null;
};

export type SystemComparison = {
  systemA: SystemComparisonSide;
  systemB: SystemComparisonSide;
  /** Serie temporal unificada por fecha operativa, con ambos acumulados en R. */
  curve: OverlayEquityPoint[];
  /** Desglose cruzado por activo (solo los activos seleccionados). */
  byAsset: AssetComparisonRow[];
  /** Mejor sistema en cada métrica global; "none" si no son comparables. */
  winners: SystemComparisonWinners;
  meta: SystemComparisonMeta;
};

type ComparisonCandidate = {
  trade: AnalyticsTrade;
  side: "a" | "b";
  symbol: string;
  date: string;
  result: number;
  createdAt: string;
  id: string;
  assetId: number;
  systemAssetId: number | null;
  sesion: string | null;
  /** Orden intradía configurado en la sesión (`system_assets.orden_intradia`). */
  assetOrder: number;
};

const COMPARISON_BASE_PORTFOLIO: AnalyticsPortfolio = {
  id: "racha-comparador",
  nombre: "Comparador de sistemas",
  // La comparación es 100 % en R: el capital solo alimenta métricas en $ que
  // el comparador no expone. Valores neutros para no arrastrar configuración.
  capital_base: 1,
  riesgo_por_operacion: 0.01,
  interes_compuesto: false,
  moneda: "USD",
  max_daily_dd_pct: null,
  max_total_dd_pct: null,
  tipo_dd_total: "estatico",
  // El comparador de sistemas recorre todo el histórico de la Bitácora aunque
  // la cuenta activa tenga un corte operativo configurado.
  fecha_inicio: null,
};

// El comparador solo usa métricas en R (independientes del instante actual).
const COMPARISON_NOW = "2000-01-01T00:00:00.000Z";

function validComparisonDateBound(value: unknown): string | null {
  return typeof value === "string" && isValidIsoDate(value) ? value : null;
}

function normalizeComparisonAssetFilter(filter: ComparisonAssetFilter): {
  scope: SystemComparisonAssetScope;
  requested: string[];
} {
  if (filter === "all") return { scope: "all", requested: [] };
  if (filter === undefined || filter === null || filter === "common") {
    return { scope: "common", requested: [] };
  }

  const raw = typeof filter === "string" ? [filter] : [...filter];
  const requested = [...new Set(raw.map((value) => String(value).trim().toUpperCase()).filter(Boolean))].sort(
    (a, b) => a.localeCompare(b),
  );

  return requested.length === 0
    ? { scope: "common", requested: [] }
    : { scope: "selected", requested };
}

function comparisonSymbol(
  trade: AnalyticsTrade,
  symbolById: ReadonlyMap<number, string>,
  assetId: number,
): string {
  const embedded = String(trade.asset?.simbolo ?? "").trim();
  if (embedded) return embedded.toUpperCase();
  const fallback = symbolById.get(assetId);
  if (fallback) return fallback.trim().toUpperCase();
  return `ACTIVO ${assetId}`;
}

function requiredWinRatePctForTarget(
  targetRR: number | null,
  breakEvenRate = 0,
): number | null {
  if (targetRR === null || targetRR <= 0) return null;
  const neutralRate = Number.isFinite(breakEvenRate)
    ? Math.min(1, Math.max(0, breakEvenRate))
    : 0;
  return ((1 - neutralRate) * 100) / (1 + targetRR);
}

function comparisonWinner(
  a: number | null | undefined,
  b: number | null | undefined,
  higherIsBetter = true,
): ComparisonWinner {
  if (
    a === null ||
    a === undefined ||
    b === null ||
    b === undefined ||
    !Number.isFinite(a) ||
    !Number.isFinite(b)
  ) {
    return "none";
  }
  if (Math.abs(a - b) <= EPSILON) return "tie";
  return (higherIsBetter ? a > b : a < b) ? "a" : "b";
}

function comparisonProfitFactorWinner(
  a: SystemComparisonMetrics,
  b: SystemComparisonMetrics,
): ComparisonWinner {
  if (a.totalOps <= 0 || b.totalOps <= 0) return "none";

  const aProfitableWithoutLosses = a.grossLossR <= EPSILON && a.grossProfitR > EPSILON;
  const bProfitableWithoutLosses = b.grossLossR <= EPSILON && b.grossProfitR > EPSILON;
  if (aProfitableWithoutLosses && bProfitableWithoutLosses) return "tie";
  if (aProfitableWithoutLosses) return "a";
  if (bProfitableWithoutLosses) return "b";

  return comparisonWinner(a.profitFactor, b.profitFactor, true);
}

function buildOverlayCurve(
  seriesA: readonly DailyEquityPoint[],
  seriesB: readonly DailyEquityPoint[],
): OverlayEquityPoint[] {
  const byDateA = new Map(seriesA.map((point) => [point.date, point]));
  const byDateB = new Map(seriesB.map((point) => [point.date, point]));
  const dates = [...new Set([...byDateA.keys(), ...byDateB.keys()])].sort((a, b) =>
    a.localeCompare(b),
  );

  let cumulativeA = 0;
  let cumulativeB = 0;

  return dates.map((date) => {
    const pointA = byDateA.get(date);
    const pointB = byDateB.get(date);
    if (pointA) cumulativeA = pointA.cumulativeR;
    if (pointB) cumulativeB = pointB.cumulativeR;
    const advantageR = cumulativeA - cumulativeB;

    return {
      date,
      cumulativeA,
      cumulativeB,
      dailyA: pointA?.dailyR ?? 0,
      dailyB: pointB?.dailyR ?? 0,
      tradesA: pointA?.trades ?? 0,
      tradesB: pointB?.trades ?? 0,
      advantageR: advantageR === 0 ? 0 : advantageR,
    };
  });
}

function summarizeAssetCandidates(candidates: readonly ComparisonCandidate[]): AssetComparisonMetrics {
  let totalR = 0;
  let wins = 0;
  for (const candidate of candidates) {
    totalR += candidate.result;
    if (candidate.result > 0) wins += 1;
  }

  const totalOps = candidates.length;
  return {
    totalOps,
    winRatePct: totalOps > 0 ? (wins / totalOps) * 100 : null,
    expectancyR: totalOps > 0 ? totalR / totalOps : null,
    totalR,
  };
}

type ComparisonSideResult = {
  metrics: SystemComparisonMetrics;
  dailySeries: DailyEquityPoint[];
};

function calculateComparisonSide(
  system: ComparisonSystem,
  targetRR: number | null,
  candidates: readonly ComparisonCandidate[],
): ComparisonSideResult {
  const assetKeys = new Set<string>();
  const assets: SimulationAsset[] = [];
  for (const candidate of candidates) {
    const assetKey = simulationSessionKey(
      system.id,
      candidate.assetId,
      candidate.systemAssetId,
      candidate.sesion,
    );
    if (assetKeys.has(assetKey)) continue;
    assetKeys.add(assetKey);
    assets.push({
      id: candidate.assetId,
      system_id: system.id,
      system_asset_id: candidate.systemAssetId,
      ...(candidate.sesion !== null ? { sesion: candidate.sesion } : {}),
      simbolo: candidate.symbol,
      rr_objetivo: targetRR ?? 0,
      desplazamiento_dia: 0,
      orden_intradia: candidate.assetOrder,
      activo_en_simulacion: true,
    });
  }

  const analytics = calculateTradingAnalytics({
    trades: candidates.map((candidate) => candidate.trade),
    portfolio: COMPARISON_BASE_PORTFOLIO,
    assets,
    now: COMPARISON_NOW,
  });
  const { edge, daily } = analytics;

  const winRatePct = edge.winRatePct;
  const breakEvenRate = edge.totalOps > 0 ? edge.breakEvenOps / edge.totalOps : 0;
  const requiredWinRatePct = requiredWinRatePctForTarget(targetRR, breakEvenRate);
  const rawWinRateMarginPct =
    winRatePct !== null && requiredWinRatePct !== null
      ? winRatePct - requiredWinRatePct
      : null;
  const winRateMarginPct =
    rawWinRateMarginPct !== null && Math.abs(rawWinRateMarginPct) <= EPSILON
      ? 0
      : rawWinRateMarginPct;
  const rawPayoffVsTargetRR =
    edge.payoffReal !== null && targetRR !== null ? edge.payoffReal - targetRR : null;
  const payoffVsTargetRR =
    rawPayoffVsTargetRR !== null && Math.abs(rawPayoffVsTargetRR) <= EPSILON
      ? 0
      : rawPayoffVsTargetRR;

  const metrics: SystemComparisonMetrics = {
    totalOps: edge.totalOps,
    winningOps: edge.winningOps,
    losingOps: edge.losingOps,
    breakEvenOps: edge.breakEvenOps,
    tradingDays: daily.tradingDays,
    winRatePct,
    lossRatePct: edge.lossRatePct,
    requiredWinRatePct,
    winRateMarginPct,
    averageWinR: edge.averageWinR,
    averageLossR: edge.averageLossR,
    payoffReal: edge.payoffReal,
    targetRR,
    payoffVsTargetRR,
    expectancyR: edge.expectancyR,
    totalR: edge.totalR,
    grossProfitR: edge.grossProfitR,
    grossLossR: edge.grossLossR,
    profitFactor: edge.profitFactor,
    kellyFraction: edge.kellyFraction,
    kellyPct: edge.kellyPct,
    sharpeAnnualized: daily.sharpeAnnualized,
    sortinoAnnualized: daily.sortinoAnnualized,
    maxDrawdownR: daily.maxDrawdownR,
    maxLosingStreak: edge.maxLosingStreak,
    maxWinningStreak: edge.maxWinningStreak,
  };

  return { metrics, dailySeries: daily.series };
}

/**
 * Compara dos sistemas R:R con los mismos filtros y devuelve métricas, curva
 * superpuesta, desglose por activo y ganadores por métrica.
 *
 * Si se omiten los ids, se eligen por defecto los sistemas 1:0.5 (A) y 1:0.75
 * (B); si no existen, el primero y el siguiente sistema distinto. Devuelve
 * `null` si un id explícito no existe en `systems` o si no hay dos sistemas.
 * Si los dos ids son iguales, ambos lados se calculan con las mismas
 * operaciones (todas las comparaciones quedan empatadas).
 */
export function compareTradingSystems(
  input: TradingSystemComparisonInput,
): SystemComparison | null {
  const byTarget = (target: number): ComparisonSystem | null =>
    input.systems.find((system) => Math.abs(Number(system.rr_objetivo) - target) < 0.0005) ?? null;

  const systemA =
    input.systemAId !== undefined
      ? input.systems.find((system) => system.id === input.systemAId) ?? null
      : (byTarget(0.5) ?? input.systems[0] ?? null);
  const systemB =
    input.systemBId !== undefined
      ? input.systems.find((system) => system.id === input.systemBId) ?? null
      : (byTarget(0.75) ??
        input.systems.find((system) => system.id !== systemA?.id) ??
        null);
  if (!systemA || !systemB) return null;

  const targetRRA = Number(systemA.rr_objetivo);
  const targetRRB = Number(systemB.rr_objetivo);
  const rrA = Number.isFinite(targetRRA) && targetRRA > 0 ? targetRRA : null;
  const rrB = Number.isFinite(targetRRB) && targetRRB > 0 ? targetRRB : null;

  const dateFrom = validComparisonDateBound(input.dateFrom);
  const dateTo = validComparisonDateBound(input.dateTo);
  const assetFilter = normalizeComparisonAssetFilter(input.assetFilter);

  const symbolById = new Map<number, string>();
  for (const asset of input.assets ?? []) {
    const id = Number(asset.id);
    if (Number.isFinite(id) && asset.simbolo && !symbolById.has(id)) {
      symbolById.set(id, String(asset.simbolo));
    }
  }
  const configuredOrderById = new Map<number, number>();
  for (const configured of input.systemAssets ?? []) {
    const id = Number(configured.id);
    const order = Number(configured.orden_intradia);
    if (Number.isFinite(id) && id > 0 && Number.isFinite(order)) {
      configuredOrderById.set(Math.trunc(id), order);
    }
  }

  const candidates: ComparisonCandidate[] = [];
  for (const trade of input.trades) {
    const sides: Array<"a" | "b"> = [];
    if (trade.system_id === systemA.id) sides.push("a");
    if (trade.system_id === systemB.id) sides.push("b");
    if (sides.length === 0) continue;

    const date = String(trade.fecha_operativa ?? "");
    const result = Number(trade.resultado_r);
    const assetId = Number(trade.asset_id);
    if (!isValidIsoDate(date) || !Number.isFinite(result) || !Number.isFinite(assetId)) {
      continue;
    }
    if (dateFrom !== null && date < dateFrom) continue;
    if (dateTo !== null && date > dateTo) continue;

    const symbol = comparisonSymbol(trade, symbolById, assetId);
    const rawLinkId = Number(trade.system_asset_id);
    const systemAssetId =
      Number.isFinite(rawLinkId) && rawLinkId > 0 ? Math.trunc(rawLinkId) : null;
    const sesion =
      typeof trade.sesion === "string" && trade.sesion.trim()
        ? trade.sesion.trim()
        : null;
    const embeddedOrder = Number(trade.asset?.orden_intradia);
    const configuredOrder =
      systemAssetId !== null ? configuredOrderById.get(systemAssetId) : undefined;
    const assetOrder =
      configuredOrder !== undefined
        ? configuredOrder
        : Number.isFinite(embeddedOrder)
          ? embeddedOrder
          : 0;
    for (const side of sides) {
      candidates.push({
        trade,
        side,
        symbol,
        date,
        result,
        createdAt: String(trade.created_at ?? ""),
        id: String(trade.id ?? ""),
        assetId,
        systemAssetId,
        sesion,
        assetOrder,
      });
    }
  }

  candidates.sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    if (byDate !== 0) return byDate;
    const byAssetOrder = a.assetOrder - b.assetOrder;
    if (byAssetOrder !== 0) return byAssetOrder;
    const byCreation = a.createdAt.localeCompare(b.createdAt);
    if (byCreation !== 0) return byCreation;
    const byId = a.id.localeCompare(b.id);
    if (byId !== 0) return byId;
    return a.side.localeCompare(b.side);
  });

  const symbolsA = new Set(
    candidates.filter((candidate) => candidate.side === "a").map((candidate) => candidate.symbol),
  );
  const symbolsB = new Set(
    candidates.filter((candidate) => candidate.side === "b").map((candidate) => candidate.symbol),
  );
  const availableAssets = [...new Set([...symbolsA, ...symbolsB])].sort((a, b) =>
    a.localeCompare(b),
  );
  const commonAssets = availableAssets.filter(
    (symbol) => symbolsA.has(symbol) && symbolsB.has(symbol),
  );

  let selectedAssets: string[];
  if (assetFilter.scope === "common") {
    selectedAssets = commonAssets;
  } else if (assetFilter.scope === "all") {
    selectedAssets = availableAssets;
  } else {
    const availableSet = new Set(availableAssets);
    selectedAssets = assetFilter.requested
      .filter((symbol) => availableSet.has(symbol))
      .sort((a, b) => a.localeCompare(b));
  }

  const selectedSet = new Set(selectedAssets);
  const scoped = candidates.filter((candidate) => selectedSet.has(candidate.symbol));
  const scopedA = scoped.filter((candidate) => candidate.side === "a");
  const scopedB = scoped.filter((candidate) => candidate.side === "b");

  const sideA = calculateComparisonSide(systemA, rrA, scopedA);
  const sideB = calculateComparisonSide(systemB, rrB, scopedB);
  const metricsA = sideA.metrics;
  const metricsB = sideB.metrics;
  const bothHaveData = metricsA.totalOps > 0 && metricsB.totalOps > 0;

  const pickWinner = (
    a: number | null,
    b: number | null,
    higherIsBetter = true,
  ): ComparisonWinner =>
    bothHaveData ? comparisonWinner(a, b, higherIsBetter) : "none";

  const winners: SystemComparisonWinners = {
    winRatePct: pickWinner(metricsA.winRatePct, metricsB.winRatePct, true),
    winRateMarginPct: pickWinner(metricsA.winRateMarginPct, metricsB.winRateMarginPct, true),
    payoffReal: pickWinner(metricsA.payoffReal, metricsB.payoffReal, true),
    payoffVsTargetRR: pickWinner(metricsA.payoffVsTargetRR, metricsB.payoffVsTargetRR, true),
    expectancyR: pickWinner(metricsA.expectancyR, metricsB.expectancyR, true),
    totalR: pickWinner(metricsA.totalR, metricsB.totalR, true),
    profitFactor: comparisonProfitFactorWinner(metricsA, metricsB),
    kellyPct: pickWinner(metricsA.kellyPct, metricsB.kellyPct, true),
    sharpeAnnualized: pickWinner(metricsA.sharpeAnnualized, metricsB.sharpeAnnualized, true),
    sortinoAnnualized: pickWinner(metricsA.sortinoAnnualized, metricsB.sortinoAnnualized, true),
    maxDrawdownR: pickWinner(metricsA.maxDrawdownR, metricsB.maxDrawdownR, false),
    maxLosingStreak: pickWinner(metricsA.maxLosingStreak, metricsB.maxLosingStreak, false),
  };

  const candidatesBySymbol = new Map<string, ComparisonCandidate[]>();
  for (const candidate of scoped) {
    const bucket = candidatesBySymbol.get(candidate.symbol);
    if (bucket) bucket.push(candidate);
    else candidatesBySymbol.set(candidate.symbol, [candidate]);
  }

  const byAsset: AssetComparisonRow[] = selectedAssets.map((simbolo) => {
    const bucket = candidatesBySymbol.get(simbolo) ?? [];
    const a = summarizeAssetCandidates(bucket.filter((candidate) => candidate.side === "a"));
    const b = summarizeAssetCandidates(bucket.filter((candidate) => candidate.side === "b"));
    const assetWinners: AssetComparisonWinners = {
      winRatePct: comparisonWinner(a.winRatePct, b.winRatePct, true),
      expectancyR: comparisonWinner(a.expectancyR, b.expectancyR, true),
      totalR: comparisonWinner(
        a.totalOps > 0 ? a.totalR : null,
        b.totalOps > 0 ? b.totalR : null,
        true,
      ),
    };

    return {
      simbolo,
      a,
      b,
      winners: assetWinners,
      overallWinner: assetWinners.totalR,
    };
  });

  const firstDate = scoped.length > 0 ? scoped[0].date : null;
  const lastDate = scoped.length > 0 ? scoped[scoped.length - 1].date : null;

  return {
    systemA: {
      id: systemA.id,
      nombre: String(systemA.nombre || systemA.id),
      rrObjetivo: rrA,
      metrics: metricsA,
    },
    systemB: {
      id: systemB.id,
      nombre: String(systemB.nombre || systemB.id),
      rrObjetivo: rrB,
      metrics: metricsB,
    },
    curve: buildOverlayCurve(sideA.dailySeries, sideB.dailySeries),
    byAsset,
    winners,
    meta: {
      assetScope: assetFilter.scope,
      selectedAssets,
      commonAssets,
      availableAssets,
      dateFrom,
      dateTo,
      firstDate,
      lastDate,
    },
  };
}

/** Nombre en español del comparador, equivalente a `compareTradingSystems`. */
export const compararSistemasTrading = compareTradingSystems;

/**
 * Nombre alternativo en español para el punto de entrada principal.
 * Útil si prefieres importar `calcularAnaliticaTrading`.
 */
export const calcularAnaliticaTrading = calculateTradingAnalytics;

/** Compatibilidad con el nombre en español de la fecha operativa. */
export const calcularFechaOperativa = getOperationalDate;

/* ========================================================================== */
/*  Simulador de Montecarlo: meta, ruina y abanico de proyección              */
/* ========================================================================== */

/**
 * RACHA · MONTECARLO
 * ============================================================================
 * Función pura que proyecta la cuenta activa N operaciones hacia el futuro.
 * No consulta Supabase ni modifica el esquema: usa las mismas operaciones que
 * el resto de /analitica y las reglas del portafolio seleccionado.
 *
 * Decisiones:
 *
 *  · Fuente de los R:
 *      - "historical": bootstrap con reemplazo sobre los resultado_r reales
 *        incluidos (pares activos de la simulación y fechas/resultados válidos).
 *        Conserva colas, ceros y distribución empírica; no supone normalidad.
 *      - "manual": Bernoulli con % de acierto y payoff personalizados. Las
 *        ganadoras suman +payoff R y las perdedoras −1R. Útil con pocas
 *        operaciones o para estresar hipótesis.
 *
 *  · Dinero: 1R = equity × riesgo_por_operacion con interés compuesto;
 *    sin interés compuesto, 1R = capital_base × riesgo_por_operacion. Es la
 *    misma convención que `calculateTradingAnalytics`.
 *
 *  · Límite de drawdown total: se respeta max_total_dd_pct con la definición
 *    de la cuenta. "estatico" mide la caída contra capital_base; "trailing",
 *    contra el máximo equity alcanzado. El drawdown máximo que se reporta usa
 *    esa misma definición. Si la cuenta no tiene límite total, la "ruina" se
 *    mide como equity <= 0 (cuenta quemada). El límite diario no se simula:
 *    el horizonte son operaciones, no jornadas.
 *
 *  · Eventos excluyentes por trayectoria: "meta" si el equity alcanza
 *    capital_base × (1 + meta%) antes de tocar el límite; "ruina" si toca el
 *    límite primero; "sin resolver" si termina el horizonte sin ninguno.
 *    Las tres probabilidades suman 100. La trayectoria sigue simulándose hasta
 *    N para describir el capital final y el abanico; el desenlace (meta/ruina)
 *    se fija en el primer evento.
 *
 *  · Percentiles con interpolación lineal (PERCENTILE.INC) sobre las
 *    simulaciones. El escenario conservador empareja el capital final P5 con
 *    el drawdown máximo P95; el optimista, P95 con P5; el mediano, P50/P50.
 *
 *  · Determinista: la misma entrada y semilla producen exactamente el mismo
 *    resultado. La UI cambia la semilla con "Recalcular" para remuestrear.
 */

export const MONTE_CARLO_SIMULATIONS = 1000 as const;
export const MONTE_CARLO_DEFAULT_SEED = 20260101 as const;
export const MONTE_CARLO_HORIZONS = [50, 100, 200] as const;
export type MonteCarloHorizon = (typeof MONTE_CARLO_HORIZONS)[number];
export type MonteCarloMode = "historical" | "manual";

const MAX_MONTE_CARLO_SIMULATIONS = 20_000;
const MAX_MONTE_CARLO_HORIZON = 5_000;

export type MonteCarloManualParams = {
  /** % de acierto entre 0 y 100. */
  winRatePct: number;
  /** R ganados por acierto. Cada fallo pierde exactamente 1R. */
  payoff: number;
};

export type MonteCarloInput = {
  /** Operaciones de la cuenta (se filtran igual que en el motor estadístico). */
  trades: readonly AnalyticsTrade[];
  portfolio: AnalyticsPortfolio;
  assets: readonly SimulationAsset[];
  /** Número de operaciones futuras a simular. Por defecto 100. */
  horizon?: number;
  /** Meta de ganancia en % sobre capital_base. Por defecto 10. */
  targetReturnPct?: number;
  /** "historical" (por defecto) o "manual". */
  mode?: MonteCarloMode;
  /** Obligatorio en modo manual. */
  manual?: MonteCarloManualParams | null;
  /** Número de simulaciones. Por defecto 1,000. */
  simulations?: number;
  /** Semilla del generador pseudoaleatorio (misma semilla = mismo resultado). */
  seed?: number;
};

export type MonteCarloPercentiles = {
  p5: number;
  p50: number;
  p95: number;
};

export type MonteCarloScenarioKey = "conservative" | "median" | "optimistic";

export type MonteCarloScenario = {
  key: MonteCarloScenarioKey;
  label: string;
  /** Percentil del capital final que representa. */
  capitalPercentile: 5 | 50 | 95;
  /** Percentil del drawdown máximo emparejado (invertido para ser coherente). */
  drawdownPercentile: 95 | 50 | 5;
  finalEquityUsd: number;
  /** Variación del capital final frente a capital_base, en %. */
  returnPct: number;
  /** Drawdown máximo con la definición de la cuenta (estático o trailing), en %. */
  maxDrawdownPct: number;
};

export type MonteCarloFanPoint = {
  /** Número de operación simulada: 0 = capital base. */
  trade: number;
  p5: number;
  p50: number;
  p95: number;
  /**
   * Equity en el que se tocaría el límite total de drawdown en este paso.
   * Estático: constante. Trailing: mediana del umbral de las trayectorias.
   * null si la cuenta no tiene límite total configurado.
   */
  drawdownLimit: number | null;
};

export type MonteCarloResult = {
  mode: MonteCarloMode;
  simulations: number;
  horizon: number;
  seed: number;
  /** Operaciones reales usadas como muestra (0 en modo manual). */
  tradesUsed: number;
  capitalBase: number;
  currency: string;
  riskPerOperation: number;
  compounding: boolean;
  drawdownType: DrawdownType;
  /** Límite total configurado en %; null si la cuenta no tiene límite. */
  drawdownLimitPct: number | null;
  /** true cuando la ruina se define por max_total_dd_pct; false = equity <= 0. */
  hasDrawdownLimit: boolean;
  targetReturnPct: number;
  targetEquityUsd: number;
  /** % de acierto de la fuente (histórico o manual). */
  winRatePct: number;
  /** Payoff de la fuente: ganancia media / |pérdida media|. */
  payoff: number | null;
  expectancyR: number | null;
  probabilityTargetPct: number;
  probabilityRuinPct: number;
  probabilityUnresolvedPct: number;
  meanFinalEquityUsd: number;
  medianFinalEquityUsd: number;
  finalEquityPercentiles: MonteCarloPercentiles;
  maxDrawdownPctPercentiles: MonteCarloPercentiles;
  scenarios: {
    conservative: MonteCarloScenario;
    median: MonteCarloScenario;
    optimistic: MonteCarloScenario;
  };
  /** Puntos del abanico, de la operación 0 a la N. */
  fan: MonteCarloFanPoint[];
  counts: { target: number; ruin: number; unresolved: number };
};

/** Generador pseudoaleatorio reproducible (Mulberry32). */
function createSeededRandom(seed: number): () => number {
  let state = Math.trunc(seed) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quantilesFromUnsorted(values: readonly number[]): MonteCarloPercentiles {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    p5: quantileFromSorted(sorted, 0.05) ?? 0,
    p50: quantileFromSorted(sorted, 0.5) ?? 0,
    p95: quantileFromSorted(sorted, 0.95) ?? 0,
  };
}

function describeMonteCarloSample(values: readonly number[]): {
  winRatePct: number | null;
  payoff: number | null;
  expectancyR: number | null;
} {
  if (values.length === 0) return { winRatePct: null, payoff: null, expectancyR: null };

  let wins = 0;
  let grossProfit = 0;
  let lossCount = 0;
  let grossLoss = 0;
  let total = 0;
  for (const value of values) {
    total += value;
    if (value > 0) {
      wins += 1;
      grossProfit += value;
    } else if (value < 0) {
      lossCount += 1;
      grossLoss += Math.abs(value);
    }
  }

  const averageWin = wins > 0 ? grossProfit / wins : null;
  const averageLoss = lossCount > 0 ? grossLoss / lossCount : null;
  return {
    winRatePct: (wins / values.length) * 100,
    payoff:
      averageWin !== null && averageLoss !== null && averageLoss > 0
        ? averageWin / averageLoss
        : null,
    expectancyR: total / values.length,
  };
}

export function runMonteCarlo(input: MonteCarloInput): MonteCarloResult | null {
  const capitalBase = Math.max(0, finiteNumber(input.portfolio.capital_base, 0));
  if (capitalBase <= 0) return null;

  const riskFraction = clamp(finiteNumber(input.portfolio.riesgo_por_operacion, 0), 0, 1);
  const compounding = Boolean(input.portfolio.interes_compuesto);
  const drawdownType: DrawdownType =
    input.portfolio.tipo_dd_total === "trailing" ? "trailing" : "estatico";
  const drawdownLimitPct = normalizeLimitPct(input.portfolio.max_total_dd_pct);
  const hasDrawdownLimit = drawdownLimitPct !== null;

  const rawTarget = finiteNumber(input.targetReturnPct, Number.NaN);
  const targetReturnPct =
    Number.isFinite(rawTarget) && rawTarget > 0 ? rawTarget : 10;

  const rawHorizon = finiteNumber(input.horizon, 100);
  const horizon = clamp(Math.trunc(rawHorizon), 1, MAX_MONTE_CARLO_HORIZON);
  const rawSimulations = finiteNumber(input.simulations, MONTE_CARLO_SIMULATIONS);
  const simulations = clamp(Math.trunc(rawSimulations), 1, MAX_MONTE_CARLO_SIMULATIONS);
  const seed = Math.trunc(finiteNumber(input.seed, MONTE_CARLO_DEFAULT_SEED)) >>> 0;
  const mode: MonteCarloMode = input.mode === "manual" ? "manual" : "historical";

  // 1) Fuente de resultados en R: muestra real filtrada o Bernoulli manual.
  let historicalValues: number[] = [];
  let winRatePct: number;
  let payoff: number | null;
  let expectancyR: number | null;

  if (mode === "manual") {
    const winRate = finiteNumber(input.manual?.winRatePct, Number.NaN);
    const manualPayoff = finiteNumber(input.manual?.payoff, Number.NaN);
    if (
      !Number.isFinite(winRate) ||
      winRate < 0 ||
      winRate > 100 ||
      !Number.isFinite(manualPayoff) ||
      manualPayoff <= 0
    ) {
      return null;
    }
    winRatePct = winRate;
    payoff = manualPayoff;
    const p = winRate / 100;
    expectancyR = p * manualPayoff - (1 - p);
  } else {
    // Mismo universo que calculateTradingAnalytics: pares activos y datos válidos.
    const activeKeys = new Set<string>();
    for (const rawAsset of input.assets) {
      if (rawAsset.activo_en_simulacion === false) continue;
      const assetId = Number(rawAsset.id);
      if (!Number.isFinite(assetId)) continue;
      const systemId =
        rawAsset.system_id === null || rawAsset.system_id === undefined
          ? null
          : String(rawAsset.system_id);
      activeKeys.add(identityOf({ ...rawAsset, system_id: systemId }, assetId));
    }
    const startCutoff = normalizeEffectivePortfolioStartDate(input.portfolio);

    for (const rawTrade of input.trades) {
      const result = Number(rawTrade.resultado_r);
      const assetId = Number(rawTrade.asset_id);
      const date = String(rawTrade.fecha_operativa ?? "");
      const systemId =
        rawTrade.system_id === null || rawTrade.system_id === undefined
          ? null
          : String(rawTrade.system_id);
      if (!Number.isFinite(result) || !Number.isFinite(assetId) || !isValidIsoDate(date)) {
        continue;
      }
      if (!activeKeys.has(identityOf({ ...rawTrade, system_id: systemId }, assetId))) continue;
      if (!isTradeIncludedByPortfolioStartDate(rawTrade, startCutoff)) continue;
      historicalValues.push(result);
    }

    if (historicalValues.length === 0) return null;

    const sample = describeMonteCarloSample(historicalValues);
    winRatePct = sample.winRatePct ?? 0;
    payoff = sample.payoff;
    expectancyR = sample.expectancyR;
  }

  const sampleSize = historicalValues.length;
  const manualProbability = clamp(winRatePct / 100, 0, 1);
  const manualPayoffValue = payoff ?? 1;
  const random = createSeededRandom(seed);

  const drawResultR = (): number => {
    if (mode === "manual") {
      return random() < manualProbability ? manualPayoffValue : -1;
    }
    const index = Math.floor(random() * sampleSize);
    return historicalValues[Math.min(sampleSize - 1, Math.max(0, index))];
  };

  // 2) Simulación por trayectorias.
  const targetEquityUsd = capitalBase * (1 + targetReturnPct / 100);
  const limitFactor = hasDrawdownLimit ? 1 - (drawdownLimitPct as number) / 100 : null;

  const equityPaths: number[][] = Array.from(
    { length: horizon + 1 },
    () => new Array<number>(simulations),
  );
  const limitPaths: number[][] | null = hasDrawdownLimit
    ? Array.from({ length: horizon + 1 }, () => new Array<number>(simulations))
    : null;
  const finalEquities = new Array<number>(simulations);
  const maxDrawdowns = new Array<number>(simulations);
  const counts = { target: 0, ruin: 0, unresolved: 0 };

  for (let sim = 0; sim < simulations; sim += 1) {
    let equity = capitalBase;
    let peak = capitalBase;
    let maxDrawdownPct = 0;
    let outcome: "target" | "ruin" | null = null;
    let bankrupt = false;

    equityPaths[0][sim] = capitalBase;
    if (limitPaths) limitPaths[0][sim] = capitalBase * (limitFactor as number);

    for (let step = 1; step <= horizon; step += 1) {
      if (!bankrupt) {
        const resultR = drawResultR();
        const riskDollars = compounding
          ? Math.max(0, equity) * riskFraction
          : capitalBase * riskFraction;
        equity += resultR * riskDollars;
        if (equity <= 0) {
          // Cuenta quemada: el equity no puede seguir cayendo por debajo de cero.
          equity = 0;
          bankrupt = true;
        }
        if (equity > peak) peak = equity;

        const reference = drawdownType === "trailing" ? peak : capitalBase;
        const drawdownPct =
          reference > 0 ? Math.max(0, ((reference - equity) / reference) * 100) : 0;
        if (drawdownPct > maxDrawdownPct) maxDrawdownPct = drawdownPct;

        if (outcome === null) {
          const breached = hasDrawdownLimit
            ? drawdownPct + EPSILON >= (drawdownLimitPct as number)
            : equity <= EPSILON;
          if (breached) outcome = "ruin";
          else if (equity + EPSILON >= targetEquityUsd) outcome = "target";
        }
      }

      equityPaths[step][sim] = equity;
      if (limitPaths) {
        // Umbral de violación del límite: capital base (estático) o máximo
        // alcanzado hasta ahora (trailing).
        const boundaryReference = drawdownType === "trailing" ? peak : capitalBase;
        limitPaths[step][sim] = boundaryReference * (limitFactor as number);
      }
    }

    finalEquities[sim] = equity;
    maxDrawdowns[sim] = maxDrawdownPct;
    if (outcome === "target") counts.target += 1;
    else if (outcome === "ruin") counts.ruin += 1;
    else counts.unresolved += 1;
  }

  // 3) Agregados: percentiles, escenarios y abanico.
  const finalEquityPercentiles = quantilesFromUnsorted(finalEquities);
  const maxDrawdownPctPercentiles = quantilesFromUnsorted(maxDrawdowns);

  const scenario = (
    key: MonteCarloScenarioKey,
    label: string,
    capitalPercentile: 5 | 50 | 95,
    drawdownPercentile: 95 | 50 | 5,
    finalEquityUsd: number,
    maxDrawdownPct: number,
  ): MonteCarloScenario => ({
    key,
    label,
    capitalPercentile,
    drawdownPercentile,
    finalEquityUsd,
    returnPct: ((finalEquityUsd - capitalBase) / capitalBase) * 100,
    maxDrawdownPct,
  });

  const scenarios = {
    conservative: scenario(
      "conservative",
      "Conservador",
      5,
      95,
      finalEquityPercentiles.p5,
      maxDrawdownPctPercentiles.p95,
    ),
    median: scenario(
      "median",
      "Mediano",
      50,
      50,
      finalEquityPercentiles.p50,
      maxDrawdownPctPercentiles.p50,
    ),
    optimistic: scenario(
      "optimistic",
      "Optimista",
      95,
      5,
      finalEquityPercentiles.p95,
      maxDrawdownPctPercentiles.p5,
    ),
  };

  const fan: MonteCarloFanPoint[] = [];
  for (let step = 0; step <= horizon; step += 1) {
    const equityQuantiles = quantilesFromUnsorted(equityPaths[step]);
    let drawdownLimit: number | null = null;
    if (limitPaths) {
      const sortedLimits = [...limitPaths[step]].sort((a, b) => a - b);
      drawdownLimit = quantileFromSorted(sortedLimits, 0.5) ?? sortedLimits[0] ?? null;
    }
    fan.push({
      trade: step,
      p5: equityQuantiles.p5,
      p50: equityQuantiles.p50,
      p95: equityQuantiles.p95,
      drawdownLimit,
    });
  }

  const meanFinalEquityUsd =
    finalEquities.reduce((sum, value) => sum + value, 0) / simulations;

  return {
    mode,
    simulations,
    horizon,
    seed,
    tradesUsed: mode === "historical" ? sampleSize : 0,
    capitalBase,
    currency: String(input.portfolio.moneda || "USD"),
    riskPerOperation: riskFraction,
    compounding,
    drawdownType,
    drawdownLimitPct,
    hasDrawdownLimit,
    targetReturnPct,
    targetEquityUsd,
    winRatePct,
    payoff,
    expectancyR,
    probabilityTargetPct: (counts.target / simulations) * 100,
    probabilityRuinPct: (counts.ruin / simulations) * 100,
    probabilityUnresolvedPct: (counts.unresolved / simulations) * 100,
    meanFinalEquityUsd,
    medianFinalEquityUsd: finalEquityPercentiles.p50,
    finalEquityPercentiles,
    maxDrawdownPctPercentiles,
    scenarios,
    fan,
    counts,
  };
}
