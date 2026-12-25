/**
 * Preferencia de tema de Racha. Módulo puro (sin React ni DOM) para poder
 * compartir constantes entre el layout del servidor, el ThemeProvider cliente
 * y las pruebas.
 */

export const THEME_STORAGE_KEY = "racha-theme";
export const THEME_ATTRIBUTE = "data-theme";
export const THEME_META_NAME = "theme-color";
export const STATUS_BAR_META_NAME = "apple-mobile-web-app-status-bar-style";
export const SYSTEM_DARK_QUERY = "(prefers-color-scheme: dark)";

export type ThemePreference = "dark" | "light" | "system";
export type ResolvedTheme = "dark" | "light";

export const THEME_PREFERENCES: readonly ThemePreference[] = ["dark", "light", "system"];

/** Oscuro por defecto: es la identidad original de Racha. */
export const DEFAULT_THEME: ThemePreference = "dark";

/**
 * Color de la barra de estado / chrome de la PWA. Debe coincidir con
 * `--racha-bg` de cada tema en globals.css para que no haya saltos visibles.
 * El script inline y el ThemeProvider actualizan <meta name="theme-color">.
 */
export const THEME_COLORS: Record<ResolvedTheme, string> = {
  dark: "#050806",
  light: "#f2f5f0",
};

/**
 * En iOS, una PWA instalada pinta los iconos de la barra de estado según este
 * meta. "default" usa texto oscuro (correcto sobre fondo claro) y
 * "black-translucent" deja el texto blanco sobre el fondo oscuro.
 */
export const THEME_STATUS_BAR_STYLES: Record<ResolvedTheme, string> = {
  dark: "black-translucent",
  light: "default",
};

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === "dark" || value === "light" || value === "system";
}

/** Valor guardado → preferencia válida. Cualquier basura cae al oscuro por defecto. */
export function parseThemePreference(value: string | null | undefined): ThemePreference {
  return isThemePreference(value) ? value : DEFAULT_THEME;
}

/** Preferencia + sistema operativo → tema realmente pintado. */
export function resolveTheme(preference: ThemePreference, prefersDark: boolean): ResolvedTheme {
  if (preference === "system") return prefersDark ? "dark" : "light";
  return preference;
}

export function themeColorFor(resolved: ResolvedTheme): string {
  return THEME_COLORS[resolved];
}

/**
 * Script bloqueante que se inyecta en el <head> del layout raíz. Se ejecuta
 * antes de la primera pintura para dejar el <html> con el tema resuelto, el
 * color-scheme nativo y el <meta name="theme-color"> correctos. Sin él, una
 * recarga en modo claro pintaría primero el fondo oscuro por defecto.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var k=${JSON.stringify(THEME_STORAGE_KEY)};var d=document.documentElement;var p=null;try{p=window.localStorage.getItem(k)}catch(e){}p=p==="light"||p==="dark"||p==="system"?p:${JSON.stringify(DEFAULT_THEME)};var m=typeof window.matchMedia==="function"&&window.matchMedia(${JSON.stringify(SYSTEM_DARK_QUERY)}).matches;var r=p==="system"?(m?"dark":"light"):p;d.setAttribute(${JSON.stringify(THEME_ATTRIBUTE)},r);d.style.colorScheme=r;var metas=[["${THEME_META_NAME}",r==="light"?${JSON.stringify(THEME_COLORS.light)}:${JSON.stringify(THEME_COLORS.dark)}],["${STATUS_BAR_META_NAME}",r==="light"?${JSON.stringify(THEME_STATUS_BAR_STYLES.light)}:${JSON.stringify(THEME_STATUS_BAR_STYLES.dark)}]];for(var i=0;i<metas.length;i++){var n=metas[i][0],v=metas[i][1],l=document.querySelectorAll('meta[name="'+n+'"]');if(!l.length){var t=document.createElement("meta");t.setAttribute("name",n);document.head.appendChild(t);t.setAttribute("content",v)}else{for(var j=0;j<l.length;j++)l[j].setAttribute("content",v)}}}catch(e){}})();`;
