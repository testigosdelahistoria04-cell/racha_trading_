import {
  DEFAULT_SESSION_LABEL,
  MAX_SESSION_LABEL_LENGTH,
  type SystemAsset,
} from "@/types/trading";

export const SESSION_LABEL_PRESETS = [
  DEFAULT_SESSION_LABEL,
  "Noche (Asia)",
  "Día (Europa/NY)",
  "Apertura",
  "Noche",
  "Día",
] as const;

/** Normaliza la etiqueta antes de compararla o enviarla a Supabase. */
export function normalizeSessionLabel(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ");
}

export function sessionLabelError(value: string | null | undefined): string | null {
  const clean = normalizeSessionLabel(value);
  if (!clean) return "Escribe una etiqueta de sesión o deja «Única».";
  if (clean.length > MAX_SESSION_LABEL_LENGTH) {
    return `La etiqueta de sesión admite como máximo ${MAX_SESSION_LABEL_LENGTH} caracteres.`;
  }
  return null;
}

/** Texto corto para distinguir el horario operativo en tarjetas y chips. */
export function sessionOffsetLabel(offset: number | null | undefined): string {
  return Number(offset) === 1 ? "Día siguiente (+1d)" : "Mismo día (0d)";
}

export function sessionOffsetShortLabel(offset: number | null | undefined): string {
  return Number(offset) === 1 ? "+1 día" : "Mismo día";
}

export function hasMultipleSessionsForAsset(
  configured: Pick<SystemAsset, "id" | "system_id" | "asset_id">,
  allSystemAssets: readonly Pick<SystemAsset, "id" | "system_id" | "asset_id">[],
): boolean {
  return (
    allSystemAssets.filter(
      (candidate) =>
        candidate.id !== configured.id &&
        candidate.system_id === configured.system_id &&
        candidate.asset_id === configured.asset_id,
    ).length > 0
  );
}

/**
 * En listas de cuenta y chips solo añadimos sufijo cuando aporta información:
 * el activo tiene más de una sesión en el sistema o usa una etiqueta distinta
 * de «Única». El panel de configuración siempre puede mostrar la etiqueta.
 */
export function shouldShowSessionLabel(
  configured: Pick<SystemAsset, "id" | "system_id" | "asset_id" | "sesion">,
  allSystemAssets: readonly Pick<SystemAsset, "id" | "system_id" | "asset_id">[],
): boolean {
  return (
    normalizeSessionLabel(configured.sesion) !== DEFAULT_SESSION_LABEL ||
    hasMultipleSessionsForAsset(configured, allSystemAssets)
  );
}

export function formatAssetSessionLabel(
  symbol: string,
  sesion: string | null | undefined,
  includeSession = true,
): string {
  const session = normalizeSessionLabel(sesion) || DEFAULT_SESSION_LABEL;
  return includeSession ? `${symbol} · ${session}` : symbol;
}

/** En filas de operaciones, «Única» no ensucia el nombre; una sesión real sí. */
export function formatTradeSessionLabel(
  symbol: string,
  sesion: string | null | undefined,
): string {
  const session = normalizeSessionLabel(sesion);
  return session && session !== DEFAULT_SESSION_LABEL
    ? `${symbol} · ${session}`
    : symbol;
}
