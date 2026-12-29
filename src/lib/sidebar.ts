/** Ancho de la barra lateral de escritorio en sus dos estados. */
export const SIDEBAR_EXPANDED_WIDTH_PX = 254;
export const SIDEBAR_COLLAPSED_WIDTH_PX = 72;

/** Debe coincidir con el breakpoint `lg` de Tailwind (1024 px). */
export const DESKTOP_SIDEBAR_MEDIA_QUERY = "(min-width: 1024px)";

export type SidebarReportPeriod = "daily" | "weekly" | "monthly" | null;

/**
 * Regla única del colapso automático de /informes:
 *   · En escritorio, Mensual usa el rail compacto y Diario/Semanal lo restauran.
 *   · En móvil devuelve null para no tocar el estado (la navegación no cambia).
 */
export function sidebarCollapsedForReportPeriod(
  period: SidebarReportPeriod,
  isDesktop: boolean,
): boolean | null {
  if (!isDesktop || period === null) return null;
  return period === "monthly";
}

/** True para /informes y cualquier subruta suya. */
export function isReportsPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return pathname === "/informes" || pathname.startsWith("/informes/");
}

/**
 * Al abandonar /informes se restaura siempre el ancho completo de la barra,
 * aunque el usuario la hubiera colapsado manualmente durante su visita.
 */
export function shouldRestoreSidebarOnNavigation(
  previousPathname: string | null | undefined,
  nextPathname: string | null | undefined,
): boolean {
  return isReportsPath(previousPathname) && !isReportsPath(nextPathname);
}

/** Ancho en píxeles del rail para pruebas de geometría. */
export function sidebarWidthFor(collapsed: boolean): number {
  return collapsed ? SIDEBAR_COLLAPSED_WIDTH_PX : SIDEBAR_EXPANDED_WIDTH_PX;
}
