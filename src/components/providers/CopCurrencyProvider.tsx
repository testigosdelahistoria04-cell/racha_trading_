"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  COP_CURRENCY_STORAGE_KEY,
  DEFAULT_COP_CURRENCY_SETTINGS,
  fetchLiveUsdCopRate,
  isValidCopTrm,
  normalizeCopTrm,
  parseCopCurrencySettings,
  serializeCopCurrencySettings,
  type CopCurrencySettings,
} from "@/lib/currencyCop";

type CopCurrencyContextValue = {
  settings: CopCurrencySettings;
  enabled: boolean;
  trm: number;
  updatedAt: string | null;
  /** Ya se leyó localStorage (evita escribir los valores por defecto encima). */
  mounted: boolean;
  refreshing: boolean;
  setEnabled: (enabled: boolean) => void;
  /** Guarda una TRM manual válida y actualiza la fecha de última edición. */
  setTrm: (value: number | string) => void;
  /** Consulta la TRM en línea; devuelve la tasa nueva o null si falló. */
  refreshRate: () => Promise<number | null>;
};

const CopCurrencyContext = createContext<CopCurrencyContextValue | null>(null);

/**
 * Preferencia de conversión a COP compartida por /ajustes, /informes, la
 * infografía PNG y el Reporte Ejecutivo PDF. Vive en localStorage
 * (`racha-cop-currency-v1`) y se sincroniza entre pestañas con el evento
 * `storage`; Supabase no interviene.
 */
export function CopCurrencyProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<CopCurrencySettings>({
    ...DEFAULT_COP_CURRENCY_SETTINGS,
  });
  const [mounted, setMounted] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const refreshingRef = useRef(false);

  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(COP_CURRENCY_STORAGE_KEY);
    } catch {
      // Sin localStorage (modo privado estricto) la preferencia sigue en memoria.
    }
    setSettings(parseCopCurrencySettings(stored));
    setMounted(true);

    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === COP_CURRENCY_STORAGE_KEY) {
        setSettings(parseCopCurrencySettings(event.newValue));
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    try {
      window.localStorage.setItem(
        COP_CURRENCY_STORAGE_KEY,
        serializeCopCurrencySettings(settings),
      );
    } catch {
      // El cambio sigue funcionando en memoria aunque el almacenamiento falle.
    }
  }, [mounted, settings]);

  const setEnabled = useCallback((enabled: boolean) => {
    setSettings((previous) =>
      previous.enabled === enabled ? previous : { ...previous, enabled },
    );
  }, []);

  const setTrm = useCallback((value: number | string) => {
    const numeric =
      typeof value === "number" ? value : Number(String(value).trim().replace(",", "."));
    if (!isValidCopTrm(numeric)) return;
    const trm = normalizeCopTrm(numeric);
    setSettings((previous) =>
      previous.trm === trm
        ? previous
        : { ...previous, trm, updatedAt: new Date().toISOString() },
    );
  }, []);

  const refreshRate = useCallback(async (): Promise<number | null> => {
    if (refreshingRef.current) return null;
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      const rate = await fetchLiveUsdCopRate();
      if (rate === null) return null;
      setSettings((previous) => ({
        ...previous,
        trm: rate,
        updatedAt: new Date().toISOString(),
      }));
      return rate;
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  }, []);

  const value = useMemo<CopCurrencyContextValue>(
    () => ({
      settings,
      enabled: settings.enabled,
      trm: settings.trm,
      updatedAt: settings.updatedAt,
      mounted,
      refreshing,
      setEnabled,
      setTrm,
      refreshRate,
    }),
    [settings, mounted, refreshing, setEnabled, setTrm, refreshRate],
  );

  return (
    <CopCurrencyContext.Provider value={value}>{children}</CopCurrencyContext.Provider>
  );
}

export function useCopCurrency(): CopCurrencyContextValue {
  const context = useContext(CopCurrencyContext);
  if (!context) {
    throw new Error("useCopCurrency debe usarse dentro de CopCurrencyProvider.");
  }
  return context;
}
