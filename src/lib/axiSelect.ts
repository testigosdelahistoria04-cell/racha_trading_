import type { Portfolio } from "@/types/trading";

/**
 * RACHA · AXI SELECT
 * ============================================================================
 * Funciones puras para el programa Axi Select. La cuenta que opera el usuario
 * es la cuenta base; su rendimiento se proyecta a la cuenta de asignación con
 * un multiplicador y el Profit Share define qué parte de la ganancia neta es
 * retirable.
 *
 * Regla clave: el Profit Share solo aplica sobre ganancias netas positivas.
 * Si el período termina en negativo, las pérdidas se quedan en la cuenta base
 * y la ganancia neta retirable es $0. El PnL de asignación se muestra como
 * referencia simulada (PnL base × multiplicador) para que la proyección sea
 * transparente, pero nunca se convierte en un retiro negativo.
 *
 * Todas las cifras se expresan en la moneda de la cuenta base. Igual que el
 * resto de Racha, los importes se formatean con la convención es-CO.
 */

export const AXI_SELECT_CUSTOM_PHASE = "Personalizada";
const AXI_LOCALE = "es-CO";

export type AxiSelectPhasePreset = {
  id: string;
  label: string;
  multiplicador: number;
  /** Fracción 0–1: 0,5 = 50 %. */
  profitShare: number;
};

/**
 * Fases rápidas del selector. El usuario puede editar los valores después:
 * en cuanto lo hace, la fase pasa a «Personalizada» para no etiquetar mal una
 * configuración distinta de la del programa.
 */
export const AXI_SELECT_PHASES: readonly AxiSelectPhasePreset[] = [
  { id: "Seed", label: "Seed (10x · 40%)", multiplicador: 10, profitShare: 0.4 },
  { id: "Incubation", label: "Incubation (10x · 40%)", multiplicador: 10, profitShare: 0.4 },
  { id: "Acceleration", label: "Acceleration (25x · 50%)", multiplicador: 25, profitShare: 0.5 },
  { id: "Pro", label: "Pro (40x · 60%)", multiplicador: 40, profitShare: 0.6 },
  { id: "Pro 500", label: "Pro 500 (50x · 70%)", multiplicador: 50, profitShare: 0.7 },
  { id: "Pro M", label: "Pro M (100x · 80%)", multiplicador: 100, profitShare: 0.8 },
];

export type AxiSelectFields = Partial<
  Pick<Portfolio, "es_axi_select" | "axi_fase" | "axi_multiplicador" | "axi_profit_share">
>;

export type AxiSelectSettings = {
  activa: boolean;
  fase: string | null;
  multiplicador: number;
  /** Fracción 0–1. */
  profitShare: number;
};

/**
 * Proyección lista para pintar. `pnlAsignacion` es PnL base × multiplicador
 * (puede ser negativo como referencia simulada); `gananciaNetaRetirable`
 * nunca es negativa: solo se acredita Profit Share sobre ganancias positivas.
 */
export type AxiSelectProjection = {
  fase: string;
  multiplicador: number;
  profitShare: number;
  badgeLabel: string;
  basePnlUsd: number;
  capitalAsignacion: number;
  pnlAsignacion: number;
  gananciaNetaRetirable: number;
  esNegativo: boolean;
};

function numericField(value: unknown, fallback: number): number {
  if (value === null || value === undefined || value === "") return fallback;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function compactNumber(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  try {
    return new Intl.NumberFormat(AXI_LOCALE, { maximumFractionDigits: 2 }).format(safe);
  } catch {
    return String(safe);
  }
}

/** 25 → «25x» · 12,5 → «12,5x». */
export function formatAxiMultiplier(multiplicador: number): string {
  const safe = Number.isFinite(multiplicador) && multiplicador > 0 ? multiplicador : 1;
  return `${compactNumber(safe)}x`;
}

/** 0,5 → «50%» · 0,3333 → «33,33%». */
export function formatAxiProfitShare(profitShare: number): string {
  const safe = Number.isFinite(profitShare)
    ? Math.min(1, Math.max(0, profitShare))
    : 1;
  return `${compactNumber(safe * 100)}%`;
}

/** Normaliza los campos que llegan de Supabase o de un formulario. */
export function resolveAxiSelectSettings(
  portfolio: AxiSelectFields | null | undefined,
): AxiSelectSettings {
  if (!portfolio) {
    return { activa: false, fase: null, multiplicador: 1, profitShare: 1 };
  }
  const rawMultiplier = numericField(portfolio.axi_multiplicador, 1);
  const rawShare = numericField(portfolio.axi_profit_share, 1);
  const rawPhase = typeof portfolio.axi_fase === "string" ? portfolio.axi_fase.trim() : "";
  return {
    activa: Boolean(portfolio.es_axi_select),
    fase: rawPhase || null,
    multiplicador: rawMultiplier > 0 ? rawMultiplier : 1,
    profitShare: Math.min(1, Math.max(0, rawShare)),
  };
}

export function findAxiSelectPhasePreset(
  phase: string | null | undefined,
): AxiSelectPhasePreset | null {
  const normalized = typeof phase === "string" ? phase.trim().toLowerCase() : "";
  if (!normalized || normalized === AXI_SELECT_CUSTOM_PHASE.toLowerCase()) return null;
  return (
    AXI_SELECT_PHASES.find((preset) => preset.id.toLowerCase() === normalized) ?? null
  );
}

/** «Axi Select · Fase Acceleration (25x · 50%)». */
export function axiSelectBadgeLabel(
  settings: Pick<AxiSelectSettings, "fase" | "multiplicador" | "profitShare">,
): string {
  const phase = settings.fase?.trim() || AXI_SELECT_CUSTOM_PHASE;
  return `Axi Select · Fase ${phase} (${formatAxiMultiplier(settings.multiplicador)} · ${formatAxiProfitShare(settings.profitShare)})`;
}

/**
 * Construye la proyección Axi Select. Devuelve null si la cuenta no pertenece
 * al programa. `capitalBase` es el capital de la cuenta base (no el equity
 * final) y `basePnlUsd` es el PnL del período que se quiere proyectar.
 */
export function buildAxiSelectProjection(
  settings: AxiSelectSettings,
  input: { capitalBase: number; basePnlUsd: number },
): AxiSelectProjection | null {
  if (!settings.activa) return null;

  const capitalBase = Math.max(
    0,
    Number.isFinite(input.capitalBase) ? input.capitalBase : 0,
  );
  const basePnlUsd = Number.isFinite(input.basePnlUsd) ? input.basePnlUsd : 0;
  const multiplicador = settings.multiplicador > 0 ? settings.multiplicador : 1;
  const profitShare = Math.min(1, Math.max(0, settings.profitShare));
  const fase = settings.fase?.trim() || AXI_SELECT_CUSTOM_PHASE;

  const capitalAsignacion = capitalBase * multiplicador;
  const pnlAsignacion = basePnlUsd * multiplicador;
  const gananciaNetaRetirable = Math.max(0, pnlAsignacion * profitShare);

  return {
    fase,
    multiplicador,
    profitShare,
    badgeLabel: axiSelectBadgeLabel({ fase, multiplicador, profitShare }),
    basePnlUsd,
    capitalAsignacion,
    pnlAsignacion,
    gananciaNetaRetirable,
    esNegativo: basePnlUsd < 0,
  };
}

/** Atajo para construir la proyección directo desde una cuenta. */
export function buildAxiSelectProjectionForPortfolio(
  portfolio: AxiSelectFields,
  input: { capitalBase: number; basePnlUsd: number },
): AxiSelectProjection | null {
  return buildAxiSelectProjection(resolveAxiSelectSettings(portfolio), input);
}

/** Ejemplo didáctico del formulario: $10 ganados → asignación → neto. */
export function axiSelectExample(baseGain: number, multiplicador: number, profitShare: number): {
  base: number;
  asignacion: number;
  neto: number;
} {
  const base = Number.isFinite(baseGain) ? baseGain : 10;
  const multiplier = Number.isFinite(multiplicador) && multiplicador > 0 ? multiplicador : 0;
  const share = Number.isFinite(profitShare)
    ? Math.min(1, Math.max(0, profitShare))
    : 0;
  const asignacion = base * multiplier;
  return { base, asignacion, neto: Math.max(0, asignacion * share) };
}
