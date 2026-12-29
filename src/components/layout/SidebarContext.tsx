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
import { DESKTOP_SIDEBAR_MEDIA_QUERY } from "@/lib/sidebar";

type SidebarContextValue = {
  /** True cuando la barra de escritorio está en su tira compacta de iconos. */
  collapsed: boolean;
  /** True en viewports de escritorio (>= 1024 px). En móvil no se colapsa nada. */
  isDesktop: boolean;
  setCollapsed: (collapsed: boolean) => void;
  toggleCollapsed: () => void;
};

const SidebarContext = createContext<SidebarContextValue | null>(null);

/**
 * Estado ligero compartido entre AppShell (dueño del rail) y las vistas que
 * necesitan pedirle el modo compacto, como /informes en período Mensual.
 */
export function SidebarProvider({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsedState] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);

  useEffect(() => {
    const media = window.matchMedia(DESKTOP_SIDEBAR_MEDIA_QUERY);
    const sync = () => {
      setIsDesktop(media.matches);
      // En móvil la barra lateral no existe: nunca dejamos un colapso activo.
      if (!media.matches) setCollapsedState(false);
    };
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  const setCollapsed = useCallback((next: boolean) => setCollapsedState(next), []);
  const toggleCollapsed = useCallback(
    () => setCollapsedState((current) => !current),
    [],
  );

  const value = useMemo(
    () => ({ collapsed, isDesktop, setCollapsed, toggleCollapsed }),
    [collapsed, isDesktop, setCollapsed, toggleCollapsed],
  );

  return <SidebarContext.Provider value={value}>{children}</SidebarContext.Provider>;
}

export function useSidebar(): SidebarContextValue {
  const context = useContext(SidebarContext);
  if (!context) {
    throw new Error("useSidebar debe usarse dentro de SidebarProvider (AppShell).");
  }
  return context;
}
