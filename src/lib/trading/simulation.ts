/**
 * Utilidades puras del simulador en vivo de riesgo por operación.
 *
 * En la base de datos `riesgo_por_operacion` es una fracción (0.01 = 1 %),
 * mientras que la interfaz trabaja en puntos porcentuales (1 = 1 %). Estas
 * funciones centralizan la conversión y validación para que el Panel, Análisis
 * y el proveedor del workspace hablen siempre en la misma unidad.
 */

/** Mínimo positivo admitido por `portfolios.riesgo_por_operacion numeric(6,5)`. */
export const MIN_RISK_PERCENT = 0.001;
export const MAX_RISK_PERCENT = 100;
export const RISK_PRESETS_PERCENT = [0.5, 1, 1.5, 2] as const;

export function riskFractionToPercent(fraction: number): number {
  if (!Number.isFinite(fraction)) return 0;
  return Math.round(fraction * 100 * 1000) / 1000;
}

/** Decimales visibles del porcentaje: 0,05 % → 3 decimales; 0,5 % → 2. */
export function riskPercentDecimals(percent: number): number {
  return Number.isFinite(percent) && percent > 0 && percent < 0.1 ? 3 : 2;
}

export function riskPercentToFraction(percent: number): number {
  if (!Number.isFinite(percent)) return 0;
  // numeric(6,5): como máximo cinco decimales en la fracción.
  return Math.round((percent / 100) * 100_000) / 100_000;
}

export function isValidRiskPercent(percent: number): boolean {
  return (
    Number.isFinite(percent) &&
    percent >= MIN_RISK_PERCENT &&
    percent <= MAX_RISK_PERCENT
  );
}

/** Acepta coma o punto decimal. Devuelve null si el texto no es un número. */
export function parseRiskPercentInput(raw: string): number | null {
  const normalized = raw.trim().replace(",", ".");
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Texto editable sin ceros a la derecha (1 → "1", 0.5 → "0.5"). */
export function riskPercentInputValue(percent: number): string {
  if (!Number.isFinite(percent)) return "";
  return String(Math.round(percent * 1000) / 1000);
}
