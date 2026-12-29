import { monthLabelEs } from "./calendar";
import { REPORT_MAX_EXPORT_PIXEL_RATIO } from "./reportInfographicCanvas";

/**
 * El visor mensual pinta siempre a la máxima resolución soportada (3×):
 * 1600 × 900 px lógicos → canvas real de 4800 × 2700 px.
 */
export const REPORT_LIGHTBOX_PIXEL_RATIO = REPORT_MAX_EXPORT_PIXEL_RATIO;

/** Zoom de inspección (doble clic / doble toque) del visor mensual. */
export const REPORT_LIGHTBOX_ZOOM = 1.6;

/**
 * Etiqueta del mes para el indicador del visor: «Diciembre 2026».
 * Acepta el anchor normalizado del informe mensual (`YYYY-MM-01`) o `YYYY-MM`.
 */
export function reportLightboxMonthLabel(anchorDate: string): string {
  return monthLabelEs(anchorDate.slice(0, 7));
}
