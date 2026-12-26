import { formatPercent } from "./format";
import type { PropFirmConfig } from "./propFirmSimulator";

/**
 * RACHA · CUENTAS DE FONDEO CFD (PROP FIRM) — CAPA DE CUENTAS
 * ============================================================================
 * Traduce los campos `prop_*` de `portfolios` a reglas legibles, presets de
 * alta/edición y métricas de seguimiento en vivo (Panel e Informes).
 *
 * No escribe en Supabase ni depende de React. El simulador de /fondeo tiene
 * su propio motor de fases/payouts; aquí solo se modela la cuenta real que
 * el usuario crea y actualiza en /cuentas.
 */

export type PropFirmAccountDdType = "static" | "trailing";
export type PropFirmAccountPayoutFrequency = "biweekly" | "monthly" | "ondemand";
export type PropFirmAccountPhaseCount = 0 | 1 | 2;
export type PropFirmAccountStage = 1 | 2 | 3;
export type PropFirmAccountPresetId =
  | "estandar-2fases"
  | "clasico-10-5"
  | "una-fase-trailing"
  | "fondeada-directa";

/** Columnas de `portfolios` que configuran una Cuenta de Fondeo CFD. */
export type PropFirmAccountFields = {
  es_prop_firm: boolean;
  prop_fases: PropFirmAccountPhaseCount;
  prop_fase_actual: PropFirmAccountStage;
  prop_objetivo_f1_pct: number;
  prop_objetivo_f2_pct: number;
  prop_dias_minimos: number;
  prop_dd_diario_pct: number;
  prop_dd_total_pct: number;
  prop_dd_tipo: PropFirmAccountDdType;
  /** Fracción 0–1: 0.80 = 80 % para el trader. */
  prop_profit_split: number;
  prop_frecuencia_pago: PropFirmAccountPayoutFrequency;
  prop_fee_monto: number;
  /** Riesgo por operación en Fase 1 y Fase 2, en puntos porcentuales; null = riesgo general. */
  prop_riesgo_evaluacion_pct: number | null;
  /** Riesgo por operación desde el primer trade fondeado, en puntos porcentuales; null = riesgo general. */
  prop_riesgo_fondeada_pct: number | null;
};

export type PropFirmAccountSettings = {
  activa: boolean;
  fases: PropFirmAccountPhaseCount;
  faseActual: PropFirmAccountStage;
  objetivoF1Pct: number;
  objetivoF2Pct: number;
  diasMinimos: number;
  ddDiarioPct: number;
  ddTotalPct: number;
  ddTipo: PropFirmAccountDdType;
  profitSplit: number;
  frecuenciaPago: PropFirmAccountPayoutFrequency;
  feeMonto: number;
  /** Riesgo específico de la evaluación (puntos porcentuales); null = usar riesgoBasePct. */
  riesgoEvaluacionPct: number | null;
  /** Riesgo específico de la cuenta fondeada (puntos porcentuales); null = usar riesgoBasePct. */
  riesgoFondeadaPct: number | null;
  /** `riesgo_por_operacion` de la cuenta convertido a puntos porcentuales (fallback). */
  riesgoBasePct: number;
};

export const PROP_FIRM_ACCOUNT_COLUMNS = [
  "es_prop_firm",
  "prop_fases",
  "prop_fase_actual",
  "prop_objetivo_f1_pct",
  "prop_objetivo_f2_pct",
  "prop_dias_minimos",
  "prop_dd_diario_pct",
  "prop_dd_total_pct",
  "prop_dd_tipo",
  "prop_profit_split",
  "prop_frecuencia_pago",
  "prop_fee_monto",
  "prop_riesgo_evaluacion_pct",
  "prop_riesgo_fondeada_pct",
] as const satisfies readonly (keyof PropFirmAccountFields)[];

/** Valores por defecto acordados con el esquema SQL. */
export const PROP_FIRM_ACCOUNT_DEFAULTS: PropFirmAccountFields = {
  es_prop_firm: false,
  prop_fases: 2,
  prop_fase_actual: 1,
  prop_objetivo_f1_pct: 8,
  prop_objetivo_f2_pct: 5,
  prop_dias_minimos: 3,
  prop_dd_diario_pct: 5,
  prop_dd_total_pct: 10,
  prop_dd_tipo: "static",
  prop_profit_split: 0.8,
  prop_frecuencia_pago: "biweekly",
  prop_fee_monto: 0,
  prop_riesgo_evaluacion_pct: null,
  prop_riesgo_fondeada_pct: null,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function numberValue(value: unknown, fallback: number): number {
  if (value === null || value === undefined || value === "") return fallback;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function booleanValue(value: unknown): boolean {
  return value === true || value === "true" || value === "t" || value === 1 || value === "1";
}

function optionalSetting<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

/**
 * Normaliza una fila de `portfolios` (o un objeto de formulario) a los campos
 * prop_* con tipos seguros. Tolera que las columnas aún no existan en la
 * respuesta (base sin migrar) devolviendo los valores por defecto.
 */
export function normalizePropFirmAccountFields(source: unknown): PropFirmAccountFields {
  const row = asRecord(source);
  const defaults = PROP_FIRM_ACCOUNT_DEFAULTS;

  let fases = Math.trunc(numberValue(row.prop_fases, defaults.prop_fases));
  if (fases !== 0 && fases !== 1 && fases !== 2) fases = defaults.prop_fases;

  let faseActual = Math.trunc(
    numberValue(row.prop_fase_actual, defaults.prop_fase_actual),
  );
  if (faseActual !== 1 && faseActual !== 2 && faseActual !== 3) {
    faseActual = defaults.prop_fase_actual;
  }
  // Coherencia: directo a fondeada siempre está en etapa Fondeada; una cuenta
  // de una fase no puede estar en Fase 2.
  if (fases === 0) faseActual = 3;
  else if (faseActual !== 3 && faseActual > fases) faseActual = 1;

  const positive = (key: keyof PropFirmAccountFields, fallback: number): number => {
    const value = numberValue(row[key], fallback);
    return value > 0 ? value : fallback;
  };
  const optionalRiskPct = (key: keyof PropFirmAccountFields): number | null => {
    const raw = row[key];
    if (raw === null || raw === undefined || raw === "") return null;
    const value = typeof raw === "number" ? raw : Number(raw);
    if (!Number.isFinite(value) || value <= 0 || value > 100) return null;
    return Math.round(value * 1000) / 1000;
  };
  return {
    es_prop_firm: booleanValue(row.es_prop_firm),
    prop_fases: fases as PropFirmAccountPhaseCount,
    prop_fase_actual: faseActual as PropFirmAccountStage,
    prop_objetivo_f1_pct: positive("prop_objetivo_f1_pct", defaults.prop_objetivo_f1_pct),
    prop_objetivo_f2_pct: positive("prop_objetivo_f2_pct", defaults.prop_objetivo_f2_pct),
    prop_dias_minimos: Math.max(
      0,
      Math.trunc(numberValue(row.prop_dias_minimos, defaults.prop_dias_minimos)),
    ),
    prop_dd_diario_pct: positive("prop_dd_diario_pct", defaults.prop_dd_diario_pct),
    prop_dd_total_pct: positive("prop_dd_total_pct", defaults.prop_dd_total_pct),
    prop_dd_tipo: optionalSetting(
      row.prop_dd_tipo,
      ["static", "trailing"] as const,
      defaults.prop_dd_tipo,
    ),
    prop_profit_split: clamp(
      numberValue(row.prop_profit_split, defaults.prop_profit_split),
      0,
      1,
    ),
    prop_frecuencia_pago: optionalSetting(
      row.prop_frecuencia_pago,
      ["biweekly", "monthly", "ondemand"] as const,
      defaults.prop_frecuencia_pago,
    ),
    prop_fee_monto: Math.max(0, numberValue(row.prop_fee_monto, defaults.prop_fee_monto)),
    prop_riesgo_evaluacion_pct: optionalRiskPct("prop_riesgo_evaluacion_pct"),
    prop_riesgo_fondeada_pct: optionalRiskPct("prop_riesgo_fondeada_pct"),
  };
}

export function resolvePropFirmAccountSettings(source: unknown): PropFirmAccountSettings {
  const fields = normalizePropFirmAccountFields(source);
  const row = asRecord(source);
  const baseFraction = numberValue(row.riesgo_por_operacion, 0.01);
  const riesgoBasePct =
    Number.isFinite(baseFraction) && baseFraction > 0
      ? Math.min(100, baseFraction * 100)
      : 1;
  return {
    activa: fields.es_prop_firm,
    fases: fields.prop_fases,
    faseActual: fields.prop_fase_actual,
    objetivoF1Pct: fields.prop_objetivo_f1_pct,
    objetivoF2Pct: fields.prop_objetivo_f2_pct,
    diasMinimos: fields.prop_dias_minimos,
    ddDiarioPct: fields.prop_dd_diario_pct,
    ddTotalPct: fields.prop_dd_total_pct,
    ddTipo: fields.prop_dd_tipo,
    profitSplit: fields.prop_profit_split,
    frecuenciaPago: fields.prop_frecuencia_pago,
    feeMonto: fields.prop_fee_monto,
    riesgoEvaluacionPct: fields.prop_riesgo_evaluacion_pct,
    riesgoFondeadaPct: fields.prop_riesgo_fondeada_pct,
    riesgoBasePct,
  };
}

/** Porcentaje compacto: 8 → «8%», 1,5 → «1,5%», 0,75 → «0,75%». */
function percentLabel(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const decimals = Number.isInteger(value)
    ? 0
    : Number.isInteger(value * 10)
      ? 1
      : Number.isInteger(value * 100)
        ? 2
        : 3;
  return formatPercent(value, { decimals });
}

export function propFirmStageLabel(stage: number): string {
  if (stage === 1) return "Fase 1";
  if (stage === 2) return "Fase 2";
  if (stage === 3) return "Fondeada";
  return "Fase 1";
}

/** Objetivo de ganancia (%) de la etapa actual; null si ya está fondeada. */
export function propFirmObjectivePct(settings: PropFirmAccountSettings): number | null {
  if (!settings.activa || settings.faseActual === 3) return null;
  return settings.faseActual === 1 ? settings.objetivoF1Pct : settings.objetivoF2Pct;
}

/**
 * Riesgo (%) aplicado a una etapa: el específico de la etapa o, si es null,
 * el `riesgo_por_operacion` general de la cuenta.
 */
export function propFirmRiskPctForStage(
  settings: PropFirmAccountSettings,
  stage: PropFirmAccountStage = settings.faseActual,
): number {
  const specific = stage === 3 ? settings.riesgoFondeadaPct : settings.riesgoEvaluacionPct;
  const fallback =
    Number.isFinite(settings.riesgoBasePct) && settings.riesgoBasePct > 0
      ? settings.riesgoBasePct
      : 1;
  const value = specific ?? fallback;
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** Riesgo (%) de la etapa actual de la cuenta. */
export function propFirmEffectiveRiskPct(settings: PropFirmAccountSettings): number {
  return propFirmRiskPctForStage(settings, settings.faseActual);
}

/**
 * Fracción de riesgo (0–1) que el motor de análisis debe aplicar a la cuenta
 * activa: riesgo de evaluación en Fase 1/2 y de fondeada en etapa 3. Devuelve
 * null si la cuenta no es Prop Firm (el llamador conserva su riesgo general).
 */
export function propFirmEffectiveRiskFraction(portfolio: unknown): number | null {
  const settings = resolvePropFirmAccountSettings(portfolio);
  if (!settings.activa) return null;
  return propFirmEffectiveRiskPct(settings) / 100;
}

/**
 * «Prop Firm · Fase 1 (8% obj · Riesgo 1,5%)» ·
 * «Prop Firm · Fondeada · 80% Split · Riesgo 0,75%».
 * `riskPct` permite mostrar el riesgo simulado en vivo, aunque aún no se haya
 * guardado en la cuenta.
 */
export function propFirmBadgeLabel(
  settings: PropFirmAccountSettings,
  riskPct?: number,
): string {
  if (!settings.activa) return "";
  const risk =
    riskPct !== undefined && Number.isFinite(riskPct) && riskPct > 0
      ? riskPct
      : propFirmEffectiveRiskPct(settings);
  if (settings.faseActual === 3) {
    return `Prop Firm · Fondeada · ${percentLabel(settings.profitSplit * 100)} Split · Riesgo ${percentLabel(risk)}`;
  }
  const target = settings.faseActual === 1 ? settings.objetivoF1Pct : settings.objetivoF2Pct;
  return `Prop Firm · Fase ${settings.faseActual} (${percentLabel(target)} obj · Riesgo ${percentLabel(risk)})`;
}

export function propFirmPayoutFrequencyLabel(frequency: PropFirmAccountPayoutFrequency): string {
  if (frequency === "monthly") return "Mensual";
  if (frequency === "ondemand") return "A demanda";
  return "Quincenal";
}

/* ========================================================================== */
/*  Presets del formulario de Cuentas                                         */
/* ========================================================================== */

export type PropFirmAccountPresetValues = Pick<
  PropFirmAccountFields,
  | "prop_fases"
  | "prop_fase_actual"
  | "prop_objetivo_f1_pct"
  | "prop_objetivo_f2_pct"
  | "prop_dias_minimos"
  | "prop_dd_diario_pct"
  | "prop_dd_total_pct"
  | "prop_dd_tipo"
  | "prop_profit_split"
  | "prop_frecuencia_pago"
  | "prop_riesgo_evaluacion_pct"
  | "prop_riesgo_fondeada_pct"
>;

export type PropFirmAccountPreset = {
  id: PropFirmAccountPresetId;
  name: string;
  targetLabel: string;
  tagline: string;
  values: PropFirmAccountPresetValues;
};

/** Presets orientativos y editables del formulario de /cuentas. */
export const PROP_FIRM_ACCOUNT_PRESETS: readonly PropFirmAccountPreset[] = [
  {
    id: "estandar-2fases",
    name: "Estándar 2 Fases",
    targetLabel: "8%/5%",
    tagline: "2 fases · DD diario 4% · total 8% estático",
    values: {
      prop_fases: 2,
      prop_fase_actual: 1,
      prop_objetivo_f1_pct: 8,
      prop_objetivo_f2_pct: 5,
      prop_dias_minimos: 4,
      prop_dd_diario_pct: 4,
      prop_dd_total_pct: 8,
      prop_dd_tipo: "static",
      prop_profit_split: 0.8,
      prop_frecuencia_pago: "biweekly",
      prop_riesgo_evaluacion_pct: 1.5,
      prop_riesgo_fondeada_pct: 0.75,
    },
  },
  {
    id: "clasico-10-5",
    name: "Clásico",
    targetLabel: "10%/5%",
    tagline: "2 fases · DD diario 5% · total 10% estático",
    values: {
      prop_fases: 2,
      prop_fase_actual: 1,
      prop_objetivo_f1_pct: 10,
      prop_objetivo_f2_pct: 5,
      prop_dias_minimos: 4,
      prop_dd_diario_pct: 5,
      prop_dd_total_pct: 10,
      prop_dd_tipo: "static",
      prop_profit_split: 0.8,
      prop_frecuencia_pago: "monthly",
      prop_riesgo_evaluacion_pct: 1.5,
      prop_riesgo_fondeada_pct: 0.75,
    },
  },
  {
    id: "una-fase-trailing",
    name: "1 Fase",
    targetLabel: "10% Trailing",
    tagline: "1 fase · objetivo 10% · DD total 10% trailing",
    values: {
      prop_fases: 1,
      prop_fase_actual: 1,
      prop_objetivo_f1_pct: 10,
      prop_objetivo_f2_pct: 5,
      prop_dias_minimos: 4,
      prop_dd_diario_pct: 4,
      prop_dd_total_pct: 10,
      prop_dd_tipo: "trailing",
      prop_profit_split: 0.8,
      prop_frecuencia_pago: "biweekly",
      prop_riesgo_evaluacion_pct: 1.5,
      prop_riesgo_fondeada_pct: 0.75,
    },
  },
  {
    id: "fondeada-directa",
    name: "Fondeada Directa",
    targetLabel: "Sin evaluación",
    tagline: "0 fases · la cuenta ya está en etapa Fondeada",
    values: {
      prop_fases: 0,
      prop_fase_actual: 3,
      prop_objetivo_f1_pct: 8,
      prop_objetivo_f2_pct: 5,
      prop_dias_minimos: 3,
      prop_dd_diario_pct: 5,
      prop_dd_total_pct: 10,
      prop_dd_tipo: "static",
      prop_profit_split: 0.8,
      prop_frecuencia_pago: "biweekly",
      prop_riesgo_evaluacion_pct: 1.5,
      prop_riesgo_fondeada_pct: 0.75,
    },
  },
];

export function findPropFirmAccountPreset(
  presetId: string | null | undefined,
): PropFirmAccountPreset | null {
  return PROP_FIRM_ACCOUNT_PRESETS.find((preset) => preset.id === presetId) ?? null;
}

/** Etapas válidas según el número de fases de evaluación configurado. */
export function propFirmStageOptions(
  fases: PropFirmAccountPhaseCount,
): readonly PropFirmAccountStage[] {
  if (fases === 0) return [3];
  if (fases === 1) return [1, 3];
  return [1, 2, 3];
}

/**
 * Al cambiar el número de fases mantiene la etapa actual dentro de las
 * opciones válidas (p. ej. de 2 fases a Directo pasa a Fondeada).
 */
export function reconcilePropFirmStage(
  fases: PropFirmAccountPhaseCount,
  currentStage: PropFirmAccountStage,
): PropFirmAccountStage {
  if (fases === 0) return 3;
  const allowed = propFirmStageOptions(fases);
  if (allowed.includes(currentStage)) return currentStage;
  return currentStage === 3 ? 3 : 1;
}

/* ========================================================================== */
/*  De la configuración del simulador /fondeo a una cuenta real               */
/* ========================================================================== */

export type PropFirmAccountDraft = PropFirmAccountFields & {
  nombre: string;
  capital_base: number;
  riesgo_por_operacion: number;
  interes_compuesto: boolean;
  moneda: string;
  max_daily_dd_pct: number;
  max_total_dd_pct: number;
  tipo_dd_total: "estatico" | "trailing";
  fecha_inicio: string | null;
  es_axi_select: false;
  axi_fase: null;
  axi_multiplicador: 1;
  axi_profit_share: 1;
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Proyecta la configuración del simulador /fondeo sobre el esquema de
 * `portfolios`. La cuenta nueva arranca en Fase 1 (o Fondeada si la
 * configuración es directa). El esquema guarda un único `prop_dias_minimos`:
 * con dos fases se usa el más exigente de los dos para no infravalorar el
 * mínimo. Los DD propios se reflejan también en los campos genéricos de la
 * cuenta para que Salud de Cuenta y los gráficos usen las mismas reglas.
 */
export function buildPropFirmAccountDraft(
  config: PropFirmConfig,
  nombre: string,
): PropFirmAccountDraft {
  const phases: PropFirmAccountPhaseCount =
    config.phases === 0 ? 0 : config.phases === 1 ? 1 : 2;
  const stage: PropFirmAccountStage = phases === 0 ? 3 : 1;
  const capital = round2(Math.max(0.01, Number.isFinite(config.capital) ? config.capital : 10_000));
  const evaluationRiskPct = clamp(
    Number.isFinite(config.evaluationRiskPct) ? config.evaluationRiskPct : 1,
    0.001,
    100,
  );
  const fundedRiskPct = clamp(
    Number.isFinite(config.fundedRiskPct) ? config.fundedRiskPct : evaluationRiskPct,
    0.001,
    100,
  );
  const riskFraction = clamp(
    Math.round((evaluationRiskPct / 100) * 100_000) / 100_000,
    0.00001,
    1,
  );
  const target1 = round2(Math.max(0.01, Number.isFinite(config.phase1TargetPct) ? config.phase1TargetPct : 8));
  const target2 = round2(Math.max(0.01, Number.isFinite(config.phase2TargetPct) ? config.phase2TargetPct : 5));
  const minDays =
    phases === 0
      ? 0
      : phases === 1
        ? Math.max(0, Math.trunc(config.phase1MinDays))
        : Math.max(
            0,
            Math.trunc(Math.max(config.phase1MinDays, config.phase2MinDays)),
          );
  const dailyDd = round2(Math.max(0.01, config.maxDailyLossPct));
  const totalDd = round2(Math.max(0.01, config.maxTotalLossPct));
  const ddTipo: PropFirmAccountDdType =
    config.totalDdType === "trailing" ? "trailing" : "static";
  const profitSplit = clamp(round4(config.profitSplitPct / 100), 0, 1);
  const frecuencia: PropFirmAccountPayoutFrequency =
    config.payoutFrequency === "mensual"
      ? "monthly"
      : config.payoutFrequency === "a-demanda"
        ? "ondemand"
        : "biweekly";
  const fee = round2(Math.max(0, Number.isFinite(config.feeRefund) ? config.feeRefund : 0));
  const cleanName = nombre.trim().slice(0, 80) || "Cuenta de Fondeo CFD";

  return {
    nombre: cleanName,
    capital_base: capital,
    riesgo_por_operacion: riskFraction,
    interes_compuesto: Boolean(config.compounding),
    moneda: "USD",
    max_daily_dd_pct: dailyDd,
    max_total_dd_pct: totalDd,
    tipo_dd_total: ddTipo === "trailing" ? "trailing" : "estatico",
    fecha_inicio: config.startDate,
    es_axi_select: false,
    axi_fase: null,
    axi_multiplicador: 1,
    axi_profit_share: 1,
    es_prop_firm: true,
    prop_fases: phases,
    prop_fase_actual: stage,
    prop_objetivo_f1_pct: target1,
    prop_objetivo_f2_pct: target2,
    prop_dias_minimos: minDays,
    prop_dd_diario_pct: dailyDd,
    prop_dd_total_pct: totalDd,
    prop_dd_tipo: ddTipo,
    prop_profit_split: profitSplit,
    prop_frecuencia_pago: frecuencia,
    prop_fee_monto: fee,
    prop_riesgo_evaluacion_pct: round3(evaluationRiskPct),
    prop_riesgo_fondeada_pct: round3(fundedRiskPct),
  };
}

/* ========================================================================== */
/*  Seguimiento en vivo: Panel e Informes                                     */
/* ========================================================================== */

/** Subconjunto estructural de `TradingAnalytics` que necesita el seguimiento. */
export type PropFirmLiveSnapshot = {
  meta: { capitalBase: number; currency: string };
  daily: { series: ReadonlyArray<{ date: string }> };
  accountHealth: {
    asOfDate: string;
    currentEquityUsd: number;
    daily: {
      startEquityUsd: number;
      currentEquityUsd: number;
      maxDrawdownPct: number | null;
    };
    total: { peakEquityUsd: number };
  };
};

export type PropFirmDdMeter = {
  limitPct: number;
  /** Referencia sobre la que se calcula el límite: equity de apertura o máximo/capital. */
  referenceEquityUsd: number;
  limitUsd: number;
  /** Nivel de equity en el que se toca el límite. */
  limitEquityUsd: number;
  remainingUsd: number;
  /** Margen restante como % del límite (0–100, para la barra). */
  remainingPctOfLimit: number;
  drawdownPct: number;
  breached: boolean;
};

export type PropFirmLiveProgress = {
  settings: PropFirmAccountSettings;
  stage: PropFirmAccountStage;
  isFunded: boolean;
  badgeLabel: string;
  currency: string;
  capitalBase: number;
  currentEquityUsd: number;
  /** Ganancia acumulada de la etapa (equity actual − capital base). */
  profitUsd: number;
  profitPct: number;
  /** Objetivo (%) y $ de la fase actual; null ya fondeada. */
  targetPct: number | null;
  targetUsd: number | null;
  /** Progreso hacia el objetivo, acotado 0–100 para la barra. */
  progressPct: number | null;
  /** Progreso sin acotar (puede superar 100 o ser negativo). */
  progressRawPct: number | null;
  /** Riesgo por operación vigente en la etapa (puntos porcentuales). */
  riskPct: number;
  /** Días operativos con trades hasta la fecha de salud. */
  tradingDays: number;
  minTradingDays: number;
  daysMet: boolean;
  dailyDd: PropFirmDdMeter;
  totalDd: PropFirmDdMeter;
  /** Solo en etapa Fondeada: ganancia positiva × Profit Split. */
  netWithdrawableUsd: number | null;
};

function buildDdMeter(
  limitPct: number,
  referenceEquityUsd: number,
  drawdownPct: number,
  currentEquityUsd: number,
): PropFirmDdMeter {
  const reference = Math.max(0, referenceEquityUsd);
  const limitUsd = reference > 0 ? (reference * limitPct) / 100 : 0;
  const limitEquityUsd = reference - limitUsd;
  const remainingUsd = limitUsd > 0 ? Math.max(0, currentEquityUsd - limitEquityUsd) : 0;
  const remainingPctOfLimit =
    limitUsd > 0 ? clamp((remainingUsd / limitUsd) * 100, 0, 100) : 0;
  const usedPct = Math.max(0, Number.isFinite(drawdownPct) ? drawdownPct : 0);
  const breached =
    limitUsd > 0 &&
    (usedPct >= limitPct - 1e-9 || currentEquityUsd <= limitEquityUsd + 1e-9);
  return {
    limitPct,
    referenceEquityUsd: reference,
    limitUsd,
    limitEquityUsd,
    remainingUsd,
    remainingPctOfLimit,
    drawdownPct: usedPct,
    breached,
  };
}

/**
 * Métricas en vivo de la cuenta Prop Firm activa a partir del motor
 * estadístico real. El progreso de la etapa se mide desde la fecha de inicio
 * operativa de la cuenta: equity actual − capital base frente al objetivo %.
 * Los DD restantes se calculan con los campos prop_* (diario sobre el equity
 * de apertura del día; total estático sobre capital o trailing sobre máximo).
 * Devuelve null si la cuenta no es Prop Firm.
 */
export function buildPropFirmLiveProgress(
  portfolio: unknown,
  snapshot: Pick<PropFirmLiveSnapshot, "meta" | "daily" | "accountHealth">,
  options?: { riskPct?: number },
): PropFirmLiveProgress | null {
  const settings = resolvePropFirmAccountSettings(portfolio);
  if (!settings.activa) return null;
  const riskPct =
    options?.riskPct !== undefined &&
    Number.isFinite(options.riskPct) &&
    options.riskPct > 0
      ? options.riskPct
      : propFirmEffectiveRiskPct(settings);

  const capitalBase = Math.max(0, snapshot.meta.capitalBase || 0);
  const currency = snapshot.meta.currency || "USD";
  const health = snapshot.accountHealth;
  const currentEquity = Number.isFinite(health.currentEquityUsd)
    ? health.currentEquityUsd
    : 0;
  const profitUsd = currentEquity - capitalBase;
  const profitPct = capitalBase > 0 ? (profitUsd / capitalBase) * 100 : 0;
  const stage = settings.faseActual;
  const isFunded = stage === 3;
  const targetPct = propFirmObjectivePct(settings);
  const targetUsd = targetPct !== null ? (capitalBase * targetPct) / 100 : null;
  const progressRawPct =
    targetUsd !== null && targetUsd > 0 ? (profitUsd / targetUsd) * 100 : null;
  const progressPct = progressRawPct === null ? null : clamp(progressRawPct, 0, 100);

  const days = new Set<string>();
  for (const point of snapshot.daily.series) {
    if (point.date <= health.asOfDate) days.add(point.date);
  }
  const tradingDays = days.size;
  const daysMet = isFunded ? true : tradingDays >= settings.diasMinimos;

  const dailyReference = health.daily.startEquityUsd;
  const dailyDd = buildDdMeter(
    settings.ddDiarioPct,
    dailyReference,
    health.daily.maxDrawdownPct ?? 0,
    currentEquity,
  );

  const totalReference =
    settings.ddTipo === "trailing"
      ? Math.max(capitalBase, health.total.peakEquityUsd || 0)
      : capitalBase;
  const totalDrawdownPct =
    totalReference > 0
      ? Math.max(0, ((totalReference - currentEquity) / totalReference) * 100)
      : 0;
  const totalDd = buildDdMeter(
    settings.ddTotalPct,
    totalReference,
    totalDrawdownPct,
    currentEquity,
  );

  return {
    settings,
    stage,
    isFunded,
    badgeLabel: propFirmBadgeLabel(settings, riskPct),
    currency,
    capitalBase,
    currentEquityUsd: currentEquity,
    profitUsd,
    profitPct,
    targetPct,
    targetUsd,
    progressPct,
    progressRawPct,
    riskPct,
    tradingDays,
    minTradingDays: settings.diasMinimos,
    daysMet,
    dailyDd,
    totalDd,
    netWithdrawableUsd: isFunded
      ? Math.max(0, profitUsd) * settings.profitSplit
      : null,
  };
}

export type PropFirmReportSummary = {
  badgeLabel: string;
  isFunded: true;
  profitSplit: number;
  /** PnL del período del informe (puede ser negativo). */
  pnlUsd: number;
  /** Solo ganancia positiva × Profit Split; nunca negativo. */
  netWithdrawableUsd: number;
  payoutFrequency: PropFirmAccountPayoutFrequency;
  feeMonto: number;
};

/**
 * Resumen Prop Firm para un informe de período: solo aparece cuando la cuenta
 * está en etapa Fondeada. La Ganancia Neta Retirable usa la ganancia positiva
 * del período × Profit Split (si el período es negativo, es $0).
 */
export function buildPropFirmReportSummary(
  portfolio: unknown,
  pnlUsd: number,
): PropFirmReportSummary | null {
  const settings = resolvePropFirmAccountSettings(portfolio);
  if (!settings.activa || settings.faseActual !== 3) return null;
  const pnl = Number.isFinite(pnlUsd) ? pnlUsd : 0;
  return {
    badgeLabel: propFirmBadgeLabel(settings),
    isFunded: true,
    profitSplit: settings.profitSplit,
    pnlUsd: pnl,
    netWithdrawableUsd: Math.max(0, pnl) * settings.profitSplit,
    payoutFrequency: settings.frecuenciaPago,
    feeMonto: settings.feeMonto,
  };
}
