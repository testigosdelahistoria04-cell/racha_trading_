/**
 * Motor puro de simulación de Cuentas de Fondeo CFD.
 *
 * Rejuega la Bitácora Maestra REAL (los trades demo se excluyen siempre) en
 * orden cronológico canónico: `fecha_operativa`, `orden_intradia`,
 * `created_at`, `id`. No conoce React, Supabase ni el reloj: mismas entradas,
 * mismo resultado.
 *
 * Reglas implementadas (todas configurables):
 *   · Riesgo por trade diferenciado: en Fase 1 y Fase 2 se aplica el riesgo de
 *     evaluación; desde el primer trade de la etapa Fondeada se aplica el
 *     riesgo de fondeada. Cada uno es % del capital inicial (sin compuesto) o
 *     del equity previo a cada operación (con compuesto). El resultado en $ es
 *     `resultado_r × riesgo_en_dólares`.
 *   · Pérdida máxima diaria: sobre el equity al inicio del día operativo
 *     (después de un posible retiro liquidado el día anterior). Se comprueba
 *     tras cada operación, no solo al cierre: si se toca, la cuenta se quema.
 *   · Pérdida máxima total: estática sobre el capital inicial de la etapa o
 *     trailing sobre el máximo equity alcanzado (al cierre de cada operación)
 *     dentro de la etapa.
 *   · Cada fase empieza en el capital inicial. Al pasar a fondeada el balance
 *     también se reinicia al capital inicial. Tras cada retiro, también.
 *   · Fase superada = al cierre de un día operativo el equity alcanza el
 *     objetivo Y se cumplen los días mínimos de trading de la fase.
 *   · Payouts: quincenal (cada 14 días), mensual (cada 30) o a demanda (al
 *     alcanzar X % de ganancia sobre el capital). Los cortes programados se
 *     liquidan al cierre del primer día operativo en que ya vencieron. Solo
 *     se cobra si el balance supera el capital inicial; un ciclo en pérdidas
 *     no paga y la pérdida se arrastra hasta recuperar el capital inicial.
 *     El profit split se aplica a la ganancia bruta positiva del ciclo y el
 *     fee de matrícula se suma, una sola vez, al primer retiro.
 *   · Serie diaria: cada día operativo procesado deja un punto en `timeline`
 *     con el balance de cierre, la etapa, los peores DD diario/total del día,
 *     el piso de DD total vigente y los eventos clave (aprobación, retiro o
 *     quema). Los atajos de fecha (meses, trimestres, mes aleatorio) viven
 *     como helpers puros en este mismo módulo.
 */

export type PropFirmPayoutFrequency = "quincenal" | "mensual" | "a-demanda";
export type PropFirmTotalDdType = "estatico" | "trailing";
export type PropFirmPresetId =
  | "estandar-2fases"
  | "clasico-10-5"
  | "una-fase-trailing"
  | "personalizada";

/** Número de fases de evaluación: 0 = directo a fondeada. */
export type PropFirmPhaseCount = 0 | 1 | 2;

export type PropFirmConfig = {
  presetId: PropFirmPresetId;
  /** Capital de la cuenta en USD. */
  capital: number;
  /** Sistema R:R elegido (systems.id de la Bitácora). */
  systemId: string;
  /** Sesiones configuradas (system_assets.id) que entran en la cuenta. */
  systemAssetIds: number[];
  /** Riesgo por trade en Fase 1 y Fase 2. Porcentaje en puntos: 1.5 = 1,5 %. */
  evaluationRiskPct: number;
  /** Riesgo por trade desde el primer trade de la etapa Fondeada. 0.75 = 0,75 %. */
  fundedRiskPct: number;
  compounding: boolean;
  phases: PropFirmPhaseCount;
  phase1TargetPct: number;
  phase2TargetPct: number;
  phase1MinDays: number;
  phase2MinDays: number;
  maxDailyLossPct: number;
  maxTotalLossPct: number;
  totalDdType: PropFirmTotalDdType;
  /** Porcentaje en puntos: 80 = 80 % para el trader. */
  profitSplitPct: number;
  payoutFrequency: PropFirmPayoutFrequency;
  /** Ganancia objetivo para el retiro «a demanda», en puntos porcentuales. */
  onDemandTargetPct: number;
  /** Costo del challenge que se devuelve en el primer retiro. */
  feeRefund: number;
  /** Corte operativo inclusivo (YYYY-MM-DD); null = todo el historial. */
  startDate: string | null;
};

export type PropFirmRuleFields = Pick<
  PropFirmConfig,
  | "phases"
  | "phase1TargetPct"
  | "phase2TargetPct"
  | "phase1MinDays"
  | "phase2MinDays"
  | "maxDailyLossPct"
  | "maxTotalLossPct"
  | "totalDdType"
  | "profitSplitPct"
  | "payoutFrequency"
  | "onDemandTargetPct"
>;

export type PropFirmPreset = {
  id: Exclude<PropFirmPresetId, "personalizada">;
  name: string;
  targetLabel: string;
  tagline: string;
  rules: PropFirmRuleFields;
};

/** Días naturales entre cortes de pago para las frecuencias programadas. */
export const PAYOUT_INTERVAL_DAYS = { quincenal: 14, mensual: 30 } as const;

/** Riesgos de evaluación que prueba el «Buscador de riesgo óptimo». */
export const PROP_FIRM_EVALUATION_RISK_OPTIONS = [0.5, 1, 1.5, 2, 2.5] as const;
/** Alias de los presets de evaluación (nombre anterior al doble riesgo). */
export const PROP_FIRM_RISK_OPTIONS = PROP_FIRM_EVALUATION_RISK_OPTIONS;
/** Riesgos de la cuenta fondeada que prueba el «Buscador de riesgo óptimo». */
export const PROP_FIRM_FUNDED_RISK_OPTIONS = [0.25, 0.5, 0.75, 1, 1.5] as const;

/** Presets orientativos: las condiciones reales varían por empresa y promoción. */
export const PROP_FIRM_PRESETS: readonly PropFirmPreset[] = [
  {
    id: "estandar-2fases",
    name: "Estándar 2 Fases",
    targetLabel: "8% / 5%",
    tagline: "2 fases · DD total 8% estático · split 80% · quincenal",
    rules: {
      phases: 2,
      phase1TargetPct: 8,
      phase2TargetPct: 5,
      phase1MinDays: 4,
      phase2MinDays: 4,
      maxDailyLossPct: 4,
      maxTotalLossPct: 8,
      totalDdType: "estatico",
      profitSplitPct: 80,
      payoutFrequency: "quincenal",
      onDemandTargetPct: 5,
    },
  },
  {
    id: "clasico-10-5",
    name: "Clásico",
    targetLabel: "10% / 5%",
    tagline: "2 fases · DD diario 5% y total 10% estático · payout mensual",
    rules: {
      phases: 2,
      phase1TargetPct: 10,
      phase2TargetPct: 5,
      phase1MinDays: 4,
      phase2MinDays: 4,
      maxDailyLossPct: 5,
      maxTotalLossPct: 10,
      totalDdType: "estatico",
      profitSplitPct: 80,
      payoutFrequency: "mensual",
      onDemandTargetPct: 5,
    },
  },
  {
    id: "una-fase-trailing",
    name: "1 Fase",
    targetLabel: "10% trailing",
    tagline: "1 fase · objetivo 10% · DD total 10% trailing · split 80%",
    rules: {
      phases: 1,
      phase1TargetPct: 10,
      phase2TargetPct: 5,
      phase1MinDays: 4,
      phase2MinDays: 4,
      maxDailyLossPct: 4,
      maxTotalLossPct: 10,
      totalDdType: "trailing",
      profitSplitPct: 80,
      payoutFrequency: "quincenal",
      onDemandTargetPct: 5,
    },
  },
];

/** Configuración base editable; el sistema y los activos los aporta la vista. */
export const DEFAULT_PROP_FIRM_CONFIG: PropFirmConfig = {
  presetId: "estandar-2fases",
  capital: 10_000,
  systemId: "",
  systemAssetIds: [],
  evaluationRiskPct: 1.5,
  fundedRiskPct: 0.75,
  compounding: true,
  ...PROP_FIRM_PRESETS[0].rules,
  feeRefund: 0,
  startDate: null,
};

export function findPropFirmPreset(presetId: PropFirmPresetId): PropFirmPreset | null {
  return PROP_FIRM_PRESETS.find((preset) => preset.id === presetId) ?? null;
}

/**
 * Aplica las reglas de un preset conservando los datos propios de la cuenta
 * (capital, sistema, activos, riesgo, compuesto, fee y fecha de inicio).
 * «Personalizada» solo cambia la etiqueta y deja intactos los valores.
 */
export function applyPropFirmPreset(
  config: PropFirmConfig,
  presetId: PropFirmPresetId,
): PropFirmConfig {
  if (presetId === "personalizada") return { ...config, presetId };
  const preset = findPropFirmPreset(presetId);
  if (!preset) return { ...config, presetId: "personalizada" };
  return { ...config, ...preset.rules, presetId };
}

/* ========================================================================== */
/*  Fechas ISO sin hora (UTC puro para no depender de la zona horaria)        */
/* ========================================================================== */

function isoDateToUtc(value: string): number | null {
  const text = String(value ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const [year, month, day] = text.split("-").map(Number);
  const ms = Date.UTC(year, month - 1, day);
  const parsed = new Date(ms);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

export function isIsoDateString(value: unknown): value is string {
  return typeof value === "string" && isoDateToUtc(value) !== null;
}

/** Suma días naturales a una fecha YYYY-MM-DD. */
export function addPropFirmDays(value: string, days: number): string {
  const ms = isoDateToUtc(value);
  if (ms === null) return value;
  return new Date(ms + days * 86_400_000).toISOString().slice(0, 10);
}

/** Suma meses naturales sin desbordar el día: 31 ene + 1 mes → 28/29 feb. */
export function addPropFirmMonths(value: string, months: number): string {
  const ms = isoDateToUtc(value);
  if (ms === null) return value;
  const date = new Date(ms);
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const year = target.getUTCFullYear();
  const month = target.getUTCMonth();
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay)))
    .toISOString()
    .slice(0, 10);
}

/** Primer día del trimestre natural al que pertenece `value` (1 ene, 1 abr, 1 jul o 1 oct). */
export function quarterStartOf(value: string): string {
  const ms = isoDateToUtc(value);
  if (ms === null) return value;
  const date = new Date(ms);
  const month = Math.floor(date.getUTCMonth() / 3) * 3;
  return new Date(Date.UTC(date.getUTCFullYear(), month, 1)).toISOString().slice(0, 10);
}

/**
 * Primeros días de trimestre entre dos fechas. Incluye el trimestre que
 * contiene a `firstDate` (aunque su día 1 sea anterior al primer trade) y
 * excluye los que empiezan después de `lastDate`.
 */
export function quarterStartDatesInRange(firstDate: string, lastDate: string): string[] {
  const firstMs = isoDateToUtc(firstDate);
  const lastMs = isoDateToUtc(lastDate);
  if (firstMs === null || lastMs === null || firstMs > lastMs) return [];

  const result: string[] = [];
  let cursor = quarterStartOf(firstDate);
  for (let guard = 0; guard < 200; guard += 1) {
    const cursorMs = isoDateToUtc(cursor);
    if (cursorMs === null || cursorMs > lastMs) break;
    result.push(cursor);
    cursor = addPropFirmMonths(cursor, 3);
  }
  return result;
}

/**
 * Fecha para el atajo «Mes aleatorio»: elige un mes dentro del rango
 * disponible y conserva el día del ancla (recortado al último día del mes y a
 * los límites del historial). Si hay más de un mes, evita repetir el mes del
 * ancla actual. `random` se inyecta para poder probar la función.
 */
export function randomPropFirmStartDate(
  firstDate: string,
  lastDate: string,
  anchorDate: string | null | undefined,
  random: () => number = Math.random,
): string | null {
  const firstMs = isoDateToUtc(firstDate);
  const lastMs = isoDateToUtc(lastDate);
  if (firstMs === null || lastMs === null || firstMs > lastMs) return null;

  const first = new Date(firstMs);
  const last = new Date(lastMs);
  const firstMonth = first.getUTCFullYear() * 12 + first.getUTCMonth();
  const lastMonth = last.getUTCFullYear() * 12 + last.getUTCMonth();
  const monthCount = lastMonth - firstMonth + 1;

  const anchorValidMs = anchorDate ? isoDateToUtc(anchorDate) : null;
  const anchor = anchorValidMs !== null ? new Date(anchorValidMs) : first;
  const anchorMonth = anchor.getUTCFullYear() * 12 + anchor.getUTCMonth();

  const roll = Math.min(0.999999999, Math.max(0, Number(random()) || 0));
  let pickedMonth = firstMonth + Math.floor(roll * monthCount);
  if (monthCount > 1 && pickedMonth === anchorMonth) {
    pickedMonth = pickedMonth === lastMonth ? firstMonth : pickedMonth + 1;
  }

  const year = Math.floor(pickedMonth / 12);
  const month = pickedMonth - year * 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const candidateMs = Date.UTC(year, month, Math.min(anchor.getUTCDate(), lastDay));
  const clampedMs = Math.min(lastMs, Math.max(firstMs, candidateMs));
  return new Date(clampedMs).toISOString().slice(0, 10);
}

/**
 * Días operativos exactos (YYYY-MM-DD) de una lista de trades reales:
 * fechas distintas, ordenadas y sin datos demo. El llamador decide qué
 * sistema y activos entran; este helper no amplía el rango con días sin trades.
 */
export function propFirmOperatingDates(
  trades: readonly Pick<PropFirmTrade, "fecha_operativa" | "es_demo">[],
): string[] {
  const dates = new Set<string>();
  for (const trade of trades) {
    if (trade.es_demo === true) continue;
    const raw =
      typeof trade.fecha_operativa === "string"
        ? trade.fecha_operativa.slice(0, 10)
        : "";
    if (isIsoDateString(raw)) dates.add(raw);
  }
  return [...dates].sort();
}

/**
 * Fecha para el atajo «Día aleatorio»: elige al azar uno de los días
 * operativos exactos recibidos. Si hay más de una opción y el ancla actual
 * está entre ellos, la excluye para no repetir el día ya seleccionado.
 * `random` se inyecta para poder probar la selección de forma determinista.
 */
export function randomPropFirmOperatingDay(
  operatingDays: readonly string[],
  anchorDate: string | null | undefined,
  random: () => number = Math.random,
): string | null {
  const days = [...new Set(operatingDays.filter(isIsoDateString))].sort();
  if (days.length === 0) return null;

  const anchor = isIsoDateString(anchorDate) ? anchorDate : null;
  const candidates =
    anchor !== null && days.length > 1
      ? days.filter((day) => day !== anchor)
      : days;
  if (candidates.length === 0) return days[0] ?? null;

  const roll = Math.min(0.999999999, Math.max(0, Number(random()) || 0));
  return candidates[Math.floor(roll * candidates.length)] ?? candidates[candidates.length - 1];
}

/* ========================================================================== */
/*  Tipos de entrada, validación y filtrado                                   */
/* ========================================================================== */

/** Forma mínima de un trade que necesita el motor (compatible con `Trade`). */
export type PropFirmTrade = {
  id: string;
  system_id: string;
  system_asset_id: number | null;
  fecha_operativa: string;
  resultado_r: number;
  created_at: string;
  es_demo?: boolean;
  asset_id?: number;
  sesion?: string | null;
  asset?: { simbolo: string; orden_intradia?: number } | null;
};

export type PropFirmConfigField = keyof PropFirmConfig;
export type PropFirmConfigIssue = { field: PropFirmConfigField; message: string };

/** Valida la configuración editable. Devuelve una lista vacía si es simulable. */
export function validatePropFirmConfig(config: PropFirmConfig): PropFirmConfigIssue[] {
  const issues: PropFirmConfigIssue[] = [];
  const add = (field: PropFirmConfigField, message: string) => {
    issues.push({ field, message });
  };
  const isNumber = (value: number) => typeof value === "number" && Number.isFinite(value);

  if (!isNumber(config.capital) || config.capital <= 0) {
    add("capital", "El capital debe ser mayor que $0.");
  } else if (config.capital > 100_000_000) {
    add("capital", "Usa un capital de hasta $100.000.000.");
  }

  if (
    !isNumber(config.evaluationRiskPct) ||
    config.evaluationRiskPct <= 0 ||
    config.evaluationRiskPct > 100
  ) {
    add(
      "evaluationRiskPct",
      "El riesgo en Evaluación debe ser mayor que 0 % y hasta 100 %.",
    );
  }
  if (
    !isNumber(config.fundedRiskPct) ||
    config.fundedRiskPct <= 0 ||
    config.fundedRiskPct > 100
  ) {
    add(
      "fundedRiskPct",
      "El riesgo en Cuenta Fondeada debe ser mayor que 0 % y hasta 100 %.",
    );
  }

  if (config.phases !== 0 && config.phases !== 1 && config.phases !== 2) {
    add("phases", "Elige 1 fase, 2 fases o directo a fondeada.");
  }

  const validateMinDays = (value: number, field: PropFirmConfigField, label: string) => {
    if (!isNumber(value) || !Number.isInteger(value) || value < 0 || value > 365) {
      add(field, `Los días mínimos de ${label} deben ser un entero entre 0 y 365.`);
    }
  };

  if (config.phases === 1 || config.phases === 2) {
    if (!isNumber(config.phase1TargetPct) || config.phase1TargetPct <= 0) {
      add("phase1TargetPct", "El objetivo de la Fase 1 debe ser mayor que 0 %.");
    }
    validateMinDays(config.phase1MinDays, "phase1MinDays", "la Fase 1");
  }
  if (config.phases === 2) {
    if (!isNumber(config.phase2TargetPct) || config.phase2TargetPct <= 0) {
      add("phase2TargetPct", "El objetivo de la Fase 2 debe ser mayor que 0 %.");
    }
    validateMinDays(config.phase2MinDays, "phase2MinDays", "la Fase 2");
  }

  if (
    !isNumber(config.maxDailyLossPct) ||
    config.maxDailyLossPct <= 0 ||
    config.maxDailyLossPct > 100
  ) {
    add("maxDailyLossPct", "La pérdida máxima diaria debe ser mayor que 0 % y hasta 100 %.");
  }
  if (
    !isNumber(config.maxTotalLossPct) ||
    config.maxTotalLossPct <= 0 ||
    config.maxTotalLossPct > 100
  ) {
    add("maxTotalLossPct", "La pérdida máxima total debe ser mayor que 0 % y hasta 100 %.");
  }
  if (config.totalDdType !== "estatico" && config.totalDdType !== "trailing") {
    add("totalDdType", "Elige drawdown total estático o trailing.");
  }

  if (!isNumber(config.profitSplitPct) || config.profitSplitPct < 0 || config.profitSplitPct > 100) {
    add("profitSplitPct", "El profit split debe estar entre 0 % y 100 %.");
  }
  if (
    config.payoutFrequency !== "quincenal" &&
    config.payoutFrequency !== "mensual" &&
    config.payoutFrequency !== "a-demanda"
  ) {
    add("payoutFrequency", "Elige una frecuencia de pago válida.");
  }
  if (
    config.payoutFrequency === "a-demanda" &&
    (!isNumber(config.onDemandTargetPct) || config.onDemandTargetPct <= 0)
  ) {
    add("onDemandTargetPct", "El objetivo de retiro a demanda debe ser mayor que 0 %.");
  }
  if (!isNumber(config.feeRefund) || config.feeRefund < 0) {
    add("feeRefund", "El reembolso de matrícula debe ser $0 o más.");
  }

  if (!config.systemId) add("systemId", "Elige un sistema para simular.");
  if (!Array.isArray(config.systemAssetIds) || config.systemAssetIds.length === 0) {
    add("systemAssetIds", "Elige al menos un activo o sesión.");
  }
  if (config.startDate !== null && !isIsoDateString(config.startDate)) {
    add("startDate", "La fecha de inicio no es válida.");
  }

  return issues;
}

function tradeDate(trade: PropFirmTrade): string {
  return String(trade.fecha_operativa ?? "").slice(0, 10);
}

/**
 * Filtra la Bitácora: solo trades reales del sistema elegido, de las sesiones
 * (system_asset_id) marcadas y con fecha operativa >= fecha de inicio.
 */
export function filterPropFirmTrades<T extends PropFirmTrade>(
  trades: readonly T[],
  config: Pick<PropFirmConfig, "systemId" | "systemAssetIds" | "startDate">,
): T[] {
  const assetIds = new Set((config.systemAssetIds ?? []).map(Number));
  const start =
    config.startDate !== null && isIsoDateString(config.startDate)
      ? config.startDate.slice(0, 10)
      : null;
  return trades.filter((trade) => {
    if (trade.es_demo) return false;
    if (trade.system_id !== config.systemId) return false;
    if (!assetIds.has(Number(trade.system_asset_id))) return false;
    if (start !== null && tradeDate(trade) < start) return false;
    return true;
  });
}

/** Orden canónico de la Bitácora: fecha, orden intradía del par, created_at, id. */
export function sortPropFirmTrades<T extends PropFirmTrade>(trades: readonly T[]): T[] {
  return [...trades].sort(
    (a, b) =>
      tradeDate(a).localeCompare(tradeDate(b)) ||
      Number(a.asset?.orden_intradia ?? 0) - Number(b.asset?.orden_intradia ?? 0) ||
      String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")) ||
      String(a.id ?? "").localeCompare(String(b.id ?? "")),
  );
}

/* ========================================================================== */
/*  Resultados                                                                */
/* ========================================================================== */

export type PropFirmOutcome = "fondeada" | "quemada" | "en-curso" | "sin-datos";
export type PropFirmStage = "evaluacion" | "fondeada";
export type PropFirmPhaseStatus = "aprobada" | "quemada" | "pendiente";

export type PropFirmPhaseResult = {
  number: 1 | 2;
  status: PropFirmPhaseStatus;
  targetPct: number;
  minTradingDays: number;
  tradingDays: number;
  tradesCount: number;
  startDate: string | null;
  endDate: string | null;
  startBalance: number;
  endBalance: number | null;
  /** Ganancia porcentual sobre el capital inicial de la fase. */
  gainPct: number;
  /** Beneficio en $ necesario para alcanzar el objetivo desde el capital. */
  targetAmount: number;
};

export type PropFirmBreach = {
  stage: PropFirmStage;
  /** 1 o 2 si ocurrió en evaluación; null si ocurrió ya fondeada. */
  phaseNumber: 1 | 2 | null;
  date: string;
  /** Día operativo dentro de la fase (o de la etapa fondeada). */
  tradingDayInStage: number;
  assetSymbol: string;
  assetLabel: string;
  tradeId: string;
  resultadoR: number;
  /** Drawdown alcanzado en la operación que disparó la quema, en %. */
  dailyDrawdownPct: number;
  totalDrawdownPct: number;
  maxDailyLossPct: number;
  maxTotalLossPct: number;
  limitTypes: Array<"diaria" | "total">;
  startOfDayEquity: number;
  peakEquity: number;
  equityAfter: number;
};

export type PropFirmPayout = {
  number: number;
  /** Fecha en que se liquidó el retiro (cierre del día operativo). */
  date: string;
  grossProfit: number;
  traderShare: number;
  refund: number;
  total: number;
  cumulativeNet: number;
  /** Total neto retirado en el año natural de la fecha, acumulado hasta este retiro. */
  annualNet: number;
  balanceBefore: number;
  profitPct: number;
};

export type PropFirmFundedStage = {
  /** Primer día natural como cuenta fondeada (día siguiente de aprobar, o inicio directo). */
  startDate: string;
  firstTradeDate: string | null;
  lastTradeDate: string | null;
  tradingDays: number;
  tradesCount: number;
  status: "activa" | "quemada";
  endBalance: number;
  /** Próximo corte programado; null para «a demanda» o si ya no hay etapa activa. */
  nextPayoutDate: string | null;
  /** Balance objetivo del próximo retiro «a demanda»; null si no aplica. */
  onDemandTargetBalance: number | null;
};

/** Etapa visible de un punto de la serie diaria. */
export type PropFirmTimelineStage = "fase-1" | "fase-2" | "fondeada" | "quemada";

export type PropFirmTimelineEvent =
  | { type: "fase-aprobada"; phase: 1 | 2 }
  | {
      type: "payout";
      payoutNumber: number;
      grossProfit: number;
      traderShare: number;
      refund: number;
      total: number;
      balanceBefore: number;
    }
  | {
      type: "quema";
      limitTypes: Array<"diaria" | "total">;
      assetLabel: string;
      dailyDrawdownPct: number;
      totalDrawdownPct: number;
    };

/**
 * Cierre de un día operativo de la simulación. `balance` es el equity al
 * cierre: en un día de aprobación es el cierre de la fase aprobada (el
 * reinicio al capital se aplica al abrir el siguiente día); en un día con
 * retiro es el capital reiniciado tras liquidarlo. Los drawdowns son el peor
 * valor alcanzado intra-día (tras cada trade), nunca negativos.
 */
export type PropFirmTimelinePoint = {
  date: string;
  balance: number;
  stage: PropFirmTimelineStage;
  /** true para días de Fase 1/Fase 2; incluye el día de quema en evaluación. */
  evaluation: boolean;
  /** Fase activa durante el día; null en fondeada o quema ya fondeada. */
  phaseNumber: 1 | 2 | null;
  dailyDrawdownPct: number;
  totalDrawdownPct: number;
  /** Nivel de equity que tocaba el límite de DD total durante ese día. */
  totalLossFloor: number;
  tradesCount: number;
  events: PropFirmTimelineEvent[];
};

export type PropFirmSimulation = {
  outcome: PropFirmOutcome;
  reachedFunded: boolean;
  burned: boolean;
  approvalDate: string | null;
  fundedStartDate: string | null;
  firstTradeDate: string | null;
  lastTradeDate: string | null;
  tradesSimulated: number;
  phases: PropFirmPhaseResult[];
  /** Suma de días operativos de todas las fases de evaluación; 0 en directo. */
  totalDaysToFunded: number | null;
  breach: PropFirmBreach | null;
  payouts: PropFirmPayout[];
  totalPayouts: number;
  grossPayoutProfit: number;
  totalTraderShare: number;
  totalRefund: number;
  /** Suma de `payout.total`: parte del trader + reembolso del fee. */
  totalWithdrawn: number;
  /** Equity al finalizar la simulación (tras el quiebre, si lo hubo). */
  finalBalance: number;
  funded: PropFirmFundedStage | null;
  /** Serie diaria completa: un punto por día operativo procesado. */
  timeline: PropFirmTimelinePoint[];
};

export type PropFirmAnnualSummary = {
  year: string;
  payouts: number;
  grossProfit: number;
  traderShare: number;
  refund: number;
  totalNet: number;
};

export type PropFirmRiskRow = {
  /** Riesgo por trade aplicado en Fase 1 y Fase 2 (puntos porcentuales). */
  evaluationRiskPct: number;
  /** Riesgo por trade aplicado desde el primer trade fondeado (puntos porcentuales). */
  fundedRiskPct: number;
  simulation: PropFirmSimulation;
  outcome: PropFirmOutcome;
  reachedFunded: boolean;
  burned: boolean;
  totalDaysToFunded: number | null;
  totalWithdrawn: number;
  totalPayouts: number;
  /** Menor tiempo hasta fondeo entre los riesgos que siguen fondeados al final. */
  fastest: boolean;
  /** Mayor total neto retirado de la comparativa. */
  highestPayout: boolean;
};

/** Tolerancia para comparaciones de umbrales (porcentajes y dinero). */
const EPS = 1e-9;

type WorkingPhase = {
  number: 1 | 2;
  targetPct: number;
  minDays: number;
  status: PropFirmPhaseStatus;
  tradingDays: number;
  tradesCount: number;
  startDate: string | null;
  endDate: string | null;
  endBalance: number | null;
  gainPct: number;
};

type TradeDay = { date: string; trades: PropFirmTrade[] };

function groupTradesByDay(sortedTrades: readonly PropFirmTrade[]): TradeDay[] {
  const days: TradeDay[] = [];
  for (const trade of sortedTrades) {
    const date = tradeDate(trade);
    const last = days[days.length - 1];
    if (last && last.date === date) {
      last.trades.push(trade);
    } else {
      days.push({ date, trades: [trade] });
    }
  }
  return days;
}

function assetSymbol(trade: PropFirmTrade): string {
  return trade.asset?.simbolo?.trim() || "Activo sin nombre";
}

function assetLabel(trade: PropFirmTrade): string {
  const symbol = assetSymbol(trade);
  const session = String(trade.sesion ?? "").trim();
  return session && session !== "Única" ? `${symbol} · ${session}` : symbol;
}

function emptySimulation(config: PropFirmConfig): PropFirmSimulation {
  return {
    outcome: "sin-datos",
    reachedFunded: false,
    burned: false,
    approvalDate: null,
    fundedStartDate: null,
    firstTradeDate: null,
    lastTradeDate: null,
    tradesSimulated: 0,
    phases: [],
    totalDaysToFunded: null,
    breach: null,
    payouts: [],
    totalPayouts: 0,
    grossPayoutProfit: 0,
    totalTraderShare: 0,
    totalRefund: 0,
    totalWithdrawn: 0,
    finalBalance: config.capital,
    funded: null,
    timeline: [],
  };
}

/* ========================================================================== */
/*  Motor                                                                     */
/* ========================================================================== */

export function simulatePropFirm({
  trades,
  config,
  selectedTrades,
}: {
  trades: readonly PropFirmTrade[];
  config: PropFirmConfig;
  /**
   * Selección ya filtrada y ordenada. Uso interno de `comparePropFirmRisk`
   * para no repetir filtro y ordenación en cada combinación de la matriz.
   */
  selectedTrades?: readonly PropFirmTrade[];
}): PropFirmSimulation {
  const selected = selectedTrades ?? sortPropFirmTrades(filterPropFirmTrades(trades, config));
  if (selected.length === 0) return emptySimulation(config);

  const days = groupTradesByDay(selected);
  const firstTradeDate = days[0].date;
  const lastTradeDate = days[days.length - 1].date;

  const capital = config.capital;
  const evaluationRiskFraction = config.evaluationRiskPct / 100;
  const fundedRiskFraction = config.fundedRiskPct / 100;
  const splitFraction = config.profitSplitPct / 100;
  const trailing = config.totalDdType === "trailing";
  const scheduled = config.payoutFrequency !== "a-demanda";
  const intervalDays = scheduled
    ? PAYOUT_INTERVAL_DAYS[config.payoutFrequency as "quincenal" | "mensual"]
    : 0;

  const phaseCount = config.phases;
  const phaseStates: WorkingPhase[] = [];
  for (let number = 1; number <= phaseCount; number += 1) {
    const isFirst = number === 1;
    phaseStates.push({
      number: number as 1 | 2,
      targetPct: isFirst ? config.phase1TargetPct : config.phase2TargetPct,
      minDays: isFirst ? config.phase1MinDays : config.phase2MinDays,
      status: "pendiente",
      tradingDays: 0,
      tradesCount: 0,
      startDate: null,
      endDate: null,
      endBalance: null,
      gainPct: 0,
    });
  }

  let stage: PropFirmStage = phaseCount === 0 ? "fondeada" : "evaluacion";
  let phaseIndex = 0;

  let equity = capital;
  let peak = capital;

  let approvalDate: string | null = null;
  let fundedStartDate: string | null = phaseCount === 0 ? firstTradeDate : null;
  let nextDueDate: string | null =
    phaseCount === 0 && scheduled && fundedStartDate
      ? addPropFirmDays(fundedStartDate, intervalDays)
      : null;

  let breach: PropFirmBreach | null = null;
  let fundedStatus: "activa" | "quemada" = "activa";
  let fundedTradingDays = 0;
  let fundedTradesCount = 0;
  let fundedFirstTradeDate: string | null = null;
  let fundedLastTradeDate: string | null = null;
  let tradesSimulated = 0;

  const payouts: PropFirmPayout[] = [];
  const yearTotals = new Map<string, number>();
  let cumulativeNet = 0;
  const timeline: PropFirmTimelinePoint[] = [];
  const staticTotalLossFloor = capital * (1 - config.maxTotalLossPct / 100);

  /**
   * Liquida un retiro usando el equity de cierre de `date`. Solo paga si hay
   * ganancia sobre el capital inicial; si no, no toca el balance (la pérdida
   * se arrastra al siguiente ciclo). Tras pagar, el balance y el máximo de la
   * etapa vuelven al capital inicial.
   */
  function settlePayout(date: string): void {
    const grossProfit = equity - capital;
    if (grossProfit <= EPS) return;

    const traderShare = grossProfit * splitFraction;
    const refund = payouts.length === 0 ? config.feeRefund : 0;
    const total = traderShare + refund;
    cumulativeNet += total;

    const year = date.slice(0, 4);
    const annualNet = (yearTotals.get(year) ?? 0) + total;
    yearTotals.set(year, annualNet);

    payouts.push({
      number: payouts.length + 1,
      date,
      grossProfit,
      traderShare,
      refund,
      total,
      cumulativeNet,
      annualNet,
      balanceBefore: equity,
      profitPct: (grossProfit / capital) * 100,
    });

    equity = capital;
    peak = capital;
  }

  for (const day of days) {
    const stageAtStart: PropFirmStage = stage;
    const phaseAtStart: 1 | 2 | null =
      stage === "evaluacion" ? phaseStates[phaseIndex].number : null;
    const payoutsBeforeDay = payouts.length;
    const dayEvents: PropFirmTimelineEvent[] = [];

    if (stage === "fondeada") {
      if (fundedFirstTradeDate === null) fundedFirstTradeDate = day.date;
      fundedTradingDays += 1;
    } else {
      const working = phaseStates[phaseIndex];
      if (working.startDate === null) working.startDate = day.date;
      working.tradingDays += 1;
    }

    // El límite diario se fija con el equity al abrir el día operativo, ya
    // sea el capital reiniciado tras un retiro o el cierre del día anterior.
    const startOfDayEquity = equity;
    let dayBreached = false;
    let dayClosingBalance: number | null = null;
    let dayMaxDailyDrawdownPct = 0;
    let dayMaxTotalDrawdownPct = 0;
    let dayTradesCount = 0;

    for (const trade of day.trades) {
      // La etapa se decide antes de operar: la aprobación de la última fase
      // ocurre al cierre del día y la fondeada empieza en el siguiente día
      // operativo, así que su primer trade ya usa el riesgo de fondeada.
      const riskFraction =
        stage === "fondeada" ? fundedRiskFraction : evaluationRiskFraction;
      const riskBase = config.compounding ? equity : capital;
      const riskAmount = riskBase * riskFraction;
      const resultR = Number(trade.resultado_r) || 0;
      equity = Math.max(0, equity + resultR * riskAmount);
      tradesSimulated += 1;

      if (equity > peak) peak = equity;

      if (stage === "evaluacion") {
        phaseStates[phaseIndex].tradesCount += 1;
      } else {
        fundedTradesCount += 1;
      }

      const dailyDrawdownPct =
        startOfDayEquity > 0
          ? ((startOfDayEquity - equity) / startOfDayEquity) * 100
          : 100;
      const totalDrawdownPct = trailing
        ? peak > 0
          ? ((peak - equity) / peak) * 100
          : 100
        : capital > 0
          ? ((capital - equity) / capital) * 100
          : 100;

      const hitDaily = dailyDrawdownPct >= config.maxDailyLossPct - EPS;
      const hitTotal = totalDrawdownPct >= config.maxTotalLossPct - EPS;

      dayMaxDailyDrawdownPct = Math.max(dayMaxDailyDrawdownPct, dailyDrawdownPct);
      dayMaxTotalDrawdownPct = Math.max(dayMaxTotalDrawdownPct, totalDrawdownPct);
      dayTradesCount += 1;

      if (!hitDaily && !hitTotal) continue;

      const limitTypes: Array<"diaria" | "total"> = [];
      if (hitDaily) limitTypes.push("diaria");
      if (hitTotal) limitTypes.push("total");

      breach = {
        stage,
        phaseNumber: stage === "evaluacion" ? phaseStates[phaseIndex].number : null,
        date: day.date,
        tradingDayInStage:
          stage === "evaluacion" ? phaseStates[phaseIndex].tradingDays : fundedTradingDays,
        assetSymbol: assetSymbol(trade),
        assetLabel: assetLabel(trade),
        tradeId: String(trade.id),
        resultadoR: resultR,
        dailyDrawdownPct: Math.max(0, dailyDrawdownPct),
        totalDrawdownPct: Math.max(0, totalDrawdownPct),
        maxDailyLossPct: config.maxDailyLossPct,
        maxTotalLossPct: config.maxTotalLossPct,
        limitTypes,
        startOfDayEquity,
        peakEquity: peak,
        equityAfter: equity,
      };
      dayEvents.push({
        type: "quema",
        limitTypes: [...limitTypes],
        assetLabel: assetLabel(trade),
        dailyDrawdownPct: Math.max(0, dailyDrawdownPct),
        totalDrawdownPct: Math.max(0, totalDrawdownPct),
      });
      dayBreached = true;
      break;
    }

    const dayTotalLossFloor = trailing
      ? peak * (1 - config.maxTotalLossPct / 100)
      : staticTotalLossFloor;

    if (dayBreached) {
      if (stage === "evaluacion") {
        const working = phaseStates[phaseIndex];
        working.status = "quemada";
        working.endDate = day.date;
        working.endBalance = equity;
        working.gainPct = (equity / capital - 1) * 100;
      } else {
        fundedStatus = "quemada";
        fundedLastTradeDate = day.date;
      }
      timeline.push({
        date: day.date,
        balance: equity,
        stage: "quemada",
        evaluation: stageAtStart === "evaluacion",
        phaseNumber: stageAtStart === "evaluacion" ? phaseAtStart : null,
        dailyDrawdownPct: Math.max(0, dayMaxDailyDrawdownPct),
        totalDrawdownPct: Math.max(0, dayMaxTotalDrawdownPct),
        totalLossFloor: dayTotalLossFloor,
        tradesCount: dayTradesCount,
        events: dayEvents,
      });
      break;
    }

    if (stage === "evaluacion") {
      const working = phaseStates[phaseIndex];
      working.endDate = day.date;
      working.endBalance = equity;
      working.gainPct = (equity / capital - 1) * 100;

      const targetMet = working.gainPct >= working.targetPct - EPS;
      const daysMet = working.tradingDays >= working.minDays;

      if (targetMet && daysMet) {
        working.status = "aprobada";
        dayEvents.push({ type: "fase-aprobada", phase: working.number });
        // El cierre del día es el de la fase aprobada; el reinicio de balance
        // afecta a la apertura del siguiente día operativo.
        dayClosingBalance = equity;

        if (phaseIndex < phaseStates.length - 1) {
          // Fase 2: se empieza a operar el siguiente día con el capital inicial.
          phaseIndex += 1;
          equity = capital;
          peak = capital;
        } else {
          // Última aprobación: la cuenta fondeada nace el día siguiente, con
          // el capital inicial (la ganancia de la evaluación no se arrastra).
          approvalDate = day.date;
          fundedStartDate = addPropFirmDays(day.date, 1);
          stage = "fondeada";
          equity = capital;
          peak = capital;
          if (scheduled && fundedStartDate) {
            nextDueDate = addPropFirmDays(fundedStartDate, intervalDays);
          }
        }
      }
    } else {
      fundedLastTradeDate = day.date;

      if (scheduled) {
        // El corte vence por calendario; se liquida al cierre del primer día
        // operativo en que la fecha ya alcanzó el vencimiento.
        while (nextDueDate !== null && nextDueDate <= day.date) {
          settlePayout(day.date);
          nextDueDate = addPropFirmDays(nextDueDate, intervalDays);
        }
      } else if (
        equity > capital + EPS &&
        (equity / capital - 1) * 100 >= config.onDemandTargetPct - EPS
      ) {
        settlePayout(day.date);
      }

      for (let index = payoutsBeforeDay; index < payouts.length; index += 1) {
        const payout = payouts[index];
        dayEvents.push({
          type: "payout",
          payoutNumber: payout.number,
          grossProfit: payout.grossProfit,
          traderShare: payout.traderShare,
          refund: payout.refund,
          total: payout.total,
          balanceBefore: payout.balanceBefore,
        });
      }
    }

    // Balance de cierre y etapa vivida durante el día. Un día de aprobación
    // sigue perteneciendo a la fase que se aprobó; la siguiente empieza en el
    // siguiente día operativo. Si hubo retiro, `equity` ya es el capital.
    timeline.push({
      date: day.date,
      balance: dayClosingBalance ?? equity,
      stage:
        stageAtStart === "evaluacion"
          ? phaseAtStart === 1
            ? "fase-1"
            : "fase-2"
          : "fondeada",
      evaluation: stageAtStart === "evaluacion",
      phaseNumber: phaseAtStart,
      dailyDrawdownPct: Math.max(0, dayMaxDailyDrawdownPct),
      totalDrawdownPct: Math.max(0, dayMaxTotalDrawdownPct),
      totalLossFloor: dayTotalLossFloor,
      tradesCount: dayTradesCount,
      events: dayEvents,
    });
  }

  const phaseResults: PropFirmPhaseResult[] = phaseStates.map((working) => ({
    number: working.number,
    status: working.status,
    targetPct: working.targetPct,
    minTradingDays: working.minDays,
    tradingDays: working.tradingDays,
    tradesCount: working.tradesCount,
    startDate: working.startDate,
    endDate: working.endDate,
    startBalance: capital,
    endBalance: working.endBalance,
    gainPct: working.gainPct,
    targetAmount: (capital * working.targetPct) / 100,
  }));

  const reachedFunded = fundedStartDate !== null;
  const totalDaysToFunded = reachedFunded
    ? phaseResults.reduce((sum, phase) => sum + phase.tradingDays, 0)
    : null;

  const funded: PropFirmFundedStage | null =
    fundedStartDate !== null
      ? {
          startDate: fundedStartDate,
          firstTradeDate: fundedFirstTradeDate,
          lastTradeDate: fundedLastTradeDate,
          tradingDays: fundedTradingDays,
          tradesCount: fundedTradesCount,
          status: fundedStatus,
          endBalance: equity,
          nextPayoutDate: scheduled ? nextDueDate : null,
          onDemandTargetBalance:
            scheduled ? null : capital * (1 + config.onDemandTargetPct / 100),
        }
      : null;

  const outcome: PropFirmOutcome = breach
    ? "quemada"
    : reachedFunded
      ? "fondeada"
      : "en-curso";

  return {
    outcome,
    reachedFunded,
    burned: breach !== null,
    approvalDate,
    fundedStartDate,
    firstTradeDate,
    lastTradeDate,
    tradesSimulated,
    phases: phaseResults,
    totalDaysToFunded,
    breach,
    payouts,
    totalPayouts: payouts.length,
    grossPayoutProfit: payouts.reduce((sum, payout) => sum + payout.grossProfit, 0),
    totalTraderShare: payouts.reduce((sum, payout) => sum + payout.traderShare, 0),
    totalRefund: payouts.reduce((sum, payout) => sum + payout.refund, 0),
    totalWithdrawn: payouts.reduce((sum, payout) => sum + payout.total, 0),
    finalBalance: equity,
    funded,
    timeline,
  };
}

/* ========================================================================== */
/*  Comparativa de riesgos y resumen anual                                    */
/* ========================================================================== */

function sortedUniqueRisks(values: readonly number[], current: number): number[] {
  const unique = new Set<number>();
  for (const value of values) {
    if (Number.isFinite(value) && value > 0) unique.add(value);
  }
  if (Number.isFinite(current) && current > 0) unique.add(current);
  return [...unique].sort((a, b) => a - b);
}

/**
 * Simula la matriz de riesgos de evaluación × riesgo de fondeada (por defecto
 * 0,5 / 1 / 1,5 / 2 / 2,5 % de evaluación y 0,25 / 0,5 / 0,75 / 1 / 1,5 % ya
 * fondeada) y marca la combinación más rápida en fondearse sin quemarse y la
 * de mayor retiro total. La combinación actual siempre entra en la matriz
 * aunque su valor no esté en los presets. Solo cambian los dos riesgos; todo
 * lo demás es igual y la configuración original no se muta.
 */
export function comparePropFirmRisk({
  trades,
  config,
  evaluationRisks,
  fundedRisks,
}: {
  trades: readonly PropFirmTrade[];
  config: PropFirmConfig;
  evaluationRisks?: readonly number[];
  fundedRisks?: readonly number[];
}): PropFirmRiskRow[] {
  const evaluationOptions = sortedUniqueRisks(
    evaluationRisks ?? PROP_FIRM_EVALUATION_RISK_OPTIONS,
    config.evaluationRiskPct,
  );
  const fundedOptions = sortedUniqueRisks(
    fundedRisks ?? PROP_FIRM_FUNDED_RISK_OPTIONS,
    config.fundedRiskPct,
  );
  const rows: PropFirmRiskRow[] = [];
  const selected = sortPropFirmTrades(filterPropFirmTrades(trades, config));
  for (const evaluationRiskPct of evaluationOptions) {
    for (const fundedRiskPct of fundedOptions) {
      const simulation = simulatePropFirm({
        trades,
        config: { ...config, evaluationRiskPct, fundedRiskPct },
        selectedTrades: selected,
      });
      rows.push({
        evaluationRiskPct,
        fundedRiskPct,
        simulation,
        outcome: simulation.outcome,
        reachedFunded: simulation.reachedFunded,
        burned: simulation.burned,
        totalDaysToFunded: simulation.totalDaysToFunded,
        totalWithdrawn: simulation.totalWithdrawn,
        totalPayouts: simulation.totalPayouts,
        fastest: false,
        highestPayout: false,
      });
    }
  }

  const aliveFunded = rows.filter(
    (row) => row.outcome === "fondeada" && row.totalDaysToFunded !== null,
  );
  const fastestDays =
    aliveFunded.length > 0
      ? Math.min(...aliveFunded.map((row) => row.totalDaysToFunded as number))
      : null;
  const bestWithdrawal = rows.reduce((best, row) => Math.max(best, row.totalWithdrawn), 0);

  for (const row of rows) {
    row.fastest =
      fastestDays !== null &&
      row.outcome === "fondeada" &&
      row.totalDaysToFunded === fastestDays;
    row.highestPayout =
      bestWithdrawal > EPS &&
      Math.abs(row.totalWithdrawn - bestWithdrawal) <= Math.max(EPS, bestWithdrawal * 1e-9);
  }

  return rows;
}

/** Total neto retirado por año natural (incluye reembolsos del fee). */
export function summarizePropFirmPayoutsByYear(
  payouts: readonly PropFirmPayout[],
): PropFirmAnnualSummary[] {
  const byYear = new Map<string, PropFirmAnnualSummary>();
  for (const payout of payouts) {
    const year = payout.date.slice(0, 4);
    const current = byYear.get(year) ?? {
      year,
      payouts: 0,
      grossProfit: 0,
      traderShare: 0,
      refund: 0,
      totalNet: 0,
    };
    current.payouts += 1;
    current.grossProfit += payout.grossProfit;
    current.traderShare += payout.traderShare;
    current.refund += payout.refund;
    current.totalNet += payout.total;
    byYear.set(year, current);
  }
  return [...byYear.values()].sort((a, b) => a.year.localeCompare(b.year));
}
