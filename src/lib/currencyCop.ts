/**
 * RACHA · CONVERSIÓN USD → COP
 * ============================================================================
 * Módulo puro para la preferencia de conversión a pesos colombianos. No
 * importa React ni conoce Supabase: la preferencia y la TRM viven únicamente
 * en localStorage (lo gestiona `CopCurrencyProvider`).
 *
 * Decisiones:
 *  · La TRM es COP por 1 USD. El valor inicial editable es 3.850 COP.
 *  · Los importes en COP se redondean al peso y se formatean a la colombiana:
 *    «$1.250.000 COP». El signo negativo va antes del símbolo: «-$450.000 COP».
 *  · La consulta de la TRM en línea tiene un timeout corto y falla en silencio
 *    (devuelve null) si no hay conexión o la respuesta no trae rates.COP.
 */

export const DEFAULT_COP_TRM = 3850;
export const MIN_COP_TRM = 1;
export const MAX_COP_TRM = 1_000_000;

export const COP_CURRENCY_STORAGE_KEY = "racha-cop-currency-v1";
export const COP_TRM_API_URL = "https://open.er-api.com/v6/latest/USD";
export const COP_TRM_FETCH_TIMEOUT_MS = 4000;

export type CopCurrencySettings = {
  /** Mostrar los equivalentes en COP en /informes, PNG y PDF. */
  enabled: boolean;
  /** Tasa COP por 1 USD. */
  trm: number;
  /** ISO de la última edición o consulta en línea; null = valor inicial. */
  updatedAt: string | null;
};

/** Conversión ya resuelta para una moneda USD y una TRM válida. */
export type CopConversion = {
  enabled: boolean;
  trm: number;
};

export const DEFAULT_COP_CURRENCY_SETTINGS: CopCurrencySettings = {
  enabled: true,
  trm: DEFAULT_COP_TRM,
  updatedAt: null,
};

/** Es una TRM utilizable (positiva, finita y dentro de un rango razonable). */
export function isValidCopTrm(value: unknown): boolean {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) && parsed >= MIN_COP_TRM && parsed <= MAX_COP_TRM;
}

/** Normaliza la TRM a un número válido con hasta dos decimales. */
export function normalizeCopTrm(
  value: unknown,
  fallback: number = DEFAULT_COP_TRM,
): number {
  let parsed: number;
  if (typeof value === "number") {
    parsed = value;
  } else {
    let raw = typeof value === "string" ? value.trim() : "";
    // Acepta tanto «3850.5» como la notación colombiana «3.850,5».
    if (raw.includes(",") && raw.includes(".")) {
      raw = raw.replace(/\./g, "").replace(",", ".");
    } else {
      raw = raw.replace(",", ".");
    }
    parsed = raw === "" ? Number.NaN : Number(raw);
  }
  if (!Number.isFinite(parsed) || parsed < MIN_COP_TRM || parsed > MAX_COP_TRM) {
    return fallback;
  }
  return Math.round(parsed * 100) / 100;
}

function normalizeUpdatedAt(value: unknown): string | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/** Acepta lo que haya guardado en localStorage y devuelve una preferencia segura. */
export function normalizeCopCurrencySettings(raw: unknown): CopCurrencySettings {
  const source =
    raw !== null && typeof raw === "object"
      ? (raw as Record<string, unknown>)
      : {};
  return {
    enabled: source.enabled === false ? false : true,
    trm: normalizeCopTrm(source.trm, DEFAULT_COP_TRM),
    updatedAt: normalizeUpdatedAt(source.updatedAt),
  };
}

export function parseCopCurrencySettings(
  raw: string | null | undefined,
): CopCurrencySettings {
  if (!raw) return { ...DEFAULT_COP_CURRENCY_SETTINGS };
  try {
    return normalizeCopCurrencySettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_COP_CURRENCY_SETTINGS };
  }
}

export function serializeCopCurrencySettings(settings: CopCurrencySettings): string {
  return JSON.stringify(normalizeCopCurrencySettings(settings));
}

/**
 * TRM aplicable a un informe: solo cuentas en USD y con la conversión activa.
 * Devuelve null cuando no debe mostrarse ningún equivalente en COP.
 */
export function resolveCopConversion(
  settings: { enabled?: boolean; trm?: number | null } | null | undefined,
  currency: string | null | undefined,
): CopConversion | null {
  if (!settings || settings.enabled !== true) return null;
  const normalizedCurrency = String(currency || "USD").trim().toUpperCase() || "USD";
  if (normalizedCurrency !== "USD") return null;
  const trm = Number(settings.trm);
  if (!isValidCopTrm(trm)) return null;
  return { enabled: true, trm: normalizeCopTrm(trm) };
}

/** Convierte USD a COP y redondea al peso entero. */
export function convertUsdToCop(amountUsd: number, trm: number): number {
  const amount = Number.isFinite(amountUsd) ? amountUsd : 0;
  const rate = Number.isFinite(trm) && trm > 0 ? trm : 0;
  if (rate === 0) return 0;
  const converted = Math.round(amount * rate);
  return Object.is(converted, -0) ? 0 : converted;
}

function groupInteger(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/**
 * Formato limpio de pesos colombianos sin decimales:
 *  1250000 → "$1.250.000 COP" · -450000 → "-$450.000 COP"
 */
export function formatCop(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const rounded = Math.round(safe);
  if (rounded === 0) return "$0 COP";
  const sign = rounded < 0 ? "-" : "";
  return `${sign}$${groupInteger(Math.abs(rounded))} COP`;
}

/** Igual que formatCop, pero redondeando primero la multiplicación USD × TRM. */
export function formatUsdToCop(amountUsd: number, trm: number): string {
  return formatCop(convertUsdToCop(amountUsd, trm));
}

/** Equivalente listo para mostrar debajo de un importe en USD. */
export function formatCopEquivalent(amountUsd: number, trm: number): string {
  return `≈ ${formatUsdToCop(amountUsd, trm)}`;
}

/** Etiqueta corta del chip de /informes: «TRM: $3.850 COP». */
export function formatCopTrmLabel(trm: number): string {
  return `TRM: ${formatCop(trm)}`;
}

/** Fecha legible (hora Bogotá) de la última edición o consulta de la TRM. */
export function formatCopUpdatedAt(value: string | null | undefined): string {
  if (!value) return "Sin actualizar (valor inicial)";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Sin actualizar (valor inicial)";
  try {
    return new Intl.DateTimeFormat("es-CO", {
      timeZone: "America/Bogota",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export type LiveCopRateOptions = {
  /** Inyectable para pruebas; por defecto, el fetch global del navegador. */
  fetchImpl?: typeof fetch;
  /** Timeout corto en milisegundos; por defecto 4 s. */
  timeoutMs?: number;
};

/**
 * Consulta una API pública sin key (open.er-api.com) y devuelve rates.COP.
 * Si no hay red, tarda demasiado o la respuesta es inválida devuelve null sin
 * lanzar errores: la UI conserva la TRM manual.
 */
export async function fetchLiveUsdCopRate(
  options: LiveCopRateOptions = {},
): Promise<number | null> {
  const fetchImpl =
    options.fetchImpl ?? (typeof fetch === "function" ? fetch : undefined);
  if (!fetchImpl) return null;

  const timeoutMs =
    typeof options.timeoutMs === "number" && Number.isFinite(options.timeoutMs)
      ? Math.max(1, options.timeoutMs)
      : COP_TRM_FETCH_TIMEOUT_MS;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, timeoutMs);
  });

  const request = (async (): Promise<number | null> => {
    try {
      const response = await fetchImpl(COP_TRM_API_URL, {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response || !response.ok) return null;
      const payload = (await response.json()) as {
        rates?: Record<string, unknown>;
      } | null;
      const rate = Number(payload?.rates?.COP);
      return isValidCopTrm(rate) ? Math.round(rate * 100) / 100 : null;
    } catch {
      return null;
    }
  })();

  try {
    return await Promise.race([request, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
