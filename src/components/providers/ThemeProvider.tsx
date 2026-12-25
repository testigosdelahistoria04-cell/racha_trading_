"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_THEME,
  STATUS_BAR_META_NAME,
  SYSTEM_DARK_QUERY,
  THEME_ATTRIBUTE,
  THEME_COLORS,
  THEME_META_NAME,
  THEME_STATUS_BAR_STYLES,
  THEME_STORAGE_KEY,
  isThemePreference,
  parseThemePreference,
  resolveTheme,
  type ResolvedTheme,
  type ThemePreference,
} from "@/lib/theme";

type ThemeContextValue = {
  /** Preferencia elegida: oscuro, claro o automático (sistema). */
  theme: ThemePreference;
  /** Tema efectivo que se está pintando en este momento. */
  resolvedTheme: ResolvedTheme;
  /** Ya se leyó localStorage y el tema del sistema. */
  mounted: boolean;
  setTheme: (theme: ThemePreference) => void;
  /** Alterna Día / Noche partiendo del tema que se ve ahora. */
  toggleTheme: () => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readStoredPreference(): ThemePreference {
  try {
    return parseThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

function systemPrefersDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return window.matchMedia(SYSTEM_DARK_QUERY).matches;
}

/** Mantiene <html data-theme>, color-scheme y <meta name="theme-color"> en sincronía. */
export function applyResolvedTheme(resolved: ResolvedTheme): void {
  if (typeof document === "undefined") return;

  const root = document.documentElement;
  root.setAttribute(THEME_ATTRIBUTE, resolved);
  root.style.colorScheme = resolved;

  const metas: Array<[name: string, content: string]> = [
    [THEME_META_NAME, THEME_COLORS[resolved]],
    [STATUS_BAR_META_NAME, THEME_STATUS_BAR_STYLES[resolved]],
  ];

  for (const [name, content] of metas) {
    // Next gestiona estos metas; actualizamos todos los que existan (por si el
    // navegador conserva alguno extra) y solo creamos uno si no hay ninguno.
    const existing = document.querySelectorAll<HTMLMetaElement>(`meta[name="${name}"]`);
    if (existing.length === 0) {
      const meta = document.createElement("meta");
      meta.setAttribute("name", name);
      meta.setAttribute("content", content);
      document.head.appendChild(meta);
      continue;
    }
    existing.forEach((meta, index) => {
      if (index > 0) {
        // Si alguna vez quedara una copia antigua, solo conservamos la primera.
        meta.remove();
        return;
      }
      meta.setAttribute("content", content);
    });
  }
}

/**
 * Proveedor de tema de toda la app (incluido /login). La preferencia vive en
 * localStorage (`racha-theme`) y el script inline del layout raíz la aplica
 * antes de la primera pintura para evitar el flash blanco. Este provider toma
 * el relevo tras la hidratación: cambios en vivo, cambios del sistema y
 * sincronización entre pestañas.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>(DEFAULT_THEME);
  const [prefersDark, setPrefersDark] = useState(true);
  const [mounted, setMounted] = useState(false);

  // El estado inicial (oscuro) coincide con el HTML del servidor y con el
  // script inline; la preferencia real se lee después de montar.
  useEffect(() => {
    setThemeState(readStoredPreference());
    setPrefersDark(systemPrefersDark());
    setMounted(true);

    const media = window.matchMedia(SYSTEM_DARK_QUERY);
    const handleMedia = (event: MediaQueryListEvent) => setPrefersDark(event.matches);
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === THEME_STORAGE_KEY) {
        setThemeState(parseThemePreference(event.newValue));
      }
    };

    media.addEventListener("change", handleMedia);
    window.addEventListener("storage", handleStorage);
    return () => {
      media.removeEventListener("change", handleMedia);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const resolvedTheme = resolveTheme(theme, prefersDark);

  // No tocar el DOM hasta conocer la preferencia guardada: el script inline ya
  // pintó el tema correcto y sobrescribirlo aquí causaría un parpadeo.
  useEffect(() => {
    if (!mounted) return;
    applyResolvedTheme(resolvedTheme);
  }, [mounted, resolvedTheme]);

  const setTheme = useCallback((next: ThemePreference) => {
    if (!isThemePreference(next)) return;
    setThemeState(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Sin almacenamiento (modo privado estricto) el tema sigue funcionando en memoria.
    }
    // Aplicar de inmediato evita esperar al efecto y suaviza el cambio visual.
    applyResolvedTheme(resolveTheme(next, systemPrefersDark()));
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(resolvedTheme === "dark" ? "light" : "dark");
  }, [resolvedTheme, setTheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, resolvedTheme, mounted, setTheme, toggleTheme }),
    [theme, resolvedTheme, mounted, setTheme, toggleTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme debe usarse dentro de ThemeProvider.");
  }
  return context;
}
