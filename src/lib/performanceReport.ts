import type { Portfolio, Trade } from "@/types/trading";
import {
  buildAxiSelectProjectionForPortfolio,
  type AxiSelectProjection,
} from "./axiSelect";
import { MONTH_NAMES_ES, WEEKDAY_NAMES_ES } from "./calendar";
import {
  buildPropFirmReportSummary,
  propFirmEffectiveRiskFraction,
  resolveEffectivePortfolioStartDate,
  resolvePropFirmAccountSettings,
  type PropFirmReportSummary,
} from "./propFirmAccount";
import { getBogotaDateTime, isValidIsoDate } from "./tradingAnalytics";

/**
 * RACHA · INFORMES DE RENDIMIENTO
 * ============================================================================
 * Funciones puras para /informes. No consultan Supabase: reciben las
 * operaciones que ya carga WorkspaceProvider para la cuenta activa.
 *
 * Decisiones:
 *  · Los períodos se calculan con fechas ISO y UTC, sin depender de la zona
 *    horaria del dispositivo. La semana siempre va de lunes a domingo.
 *  · El equivalente en dinero reproduce la curva de equity de la cuenta:
 *    1R = base × riesgo (sin interés compuesto) o equity × riesgo (con interés
 *    compuesto). Se recorre TODO el historial de la cuenta para que una
 *    operación de una semana o mes anterior afecte correctamente al equity
 *    disponible al inicio del período consultado.
 *  · Los trades se ordenan con la misma secuencia canónica del motor:
 *    fecha, orden intradía del activo, created_at e id.
 *  · Los importes en dinero usan la moneda de la cuenta; R y USD se muestran
 *    con la convención es-CO de Racha.
 */

const DAY_MS = 86_400_000;
const RESULT_EPSILON = 1e-9;
const REPORT_LOCALE = "es-CO";
const MINUS = "\u2212";

export const PERFORMANCE_REPORT_PERIODS = ["daily", "weekly", "monthly"] as const;
export type PerformanceReportPeriod = (typeof PERFORMANCE_REPORT_PERIODS)[number];

export const PERFORMANCE_REPORT_DISPLAY_MODES = ["R", "USD", "BOTH"] as const;
export type PerformanceReportDisplayMode = (typeof PERFORMANCE_REPORT_DISPLAY_MODES)[number];

/** Alcance del informe: una cuenta concreta o un sistema completo consolidado. */
export const PERFORMANCE_REPORT_SCOPES = ["account", "system"] as const;
export type PerformanceReportScope = (typeof PERFORMANCE_REPORT_SCOPES)[number];

export type PerformanceReportSign = "positive" | "negative" | "flat";
export type PerformanceReportStatus = "current" | "closed" | "future";

/** Entrada mínima de una operación; un Trade completo del workspace la cumple. */
export type PerformanceReportTrade = Pick<
  Trade,
  "id" | "fecha_operativa" | "resultado_r" | "created_at"
> & {
  /** Solo las operaciones reales alimentan el informe consolidado por sistema. */
  es_demo?: boolean;
  system_id?: string | null;
  system_asset_id?: number | null;
  sesion?: string | null;
  asset: { simbolo?: string | null; orden_intradia?: number | null } | null;
};

/** Sistema mínimo para construir el informe consolidado. */
export type PerformanceReportSystem = {
  id: string;
  nombre: string;
  rr_objetivo: number;
};

/**
 * Activo/sesión configurado en el sistema. El informe consolidado lo incluye
 * siempre en el desglose, aunque en el período consultado no tenga trades.
 */
export type PerformanceReportSystemAsset = {
  symbol: string;
  session?: string | null;
  order?: number | null;
};

/** Entrada del informe consolidado de un sistema completo (Bitácora Maestra). */
export type SystemPerformanceReportInput = {
  trades: readonly PerformanceReportTrade[];
  system: PerformanceReportSystem;
  /** Configuración completa de activos/sesiones del sistema. */
  assets?: readonly PerformanceReportSystemAsset[];
  period: PerformanceReportPeriod;
  /** Cualquier fecha ISO del período que se quiere consultar. */
  anchorDate: string;
  /** Inyectable para pruebas; por defecto, el instante actual. */
  now?: Date | string | number;
};

export type PerformanceReportPortfolio = Pick<
  Portfolio,
  "nombre" | "capital_base" | "riesgo_por_operacion" | "interes_compuesto" | "moneda"
> &
  Partial<
    Pick<
      Portfolio,
      "es_axi_select" | "axi_fase" | "axi_multiplicador" | "axi_profit_share"
      | "es_prop_firm" | "prop_fases" | "prop_fase_actual"
      | "prop_objetivo_f1_pct" | "prop_objetivo_f2_pct" | "prop_dias_minimos"
      | "prop_dd_diario_pct" | "prop_dd_total_pct" | "prop_dd_tipo"
      | "prop_profit_split" | "prop_frecuencia_pago" | "prop_fee_monto"
      | "prop_riesgo_evaluacion_pct" | "prop_riesgo_fondeada_pct"
      | "prop_fecha_inicio_etapa" | "fecha_inicio"
    >
  >;

export type PerformanceReportInput = {
  trades: readonly PerformanceReportTrade[];
  portfolio: PerformanceReportPortfolio;
  period: PerformanceReportPeriod;
  /** Cualquier fecha ISO del período que se quiere consultar. */
  anchorDate: string;
  /** Inyectable para pruebas; por defecto, el instante actual. */
  now?: Date | string | number;
};

export type PerformanceReportRange = {
  period: PerformanceReportPeriod;
  /** Inicio normalizado: fecha, lunes de la semana o día 1 del mes. */
  anchorDate: string;
  startDate: string;
  endDate: string;
};

export type PerformanceReportRow = {
  key: string;
  label: string;
  symbol: string;
  session: string;
  /** «Operación Ganadora» en diario; «4 trades · Win rate 75%» en agrupados. */
  detailLabel: string;
  trades: number;
  wins: number;
  losses: number;
  breakEven: number;
  winRatePct: number | null;
  resultR: number;
  resultUsd: number;
  sign: PerformanceReportSign;
};

export type PerformanceReportSummary = {
  totalTrades: number;
  wins: number;
  losses: number;
  breakEven: number;
  totalR: number;
  totalUsd: number;
  /** Ganancias brutas en R (suma de trades positivos), siempre positivas. */
  grossProfitR: number;
  /** Pérdidas brutas en R (magnitud de la suma de trades negativos). */
  grossLossR: number;
  grossProfitUsd: number;
  /** Pérdidas brutas en dinero, en magnitud positiva. */
  grossLossUsd: number;
  /** 0–100, o null si no hay operaciones. */
  winRatePct: number | null;
  winRateLabel: string;
  proportionLabel: string;
  /**
   * Rendimiento porcentual del período: PnL en dinero / capital de referencia.
   * Con interés compuesto la referencia es el balance al iniciar el período;
   * con interés simple, el capital base. Si no hay referencia en dinero se
   * aproxima con resultadoR × riesgoPorOperacion%.
   */
  returnPct: number;
};

/** Punto diario de la curva de equity del mes (incluye días sin operaciones). */
export type PerformanceReportEquityPoint = {
  date: string;
  day: number;
  /** Equity de la cuenta al cierre de ese día (USD de la cuenta). */
  equityUsd: number;
  /** PnL acumulado del mes hasta ese día, en R. */
  cumulativeR: number;
  /** PnL acumulado del mes hasta ese día, en dinero. */
  cumulativeUsd: number;
  /** Resultado solo de ese día (0 si no hubo actividad). */
  dailyR: number;
  dailyUsd: number;
  trades: number;
};

/** Semana calendario del mes: días 1–7, 8–14, 15–21, 22–28 y 29–fin. */
export type PerformanceReportMonthWeek = {
  week: number;
  label: string;
  rangeLabel: string;
  /** null cuando el mes no alcanza a tener días en esa semana (p. ej. febrero). */
  startDate: string | null;
  endDate: string | null;
  trades: number;
  wins: number;
  losses: number;
  breakEven: number;
  winRatePct: number | null;
  resultR: number;
  resultUsd: number;
  /** Rendimiento de la semana sobre su capital de referencia. */
  returnPct: number;
};

export type PerformanceReportMonthDay = {
  date: string;
  day: number;
  trades: number;
  wins: number;
  losses: number;
  breakEven: number;
  winRatePct: number | null;
  resultR: number;
  resultUsd: number;
};

export type PerformanceReportWinningStreak = {
  /** Operaciones ganadoras consecutivas (un break-even corta la racha). */
  length: number;
  startDate: string;
  endDate: string;
  resultR: number;
};

/** Analítica específica del informe mensual panorámico. */
export type PerformanceReportMonthly = {
  monthName: string;
  year: number;
  initialEquityUsd: number;
  finalEquityUsd: number;
  /** Variación % del equity durante el mes; null si no hubo actividad. */
  netReturnPct: number | null;
  /** Un punto por cada día natural del mes, en orden ascendente. */
  equity: PerformanceReportEquityPoint[];
  /** Siempre 5 entradas (Semana 1 … Semana 5), aunque alguna quede vacía. */
  weeks: PerformanceReportMonthWeek[];
  bestDay: PerformanceReportMonthDay | null;
  worstDay: PerformanceReportMonthDay | null;
  bestWinStreak: PerformanceReportWinningStreak | null;
  profitFactor: number | null;
  maxDrawdownPct: number | null;
  maxDrawdownUsd: number;
  /** Máximo drawdown del mes medido en múltiplos de R. */
  maxDrawdownR: number;
  winningDays: number;
  losingDays: number;
  flatDays: number;
  tradingDays: number;
};

export type PerformanceReport = {
  period: PerformanceReportPeriod;
  anchorDate: string;
  startDate: string;
  endDate: string;
  reportLabel: string;
  title: string;
  /** Fecha o rango exacto en español (sin la coletilla de zona horaria). */
  periodLabel: string;
  accountName: string;
  currency: string;
  capitalBase: number;
  riskPerOperation: number;
  compounding: boolean;
  hasActivity: boolean;
  operatedAssets: string[];
  summary: PerformanceReportSummary;
  /** Alias directo de `summary.returnPct` para leer el rendimiento del período. */
  returnPct: number;
  /** Ordenadas por resultado R descendente en semanal/mensual. */
  breakdown: PerformanceReportRow[];
  breakdownLabel: string;
  sign: PerformanceReportSign;
  status: PerformanceReportStatus;
  /** «Jornada cerrada», «Semana en curso», «Mes futuro»… */
  statusLabel: string;
  todayBogota: string;
  generatedAtBogota: ReturnType<typeof getBogotaDateTime>;
  /**
   * Proyección Axi Select del período (PnL de cuenta base → asignación →
   * neto retirable). null si la cuenta no pertenece al programa.
   */
  axiSelect: AxiSelectProjection | null;
  /**
   * Resumen de retiro Prop Firm del período. Solo se rellena cuando la cuenta
   * es de fondeo CFD y está en etapa Fondeada; en el resto es null.
   */
  propFirm: PropFirmReportSummary | null;
  /** Analítica mensual enriquecida; null en los informes diario y semanal. */
  monthly: PerformanceReportMonthly | null;
  /** Una cuenta concreta o un sistema completo consolidado. */
  scope: PerformanceReportScope;
  /** Nombre del sistema; null en los informes de cuenta. */
  systemName: string | null;
  /** R:R objetivo del sistema; null en los informes de cuenta. */
  systemRr: number | null;
};

/* ========================================================================== */
/*  Fechas de calendario (ISO, UTC, independientes del dispositivo)           */
/* ========================================================================== */

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function utcDateFromIso(date: string): Date {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function isoFromUtcDate(date: Date): string {
  return `${String(date.getUTCFullYear()).padStart(4, "0")}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function assertPeriod(period: PerformanceReportPeriod): void {
  if (!(PERFORMANCE_REPORT_PERIODS as readonly string[]).includes(period)) {
    throw new RangeError(`Período de informe inválido: «${String(period)}».`);
  }
}

function assertAnchorDate(anchorDate: string): void {
  if (!isValidIsoDate(anchorDate)) {
    throw new RangeError(`Fecha de informe inválida: «${anchorDate}». Usa YYYY-MM-DD.`);
  }
}

/** Suma o resta días a una fecha ISO sin construir fechas en hora local. */
export function addReportDays(date: string, delta: number): string {
  assertAnchorDate(date);
  const base = utcDateFromIso(date);
  return isoFromUtcDate(new Date(base.getTime() + Math.trunc(delta) * DAY_MS));
}

/** ¿La fecha ISO cae en sábado o domingo? (calendario UTC, sin zona local). */
export function isReportWeekend(date: string): boolean {
  assertAnchorDate(date);
  const weekday = utcDateFromIso(date).getUTCDay();
  return weekday === 0 || weekday === 6;
}

/**
 * El informe diario solo opera de lunes a viernes. Sábados y domingos se
 * ajustan al viernes inmediatamente anterior; el resto de fechas no cambia.
 */
export function snapDailyReportAnchor(date: string): string {
  assertAnchorDate(date);
  let candidate = date;
  while (isReportWeekend(candidate)) candidate = addReportDays(candidate, -1);
  return candidate;
}

/**
 * Devuelve la ventana exacta del informe. Semanal = lunes a domingo; mensual =
 * primer y último día del mes calendario. En diario devuelve la fecha tal cual
 * (usa `normalizeReportAnchor` para omitir fines de semana).
 */
export function reportPeriodRange(
  period: PerformanceReportPeriod,
  anchorDate: string,
): PerformanceReportRange {
  assertPeriod(period);
  assertAnchorDate(anchorDate);

  if (period === "daily") {
    return { period, anchorDate, startDate: anchorDate, endDate: anchorDate };
  }

  if (period === "weekly") {
    const date = utcDateFromIso(anchorDate);
    const daysSinceMonday = (date.getUTCDay() + 6) % 7;
    const startDate = addReportDays(anchorDate, -daysSinceMonday);
    return { period, anchorDate: startDate, startDate, endDate: addReportDays(startDate, 6) };
  }

  const year = Number(anchorDate.slice(0, 4));
  const month = Number(anchorDate.slice(5, 7));
  const startDate = `${String(year).padStart(4, "0")}-${pad2(month)}-01`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { period, anchorDate: startDate, startDate, endDate: `${startDate.slice(0, 8)}${pad2(lastDay)}` };
}

/** Inicio normalizado del período: fecha, lunes o día 1. */
export function normalizeReportAnchor(
  period: PerformanceReportPeriod,
  anchorDate: string,
): string {
  const anchor = reportPeriodRange(period, anchorDate).anchorDate;
  // Diario: sábado y domingo se muestran como el viernes anterior.
  return period === "daily" ? snapDailyReportAnchor(anchor) : anchor;
}

/**
 * Mueve el ancla al período anterior o siguiente (delta negativo o positivo).
 * En diario cada paso es un día hábil: viernes → lunes y lunes → viernes.
 */
export function shiftReportAnchor(
  period: PerformanceReportPeriod,
  anchorDate: string,
  delta: number,
): string {
  const steps = Math.trunc(delta);
  if (period === "daily") {
    let cursor = normalizeReportAnchor("daily", anchorDate);
    const direction = steps < 0 ? -1 : 1;
    let remaining = Math.abs(steps);
    while (remaining > 0) {
      cursor = addReportDays(cursor, direction);
      if (!isReportWeekend(cursor)) remaining -= 1;
    }
    return cursor;
  }

  const range = reportPeriodRange(period, anchorDate);
  if (period === "weekly") return addReportDays(range.startDate, steps * 7);

  const base = utcDateFromIso(range.startDate);
  return isoFromUtcDate(
    new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + steps, 1)),
  );
}

/**
 * Fecha o rango legible en español. Ejemplos:
 *  · «Miércoles, 23 de diciembre de 2026»
 *  · «21–27 de diciembre de 2026»
 *  · «28 de diciembre de 2026 – 3 de enero de 2027»
 *  · «Diciembre de 2026»
 */
export function reportPeriodLabel(
  period: PerformanceReportPeriod,
  anchorDate: string,
): string {
  const range = reportPeriodRange(period, normalizeReportAnchor(period, anchorDate));
  const { startDate, endDate } = range;

  if (period === "daily") {
    const date = utcDateFromIso(startDate);
    const weekday = WEEKDAY_NAMES_ES[(date.getUTCDay() + 6) % 7];
    const day = date.getUTCDate();
    const month = MONTH_NAMES_ES[date.getUTCMonth()].toLowerCase();
    return `${weekday}, ${day} de ${month} de ${date.getUTCFullYear()}`;
  }

  if (period === "monthly") {
    const month = MONTH_NAMES_ES[Number(startDate.slice(5, 7)) - 1];
    return `${month} de ${startDate.slice(0, 4)}`;
  }

  const start = utcDateFromIso(startDate);
  const end = utcDateFromIso(endDate);
  const startYear = start.getUTCFullYear();
  const endYear = end.getUTCFullYear();
  const startMonth = MONTH_NAMES_ES[start.getUTCMonth()].toLowerCase();
  const endMonth = MONTH_NAMES_ES[end.getUTCMonth()].toLowerCase();
  const startDay = start.getUTCDate();
  const endDay = end.getUTCDate();

  if (startYear === endYear && start.getUTCMonth() === end.getUTCMonth()) {
    return `${startDay}–${endDay} de ${startMonth} de ${startYear}`;
  }
  if (startYear === endYear) {
    return `${startDay} de ${startMonth} – ${endDay} de ${endMonth} de ${startYear}`;
  }
  return `${startDay} de ${startMonth} de ${startYear} – ${endDay} de ${endMonth} de ${endYear}`;
}

/** ¿Hay alguna operación válida dentro de la ventana indicada? */
export function hasTradesInReportPeriod(
  trades: readonly PerformanceReportTrade[],
  period: PerformanceReportPeriod,
  anchorDate: string,
): boolean {
  const range = reportPeriodRange(period, normalizeReportAnchor(period, anchorDate));
  return trades.some((trade) => {
    const date = String(trade.fecha_operativa ?? "");
    return (
      isValidIsoDate(date) &&
      Number.isFinite(Number(trade.resultado_r)) &&
      date >= range.startDate &&
      date <= range.endDate
    );
  });
}

/**
 * Ancla normalizada del período más reciente con datos, o null si no hay.
 * En diario nunca devuelve un fin de semana: si la última operación cayó en
 * sábado o domingo se usa el último día hábil con actividad y, si solo hubo
 * actividad en fin de semana, el viernes anterior.
 */
export function latestReportAnchor(
  trades: readonly PerformanceReportTrade[],
  period: PerformanceReportPeriod,
): string | null {
  assertPeriod(period);
  let latestDate: string | null = null;
  for (const trade of trades) {
    const date = String(trade.fecha_operativa ?? "");
    if (!isValidIsoDate(date) || !Number.isFinite(Number(trade.resultado_r))) continue;
    if (latestDate === null || date > latestDate) latestDate = date;
  }
  if (!latestDate) return null;
  if (period !== "daily") return normalizeReportAnchor(period, latestDate);

  let latestWeekday: string | null = null;
  for (const trade of trades) {
    const date = String(trade.fecha_operativa ?? "");
    if (!isValidIsoDate(date) || !Number.isFinite(Number(trade.resultado_r))) continue;
    if (isReportWeekend(date)) continue;
    if (latestWeekday === null || date > latestWeekday) latestWeekday = date;
  }
  // Si solo existiera actividad en fin de semana, se conserva el viernes
  // anterior como ancla válida (nunca un sábado o domingo).
  return latestWeekday ?? snapDailyReportAnchor(latestDate);
}

/**
 * Ancla del botón central «Actual / Último con datos»: el período actual si
 * tiene operaciones; si está vacío, el último período con datos; si la cuenta
 * aún no tiene historial, el actual.
 */
export function resolveCurrentOrLatestReportAnchor(
  period: PerformanceReportPeriod,
  trades: readonly PerformanceReportTrade[],
  now: Date | string | number = new Date(),
): string {
  const today = getBogotaDateTime(now).date;
  const current = normalizeReportAnchor(period, today);
  if (hasTradesInReportPeriod(trades, period, current)) return current;
  return latestReportAnchor(trades, period) ?? current;
}

/* ========================================================================== */
/*  Formato de números para la infografía                                     */
/* ========================================================================== */

function finiteValue(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function formatDecimal(value: number, decimals: number): string {
  return new Intl.NumberFormat(REPORT_LOCALE, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

function normalizedForDecimals(value: number, decimals: number): number {
  const safe = finiteValue(value);
  const threshold = 0.5 * 10 ** -decimals;
  return Math.abs(safe) < threshold ? 0 : safe;
}

/** +0,50 R · −1,25 R · 0,00 R */
export function formatReportR(value: number, decimals = 2): string {
  const safe = normalizedForDecimals(value, decimals);
  if (safe === 0) return `${formatDecimal(0, decimals)} R`;
  return `${safe > 0 ? "+" : MINUS}${formatDecimal(Math.abs(safe), decimals)} R`;
}

const currencySymbolCache = new Map<string, string>();

export function reportCurrencySymbol(currency: string): string {
  const code = String(currency || "USD").trim().toUpperCase() || "USD";
  const cached = currencySymbolCache.get(code);
  if (cached) return cached;

  try {
    const parts = new Intl.NumberFormat(REPORT_LOCALE, {
      style: "currency",
      currency: code,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).formatToParts(0);
    const symbol = parts.find((part) => part.type === "currency")?.value ?? `${code} `;
    currencySymbolCache.set(code, symbol);
    return symbol;
  } catch {
    const fallback = `${code} `;
    currencySymbolCache.set(code, fallback);
    return fallback;
  }
}

/** +$10,00 · −$100,00 · $0,00 (signo antes del símbolo, como en la interfaz). */
export function formatReportMoney(value: number, currency = "USD"): string {
  const safe = normalizedForDecimals(value, 2);
  const symbol = reportCurrencySymbol(currency);
  const amount = formatDecimal(Math.abs(safe), 2);
  if (safe === 0) return `${symbol}${amount}`;
  return `${safe > 0 ? "+" : MINUS}${symbol}${amount}`;
}

/** Magnitud sin signo, p. ej. «$25.000,00» para el capital de asignación. */
export function formatReportMoneyAmount(value: number, currency = "USD"): string {
  const safe = normalizedForDecimals(value, 2);
  return `${reportCurrencySymbol(currency)}${formatDecimal(Math.abs(safe), 2)}`;
}

/** 75% · 66,7% · 0% · «—» cuando todavía no hay muestra. */
export function formatReportPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const safe = Math.min(100, Math.max(0, value));
  const rounded = Math.round(safe * 10) / 10;
  return `${formatDecimal(rounded, Number.isInteger(rounded) ? 0 : 1)}%`;
}

/** Ratio sin unidad (Profit Factor): «1,85» · «—» cuando no hay muestra. */
export function formatReportRatio(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return formatDecimal(value, 2);
}

/** Porcentaje con signo (variaciones): «+8,50%» · «−1,20%» · «0,00%» · «—». */
export function formatReportSignedPercent(value: number | null, decimals = 2): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const safe = normalizedForDecimals(value, decimals);
  if (safe === 0) return `${formatDecimal(0, decimals)}%`;
  return `${safe > 0 ? "+" : MINUS}${formatDecimal(Math.abs(safe), decimals)}%`;
}

export type ReportReturnPctInput = {
  totalR: number;
  totalUsd: number;
  /** Capital base (interés simple) o balance al iniciar el período (compuesto). */
  referenceCapital: number;
  /** Fracción: 0.01 = 1 %. Solo se usa como aproximación si no hay referencia. */
  riskPerOperation: number;
};

/**
 * Rendimiento porcentual del período. Con una referencia de capital válida usa
 * el PnL en dinero; si no existe (p. ej. una cuenta sin capital en USD) cae a
 * la aproximación limpia resultadoR × riesgoPorOperacion%.
 */
export function calculateReportReturnPct(input: ReportReturnPctInput): number {
  const totalR = finiteValue(input.totalR);
  const totalUsd = finiteValue(input.totalUsd);
  const referenceCapital = finiteValue(input.referenceCapital);
  if (referenceCapital > 0) {
    return (totalUsd / referenceCapital) * 100;
  }
  return totalR * finiteValue(input.riskPerOperation) * 100;
}

/** «+2,25 R (+1,69%)» · «−1,00 R (−0,75%)» · «0,00 R (0,00%)». */
export function formatReportRWithReturnPct(totalR: number, returnPct: number): string {
  return `${formatReportR(totalR)} (${formatReportSignedPercent(returnPct)})`;
}

/** Nombre descriptivo y seguro para el PNG descargado. */
export function buildPerformanceReportFilename(
  period: PerformanceReportPeriod,
  anchorDate: string,
  options?: {
    scope?: PerformanceReportScope;
    systemName?: string | null;
    systemRr?: number | null;
  },
): string {
  const range = reportPeriodRange(period, anchorDate);
  const consolidated = options?.scope === "system";
  const rr = Number(options?.systemRr);
  const rrSlug = Number.isFinite(rr)
    ? String(Math.round(rr * 1000) / 1000).replace(".", "-")
    : "sistema";
  const scopePrefix = consolidated ? `racha-informe-consolidado-rr-${rrSlug}` : "racha-informe";
  if (consolidated) {
    if (period === "daily") return `${scopePrefix}-diario-${range.startDate}.png`;
    if (period === "weekly") {
      return `${scopePrefix}-semanal-${range.startDate}_a_${range.endDate}.png`;
    }
    return `${scopePrefix}-mensual-${range.startDate.slice(0, 7)}.png`;
  }
  if (period === "daily") return `racha-informe-diario-${range.startDate}.png`;
  if (period === "weekly") {
    return `racha-informe-semanal-${range.startDate}_a_${range.endDate}.png`;
  }
  return `racha-informe-mensual-${range.startDate.slice(0, 7)}.png`;
}

/** Nombre del PNG a partir del propio informe (incluye el alcance consolidado). */
export function buildPerformanceReportFilenameForReport(
  report: Pick<
    PerformanceReport,
    "period" | "anchorDate" | "scope" | "systemName" | "systemRr"
  >,
): string {
  return buildPerformanceReportFilename(report.period, report.anchorDate, {
    scope: report.scope,
    systemName: report.systemName,
    systemRr: report.systemRr,
  });
}

/* ========================================================================== */
/*  Agregación                                                                */
/* ========================================================================== */

function signOfResult(value: number): PerformanceReportSign {
  if (Math.abs(value) <= RESULT_EPSILON) return "flat";
  return value > 0 ? "positive" : "negative";
}

const REPORT_LABELS: Record<PerformanceReportPeriod, string> = {
  daily: "INFORME DIARIO",
  weekly: "INFORME SEMANAL",
  monthly: "INFORME MENSUAL",
};

const REPORT_TITLES: Record<PerformanceReportPeriod, string> = {
  daily: "Tu jornada, en una mirada.",
  weekly: "Tu semana, en una mirada.",
  monthly: "Tu mes, en una mirada.",
};

const STATUS_LABELS: Record<
  PerformanceReportPeriod,
  Record<PerformanceReportStatus, string>
> = {
  daily: { current: "Jornada en curso", closed: "Jornada cerrada", future: "Jornada futura" },
  weekly: { current: "Semana en curso", closed: "Semana cerrada", future: "Semana futura" },
  monthly: { current: "Mes en curso", closed: "Mes cerrado", future: "Mes futuro" },
};

type PreparedTrade = {
  id: string;
  date: string;
  resultR: number;
  assetOrder: number;
  createdAt: string;
  originalIndex: number;
  symbol: string;
  session: string;
};

type PeriodTrade = PreparedTrade & { resultUsd: number };

function tradeSignLabel(sign: PerformanceReportSign): string {
  if (sign === "positive") return "Operación Ganadora";
  if (sign === "negative") return "Operación Perdedora";
  return "Break Even";
}

function groupedRowLabel(trades: number, winRatePct: number | null): string {
  const noun = trades === 1 ? "trade" : "trades";
  return `${trades} ${noun} · Win rate ${formatReportPercent(winRatePct)}`;
}

function buildMonthlyAnalytics(
  range: PerformanceReportRange,
  periodTrades: readonly PeriodTrade[],
  equityAtPeriodStart: number,
  summary: PerformanceReportSummary,
  periodSettings: {
    compounding: boolean;
    capitalBase: number;
    riskPerOperation: number;
  },
): PerformanceReportMonthly {
  const year = Number(range.startDate.slice(0, 4));
  const monthNumber = Number(range.startDate.slice(5, 7));
  const monthName = MONTH_NAMES_ES[monthNumber - 1] ?? "";
  const monthShort = monthName.slice(0, 3).toLowerCase();
  const daysInMonth = Number(range.endDate.slice(8, 10));
  const monthPrefix = range.startDate.slice(0, 8);

  type DayAccumulator = {
    trades: number;
    wins: number;
    losses: number;
    breakEven: number;
    resultR: number;
    resultUsd: number;
  };
  const byDate = new Map<string, DayAccumulator>();
  for (const trade of periodTrades) {
    let day = byDate.get(trade.date);
    if (!day) {
      day = {
        trades: 0,
        wins: 0,
        losses: 0,
        breakEven: 0,
        resultR: 0,
        resultUsd: 0,
      };
      byDate.set(trade.date, day);
    }
    day.trades += 1;
    day.resultR += trade.resultR;
    day.resultUsd += trade.resultUsd;
    if (trade.resultR > 0) day.wins += 1;
    else if (trade.resultR < 0) day.losses += 1;
    else day.breakEven += 1;
  }

  // Curva diaria continua: los días sin operaciones repiten el equity previo.
  const equity: PerformanceReportEquityPoint[] = [];
  let runningEquity = equityAtPeriodStart;
  let cumulativeR = 0;
  let cumulativeUsd = 0;
  for (let dayNumber = 1; dayNumber <= daysInMonth; dayNumber += 1) {
    const date = `${monthPrefix}${pad2(dayNumber)}`;
    const day = byDate.get(date);
    if (day) {
      cumulativeR += day.resultR;
      cumulativeUsd += day.resultUsd;
      runningEquity += day.resultUsd;
    }
    equity.push({
      date,
      day: dayNumber,
      equityUsd: runningEquity,
      cumulativeR,
      cumulativeUsd,
      dailyR: day?.resultR ?? 0,
      dailyUsd: day?.resultUsd ?? 0,
      trades: day?.trades ?? 0,
    });
  }

  let winningDays = 0;
  let losingDays = 0;
  let flatDays = 0;
  let bestDay: PerformanceReportMonthDay | null = null;
  let worstDay: PerformanceReportMonthDay | null = null;
  for (const [date, day] of byDate) {
    const sign = signOfResult(day.resultR);
    if (sign === "positive") winningDays += 1;
    else if (sign === "negative") losingDays += 1;
    else flatDays += 1;

    const candidate: PerformanceReportMonthDay = {
      date,
      day: Number(date.slice(8, 10)),
      trades: day.trades,
      wins: day.wins,
      losses: day.losses,
      breakEven: day.breakEven,
      winRatePct: day.trades > 0 ? (day.wins / day.trades) * 100 : null,
      resultR: day.resultR,
      resultUsd: day.resultUsd,
    };
    if (bestDay === null || candidate.resultR > bestDay.resultR) bestDay = candidate;
    if (worstDay === null || candidate.resultR < worstDay.resultR) worstDay = candidate;
  }

  // Desglose semanal fijo en 5 bloques de 7 días (el último se corta al mes).
  const weeks: PerformanceReportMonthWeek[] = [];
  for (let index = 0; index < 5; index += 1) {
    const startDay = index * 7 + 1;
    const endDay = Math.min(daysInMonth, startDay + 6);
    const exists = startDay <= daysInMonth;
    const bucket: PerformanceReportMonthWeek = {
      week: index + 1,
      label: `Semana ${index + 1}`,
      rangeLabel: exists
        ? startDay === endDay
          ? `${startDay} ${monthShort}`
          : `${startDay}–${endDay} ${monthShort}`
        : "—",
      startDate: exists ? `${monthPrefix}${pad2(startDay)}` : null,
      endDate: exists ? `${monthPrefix}${pad2(endDay)}` : null,
      trades: 0,
      wins: 0,
      losses: 0,
      breakEven: 0,
      winRatePct: null,
      resultR: 0,
      resultUsd: 0,
      returnPct: 0,
    };
    if (exists) {
      for (const trade of periodTrades) {
        const dayNumber = Number(trade.date.slice(8, 10));
        if (dayNumber < startDay || dayNumber > endDay) continue;
        bucket.trades += 1;
        bucket.resultR += trade.resultR;
        bucket.resultUsd += trade.resultUsd;
        if (trade.resultR > 0) bucket.wins += 1;
        else if (trade.resultR < 0) bucket.losses += 1;
        else bucket.breakEven += 1;
      }
      if (bucket.trades > 0) bucket.winRatePct = (bucket.wins / bucket.trades) * 100;
    }
    const weekReferenceCapital = periodSettings.compounding
      ? index === 0
        ? equityAtPeriodStart
        : (equity[Math.min(equity.length - 1, Math.max(0, startDay - 2))]?.equityUsd ??
          equityAtPeriodStart)
      : periodSettings.capitalBase;
    bucket.returnPct = calculateReportReturnPct({
      totalR: bucket.resultR,
      totalUsd: bucket.resultUsd,
      referenceCapital: weekReferenceCapital,
      riskPerOperation: periodSettings.riskPerOperation,
    });
    weeks.push(bucket);
  }

  // Mejor racha de operaciones ganadoras consecutivas (0R corta la racha).
  let bestWinStreak: PerformanceReportWinningStreak | null = null;
  let streakLength = 0;
  let streakR = 0;
  let streakStart: string | null = null;
  for (const trade of periodTrades) {
    if (trade.resultR > 0) {
      if (streakLength === 0) streakStart = trade.date;
      streakLength += 1;
      streakR += trade.resultR;
      if (bestWinStreak === null || streakLength > bestWinStreak.length) {
        bestWinStreak = {
          length: streakLength,
          startDate: streakStart ?? trade.date,
          endDate: trade.date,
          resultR: streakR,
        };
      }
    } else {
      streakLength = 0;
      streakR = 0;
      streakStart = null;
    }
  }

  // Máximo drawdown del mes operación a operación, desde el pico previo.
  let peakEquity = equityAtPeriodStart;
  let simulatedEquity = equityAtPeriodStart;
  let maxDrawdownUsd = 0;
  let maxDrawdownPct = 0;
  let peakR = 0;
  let cumulativeRForDrawdown = 0;
  let maxDrawdownR = 0;
  for (const trade of periodTrades) {
    simulatedEquity += trade.resultUsd;
    if (simulatedEquity > peakEquity) peakEquity = simulatedEquity;
    const drawdownUsd = Math.max(0, peakEquity - simulatedEquity);
    const drawdownPct = peakEquity > 0 ? (drawdownUsd / peakEquity) * 100 : 0;
    if (drawdownUsd > maxDrawdownUsd) maxDrawdownUsd = drawdownUsd;
    if (drawdownPct > maxDrawdownPct) maxDrawdownPct = drawdownPct;
    cumulativeRForDrawdown += trade.resultR;
    if (cumulativeRForDrawdown > peakR) peakR = cumulativeRForDrawdown;
    const drawdownR = Math.max(0, peakR - cumulativeRForDrawdown);
    if (drawdownR > maxDrawdownR) maxDrawdownR = drawdownR;
  }

  const finalEquityUsd = equityAtPeriodStart + summary.totalUsd;
  const profitFactor = summary.grossLossR > 0 ? summary.grossProfitR / summary.grossLossR : null;

  return {
    monthName,
    year,
    initialEquityUsd: equityAtPeriodStart,
    finalEquityUsd,
    netReturnPct:
      summary.totalTrades > 0 && equityAtPeriodStart > 0
        ? ((finalEquityUsd - equityAtPeriodStart) / equityAtPeriodStart) * 100
        : null,
    equity,
    weeks,
    bestDay,
    worstDay,
    bestWinStreak,
    profitFactor,
    maxDrawdownPct: summary.totalTrades > 0 ? maxDrawdownPct : null,
    maxDrawdownUsd: summary.totalTrades > 0 ? maxDrawdownUsd : 0,
    maxDrawdownR: summary.totalTrades > 0 ? maxDrawdownR : 0,
    winningDays,
    losingDays,
    flatDays,
    tradingDays: byDate.size,
  };
}

/**
 * Construye el informe de rendimiento del período. Lanza RangeError si el
 * período o la fecha no son válidos. Un período sin actividad devuelve un
 * informe válido con ceros, winRate null y desglose vacío.
 */
export function buildPerformanceReport(input: PerformanceReportInput): PerformanceReport {
  const range = reportPeriodRange(input.period, normalizeReportAnchor(input.period, input.anchorDate));
  const generatedAtBogota = getBogotaDateTime(input.now);
  const todayBogota = generatedAtBogota.date;

  const capitalBase = Math.max(0, finiteValue(Number(input.portfolio.capital_base)));
  const inputRiskPerOperation = Math.min(
    1,
    Math.max(0, finiteValue(Number(input.portfolio.riesgo_por_operacion))),
  );
  const propSettings = resolvePropFirmAccountSettings(input.portfolio);
  const propRiskFraction = propFirmEffectiveRiskFraction(input.portfolio);
  const riskPerOperation =
    propRiskFraction !== null && propRiskFraction > 0
      ? Math.min(1, Math.max(0, propRiskFraction))
      : inputRiskPerOperation;
  const compounding = Boolean(input.portfolio.interes_compuesto);
  const effectiveStart = resolveEffectivePortfolioStartDate(input.portfolio);
  const currency =
    String(input.portfolio.moneda || "USD").trim().toUpperCase() || "USD";
  const accountName = String(input.portfolio.nombre || "").trim() || "Cuenta";

  // 1) Normalizar y ordenar con la secuencia canónica del diario.
  const prepared: PreparedTrade[] = [];
  input.trades.forEach((rawTrade, originalIndex) => {
    const date = String(rawTrade.fecha_operativa ?? "");
    const resultR = Number(rawTrade.resultado_r);
    if (!isValidIsoDate(date) || !Number.isFinite(resultR)) return;
    // Prop Firm (y cualquier cuenta con corte): la etapa/ciclo vigente solo
    // lee operaciones desde COALESCE(prop_fecha_inicio_etapa, fecha_inicio).
    if (effectiveStart !== null && date < effectiveStart) return;

    const rawOrder = Number(rawTrade.asset?.orden_intradia);
    const symbol = String(rawTrade.asset?.simbolo ?? "").trim() || "Activo";
    const session = String(rawTrade.sesion ?? "").trim() || "Única";
    prepared.push({
      id: String(rawTrade.id ?? `trade-${originalIndex}`),
      date,
      resultR,
      assetOrder: Number.isFinite(rawOrder) ? rawOrder : 0,
      createdAt: String(rawTrade.created_at ?? ""),
      originalIndex,
      symbol,
      session,
    });
  });

  prepared.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.assetOrder - b.assetOrder ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id) ||
      a.originalIndex - b.originalIndex,
  );

  // 2) Reproducir el equity de la cuenta completa y retener solo el período.
  let equity = capitalBase;
  const periodTrades: PeriodTrade[] = [];
  let cyclePeakEquity = capitalBase;
  let cyclePnlThroughPeriod = 0;
  let cycleBreached = false;
  let dayStartEquity = capitalBase;
  let previousTradeDate: string | null = null;
  // Equity al cierre de la última operación anterior al período consultado.
  // Es el punto de partida de la curva acumulada del mes.
  let equityAtPeriodStart = capitalBase;
  for (const trade of prepared) {
    if (trade.date !== previousTradeDate) {
      dayStartEquity = equity;
      previousTradeDate = trade.date;
    }
    const riskBase = compounding ? Math.max(0, equity) : capitalBase;
    const resultUsd = trade.resultR * riskBase * riskPerOperation;
    equity += resultUsd;
    if (trade.date < range.startDate) equityAtPeriodStart = equity;
    if (equity > cyclePeakEquity) cyclePeakEquity = equity;

    const upToPeriodEnd = trade.date <= range.endDate;
    if (upToPeriodEnd) {
      // El informe debe llevar el acumulado del CICLO, no solo el período.
      cyclePnlThroughPeriod = equity - capitalBase;

      // Quiebre latched: si algún trade del ciclo, hasta el cierre del
      // período, tocó el Daily DD o el Max DD, queda marcado aunque luego
      // el equity se recupere. Se replica el mismo recorrido que el simulador
      // (riesgo por etapa, interés compuesto y DD total estático/trailing).
      if (propSettings.activa) {
        const dailyDrawdownPct =
          dayStartEquity > 0 ? ((dayStartEquity - equity) / dayStartEquity) * 100 : 100;
        const totalReference =
          propSettings.ddTipo === "trailing" ? cyclePeakEquity : capitalBase;
        const totalDrawdownPct =
          totalReference > 0 ? ((totalReference - equity) / totalReference) * 100 : 100;
        if (
          dailyDrawdownPct >= propSettings.ddDiarioPct - RESULT_EPSILON ||
          totalDrawdownPct >= propSettings.ddTotalPct - RESULT_EPSILON
        ) {
          cycleBreached = true;
        }
      }
    }
    if (trade.date >= range.startDate && trade.date <= range.endDate) {
      periodTrades.push({ ...trade, resultUsd });
    }
  }

  // 3) Totales, ganancias/pérdidas brutas y proporciones.
  let wins = 0;
  let losses = 0;
  let breakEven = 0;
  let totalR = 0;
  let totalUsd = 0;
  let grossProfitR = 0;
  let grossLossR = 0;
  let grossProfitUsd = 0;
  let grossLossUsd = 0;

  for (const trade of periodTrades) {
    totalR += trade.resultR;
    totalUsd += trade.resultUsd;
    if (trade.resultR > 0) {
      wins += 1;
      grossProfitR += trade.resultR;
      grossProfitUsd += trade.resultUsd;
    } else if (trade.resultR < 0) {
      losses += 1;
      grossLossR += Math.abs(trade.resultR);
      grossLossUsd += Math.abs(trade.resultUsd);
    } else {
      breakEven += 1;
    }
  }

  const totalTrades = periodTrades.length;
  const winRatePct = totalTrades > 0 ? (wins / totalTrades) * 100 : null;
  const returnPct = calculateReportReturnPct({
    totalR,
    totalUsd,
    referenceCapital: compounding ? equityAtPeriodStart : capitalBase,
    riskPerOperation,
  });
  const summary: PerformanceReportSummary = {
    totalTrades,
    wins,
    losses,
    breakEven,
    totalR,
    totalUsd,
    grossProfitR,
    grossLossR,
    grossProfitUsd,
    grossLossUsd,
    winRatePct,
    winRateLabel: formatReportPercent(winRatePct),
    proportionLabel: `${wins} / ${totalTrades} trades`,
    returnPct,
  };

  // 4) Desglose: cada operación en diario; activo + sesión en semanal/mensual.
  let breakdown: PerformanceReportRow[];
  if (range.period === "daily") {
    breakdown = periodTrades.map((trade, index) => {
      const sign = signOfResult(trade.resultR);
      return {
        key: `trade:${trade.id}:${trade.originalIndex}:${index}`,
        label: `${trade.symbol} · ${trade.session}`,
        symbol: trade.symbol,
        session: trade.session,
        detailLabel: tradeSignLabel(sign),
        trades: 1,
        wins: trade.resultR > 0 ? 1 : 0,
        losses: trade.resultR < 0 ? 1 : 0,
        breakEven: trade.resultR === 0 ? 1 : 0,
        winRatePct: trade.resultR > 0 ? 100 : trade.resultR < 0 ? 0 : null,
        resultR: trade.resultR,
        resultUsd: trade.resultUsd,
        sign,
      };
    });
  } else {
    type Group = {
      symbol: string;
      session: string;
      trades: number;
      wins: number;
      losses: number;
      breakEven: number;
      resultR: number;
      resultUsd: number;
    };
    const groups = new Map<string, Group>();
    for (const trade of periodTrades) {
      const key = `${trade.symbol}\u0000${trade.session}`;
      let group = groups.get(key);
      if (!group) {
        group = {
          symbol: trade.symbol,
          session: trade.session,
          trades: 0,
          wins: 0,
          losses: 0,
          breakEven: 0,
          resultR: 0,
          resultUsd: 0,
        };
        groups.set(key, group);
      }
      group.trades += 1;
      group.resultR += trade.resultR;
      group.resultUsd += trade.resultUsd;
      if (trade.resultR > 0) group.wins += 1;
      else if (trade.resultR < 0) group.losses += 1;
      else group.breakEven += 1;
    }

    breakdown = [...groups.values()]
      .map((group) => {
        const groupWinRate = group.trades > 0 ? (group.wins / group.trades) * 100 : null;
        return {
          key: `${group.symbol}::${group.session}`,
          label: `${group.symbol} · ${group.session}`,
          symbol: group.symbol,
          session: group.session,
          detailLabel: groupedRowLabel(group.trades, groupWinRate),
          trades: group.trades,
          wins: group.wins,
          losses: group.losses,
          breakEven: group.breakEven,
          winRatePct: groupWinRate,
          resultR: group.resultR,
          resultUsd: group.resultUsd,
          sign: signOfResult(group.resultR),
        };
      })
      .sort(
        (a, b) =>
          b.resultR - a.resultR ||
          b.trades - a.trades ||
          a.label.localeCompare(b.label, REPORT_LOCALE),
      );
  }

  const status: PerformanceReportStatus =
    range.endDate < todayBogota
      ? "closed"
      : range.startDate > todayBogota
        ? "future"
        : "current";
  const operatedAssets = [...new Set(periodTrades.map((trade) => trade.symbol))].sort((a, b) =>
    a.localeCompare(b, REPORT_LOCALE),
  );
  const monthly =
    range.period === "monthly"
      ? buildMonthlyAnalytics(range, periodTrades, equityAtPeriodStart, summary, {
          compounding,
          capitalBase,
          riskPerOperation,
        })
      : null;

  return {
    period: range.period,
    anchorDate: range.anchorDate,
    startDate: range.startDate,
    endDate: range.endDate,
    reportLabel: REPORT_LABELS[range.period],
    title: REPORT_TITLES[range.period],
    periodLabel: reportPeriodLabel(range.period, range.anchorDate),
    accountName,
    currency,
    capitalBase,
    riskPerOperation,
    compounding,
    hasActivity: totalTrades > 0,
    operatedAssets,
    summary,
    returnPct,
    breakdown,
    breakdownLabel:
      range.period === "daily" ? "Por operación" : "Por activo y sesión",
    sign: signOfResult(totalR),
    status,
    statusLabel: STATUS_LABELS[range.period][status],
    todayBogota,
    generatedAtBogota,
    axiSelect: buildAxiSelectProjectionForPortfolio(input.portfolio, {
      capitalBase,
      basePnlUsd: totalUsd,
    }),
    propFirm: buildPropFirmReportSummary(input.portfolio, totalUsd, {
      cyclePnlUsd: cyclePnlThroughPeriod,
      breached: cycleBreached,
    }),
    monthly,
    scope: "account",
    systemName: null,
    systemRr: null,
  };
}

/**
 * Construye el Informe Consolidado por Sistema (Bitácora Maestra).
 *
 * Decisiones:
 *  · Toma únicamente operaciones reales (`es_demo = false`) del sistema
 *    indicado, sin aplicar reglas de cuenta ni fechas de inicio individuales.
 *  · La métrica es exclusivamente R: no se calculan montos en dinero, retorno
 *    porcentual de cuenta, Axi Select ni Prop Firm.
 *  · El desglose agrupa siempre por activo + sesión. Los activos/sesiones
 *    configurados del sistema se incluyen aunque no tengan trades en el
 *    período, para que el ranking y la rejilla muestren el sistema completo.
 */
export function buildSystemPerformanceReport(
  input: SystemPerformanceReportInput,
): PerformanceReport {
  const range = reportPeriodRange(input.period, normalizeReportAnchor(input.period, input.anchorDate));
  const generatedAtBogota = getBogotaDateTime(input.now);
  const todayBogota = generatedAtBogota.date;
  const systemId = String(input.system.id ?? "");
  const systemRrValue = Number(input.system.rr_objetivo);
  const systemRr = Number.isFinite(systemRrValue) ? systemRrValue : null;
  const systemName =
    String(input.system.nombre ?? "").trim() ||
    (systemRr !== null ? `Sistema 1:${systemRr}` : "Sistema");

  // 1) Normalizar, filtrar operaciones reales del sistema y ordenar.
  const prepared: PreparedTrade[] = [];
  input.trades.forEach((rawTrade, originalIndex) => {
    const date = String(rawTrade.fecha_operativa ?? "");
    const resultR = Number(rawTrade.resultado_r);
    if (!isValidIsoDate(date) || !Number.isFinite(resultR)) return;
    // El consolidado nunca mezcla datos demo.
    if (rawTrade.es_demo === true) return;
    // Si el trade trae sistema, debe ser el sistema seleccionado.
    if (
      rawTrade.system_id !== undefined &&
      rawTrade.system_id !== null &&
      systemId &&
      String(rawTrade.system_id) !== systemId
    ) {
      return;
    }

    const rawOrder = Number(rawTrade.asset?.orden_intradia);
    const symbol = String(rawTrade.asset?.simbolo ?? "").trim() || "Activo";
    const session = String(rawTrade.sesion ?? "").trim() || "Única";
    prepared.push({
      id: String(rawTrade.id ?? `trade-${originalIndex}`),
      date,
      resultR,
      assetOrder: Number.isFinite(rawOrder) ? rawOrder : 0,
      createdAt: String(rawTrade.created_at ?? ""),
      originalIndex,
      symbol,
      session,
    });
  });

  prepared.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.assetOrder - b.assetOrder ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id) ||
      a.originalIndex - b.originalIndex,
  );

  // 2) Ventana del período. Sin equity en dinero ni corte por fecha_inicio.
  const periodTrades: PeriodTrade[] = [];
  for (const trade of prepared) {
    if (trade.date < range.startDate || trade.date > range.endDate) continue;
    periodTrades.push({ ...trade, resultUsd: 0 });
  }

  // 3) Totales en R.
  let wins = 0;
  let losses = 0;
  let breakEven = 0;
  let totalR = 0;
  let grossProfitR = 0;
  let grossLossR = 0;
  for (const trade of periodTrades) {
    totalR += trade.resultR;
    if (trade.resultR > 0) {
      wins += 1;
      grossProfitR += trade.resultR;
    } else if (trade.resultR < 0) {
      losses += 1;
      grossLossR += Math.abs(trade.resultR);
    } else {
      breakEven += 1;
    }
  }

  const totalTrades = periodTrades.length;
  const winRatePct = totalTrades > 0 ? (wins / totalTrades) * 100 : null;
  const summary: PerformanceReportSummary = {
    totalTrades,
    wins,
    losses,
    breakEven,
    totalR,
    totalUsd: 0,
    grossProfitR,
    grossLossR,
    grossProfitUsd: 0,
    grossLossUsd: 0,
    winRatePct,
    winRateLabel: formatReportPercent(winRatePct),
    proportionLabel: `${wins} / ${totalTrades} trades`,
    returnPct: 0,
  };

  // 4) Ranking completo por activo + sesión, en R.
  type Group = {
    symbol: string;
    session: string;
    trades: number;
    wins: number;
    losses: number;
    breakEven: number;
    resultR: number;
  };
  const groups = new Map<string, Group>();
  const ensureGroup = (rawSymbol: string, rawSession: string | null | undefined): Group => {
    const symbol = String(rawSymbol ?? "").trim() || "Activo";
    const session = String(rawSession ?? "").trim() || "Única";
    const key = `${symbol}\u0000${session}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        symbol,
        session,
        trades: 0,
        wins: 0,
        losses: 0,
        breakEven: 0,
        resultR: 0,
      };
      groups.set(key, group);
    }
    return group;
  };

  // Primero la configuración completa del sistema (aunque no haya operado).
  for (const configured of input.assets ?? []) {
    ensureGroup(configured.symbol, configured.session);
  }
  for (const trade of periodTrades) {
    const group = ensureGroup(trade.symbol, trade.session);
    group.trades += 1;
    group.resultR += trade.resultR;
    if (trade.resultR > 0) group.wins += 1;
    else if (trade.resultR < 0) group.losses += 1;
    else group.breakEven += 1;
  }

  const breakdown: PerformanceReportRow[] = [...groups.values()]
    .map((group) => {
      const groupWinRate = group.trades > 0 ? (group.wins / group.trades) * 100 : null;
      return {
        key: `${group.symbol}::${group.session}`,
        label: `${group.symbol} · ${group.session}`,
        symbol: group.symbol,
        session: group.session,
        detailLabel: groupedRowLabel(group.trades, groupWinRate),
        trades: group.trades,
        wins: group.wins,
        losses: group.losses,
        breakEven: group.breakEven,
        winRatePct: groupWinRate,
        resultR: group.resultR,
        resultUsd: 0,
        sign: signOfResult(group.resultR),
      };
    })
    .sort(
      (a, b) =>
        b.resultR - a.resultR ||
        b.trades - a.trades ||
        a.label.localeCompare(b.label, REPORT_LOCALE),
    );

  const status: PerformanceReportStatus =
    range.endDate < todayBogota
      ? "closed"
      : range.startDate > todayBogota
        ? "future"
        : "current";
  const operatedAssets = [...new Set(periodTrades.map((trade) => trade.symbol))].sort((a, b) =>
    a.localeCompare(b, REPORT_LOCALE),
  );
  const monthlyBase =
    range.period === "monthly"
      ? buildMonthlyAnalytics(range, periodTrades, 0, summary, {
          compounding: false,
          capitalBase: 0,
          riskPerOperation: 0,
        })
      : null;
  const monthly: PerformanceReportMonthly | null = monthlyBase
    ? {
        ...monthlyBase,
        // El consolidado no mide retorno porcentual de cuenta.
        netReturnPct: null,
        maxDrawdownPct: null,
      }
    : null;

  return {
    period: range.period,
    anchorDate: range.anchorDate,
    startDate: range.startDate,
    endDate: range.endDate,
    reportLabel: REPORT_LABELS[range.period],
    title: REPORT_TITLES[range.period],
    periodLabel: reportPeriodLabel(range.period, range.anchorDate),
    accountName: systemName,
    currency: "R",
    capitalBase: 0,
    riskPerOperation: 0,
    compounding: false,
    hasActivity: totalTrades > 0,
    operatedAssets,
    summary,
    returnPct: 0,
    breakdown,
    breakdownLabel: "Por activo y sesión",
    sign: signOfResult(totalR),
    status,
    statusLabel: STATUS_LABELS[range.period][status],
    todayBogota,
    generatedAtBogota,
    axiSelect: null,
    propFirm: null,
    monthly,
    scope: "system",
    systemName,
    systemRr,
  };
}
