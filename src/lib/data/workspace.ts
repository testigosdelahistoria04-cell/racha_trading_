import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fetchAllTrades } from "@/lib/supabase/trades";
import { normalizePortfolioStartDate } from "@/lib/tradingAnalytics";
import { normalizePropFirmAccountFields } from "@/lib/propFirmAccount";
import type {
  Asset,
  Portfolio,
  PortfolioRule,
  System,
  SystemAsset,
  Trade,
  TradeAsset,
  TradeSystem,
} from "@/types/trading";

export type WorkspaceErrorKind =
  | "not_configured"
  | "schema_missing"
  | "permission"
  | "network"
  | "unknown";

export type WorkspaceError = {
  kind: WorkspaceErrorKind;
  message: string;
};

export type QueryResult<T> = {
  data: T | null;
  error: WorkspaceError | null;
};

type PostgrestErrorLike = {
  code?: string | null;
  message?: string | null;
};

const PORTFOLIO_COLUMNS =
  "id, nombre, capital_base, riesgo_por_operacion, interes_compuesto, moneda, max_daily_dd_pct, max_total_dd_pct, tipo_dd_total, es_demo, fecha_inicio, es_axi_select, axi_fase, axi_multiplicador, axi_profit_share, es_prop_firm, prop_fases, prop_fase_actual, prop_objetivo_f1_pct, prop_objetivo_f2_pct, prop_dias_minimos, prop_dd_diario_pct, prop_dd_total_pct, prop_dd_tipo, prop_profit_split, prop_frecuencia_pago, prop_fee_monto, prop_riesgo_evaluacion_pct, prop_riesgo_fondeada_pct, prop_fecha_inicio_etapa, created_at";
const ASSET_COLUMNS = "id, simbolo";
const SYSTEM_COLUMNS = "id, nombre, rr_objetivo, activo, created_at";
const SYSTEM_ASSET_COLUMNS =
  "id, system_id, asset_id, sesion, desplazamiento_dia, orden_intradia, asset:assets(id, simbolo)";
const RULE_COLUMNS =
  "id, portfolio_id, system_id, asset_id, system_asset_id, incluido_en_simulacion, created_at";

function toNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function relationRecord(value: unknown): Record<string, unknown> | null {
  if (Array.isArray(value)) value = value[0];
  return value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

function mapDatabaseError(error: PostgrestErrorLike, context: string): WorkspaceError {
  const code = error.code ?? "";
  const message = error.message ?? "";
  const normalized = message.toLowerCase();

  if (
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    normalized.includes("schema cache") ||
    normalized.includes("does not exist")
  ) {
    return {
      kind: "schema_missing",
      message:
        "El esquema de la Bitácora Maestra aún no está actualizado. En una instalación nueva ejecuta schema_supabase.sql; si ya tenías datos, ejecuta supabase/migration_multi_sesion.sql, supabase/migration_axi_select.sql, supabase/migration_prop_firm_accounts.sql y supabase/migration_prop_firm_etapa.sql en el SQL Editor de Supabase y recarga esta página.",
    };
  }

  if (
    code === "42501" ||
    code === "PGRST301" ||
    code === "PGRST302" ||
    normalized.includes("row-level security") ||
    normalized.includes("permission denied")
  ) {
    return {
      kind: "permission",
      message:
        "Tu sesión no tiene permiso para leer estos datos. Vuelve a iniciar sesión; si persiste, revisa las políticas RLS.",
    };
  }

  console.error(`[racha] Error de Supabase en ${context}: ${code || "sin código"} · ${message}`);
  return {
    kind: "unknown",
    message: "No pudimos cargar tu información en este momento. Inténtalo de nuevo en unos segundos.",
  };
}

function mapThrownError(context: string, error: unknown): WorkspaceError {
  console.error(`[racha] Error inesperado en ${context}:`, error);
  return {
    kind: "network",
    message: "No pudimos conectar con tu espacio de trabajo. Revisa la conexión e inténtalo de nuevo.",
  };
}

function notConfigured<T>(): QueryResult<T> {
  return {
    data: null,
    error: {
      kind: "not_configured",
      message:
        "Supabase aún no está conectado. Copia .env.example a .env.local, añade tus claves y reinicia la app.",
    },
  };
}

function normalizePortfolio(row: Portfolio): Portfolio {
  const rawAxiMultiplier = toNumber(row.axi_multiplicador, 1);
  const rawAxiShare =
    row.axi_profit_share === null || row.axi_profit_share === undefined
      ? 1
      : toNumber(row.axi_profit_share, 1);
  return {
    ...row,
    capital_base: toNumber(row.capital_base),
    riesgo_por_operacion: toNumber(row.riesgo_por_operacion),
    max_daily_dd_pct:
      row.max_daily_dd_pct === null || row.max_daily_dd_pct === undefined
        ? null
        : toNumber(row.max_daily_dd_pct),
    max_total_dd_pct:
      row.max_total_dd_pct === null || row.max_total_dd_pct === undefined
        ? null
        : toNumber(row.max_total_dd_pct),
    tipo_dd_total: row.tipo_dd_total === "trailing" ? "trailing" : "estatico",
    es_demo: Boolean(row.es_demo),
    fecha_inicio: normalizePortfolioStartDate(row.fecha_inicio),
    es_axi_select: Boolean(row.es_axi_select),
    axi_fase:
      typeof row.axi_fase === "string" && row.axi_fase.trim()
        ? row.axi_fase.trim()
        : null,
    axi_multiplicador: rawAxiMultiplier > 0 ? rawAxiMultiplier : 1,
    axi_profit_share: Math.min(1, Math.max(0, rawAxiShare)),
    ...normalizePropFirmAccountFields(row),
  };
}

function normalizeAsset(row: Record<string, unknown>): Asset {
  return { id: toNumber(row.id), simbolo: String(row.simbolo ?? "") };
}

function normalizeSystem(row: Record<string, unknown>): System {
  return {
    id: String(row.id),
    nombre: String(row.nombre ?? ""),
    rr_objetivo: toNumber(row.rr_objetivo),
    activo: row.activo !== false,
    created_at: String(row.created_at ?? ""),
  };
}

function normalizeSystemAsset(row: Record<string, unknown>): SystemAsset | null {
  const assetRow = relationRecord(row.asset);
  if (!assetRow) return null;
  return {
    id: toNumber(row.id),
    system_id: String(row.system_id),
    asset_id: toNumber(row.asset_id),
    sesion: String(row.sesion ?? "").trim() || "Única",
    desplazamiento_dia: toNumber(row.desplazamiento_dia) === 1 ? 1 : 0,
    orden_intradia: toNumber(row.orden_intradia),
    asset: normalizeAsset(assetRow),
  };
}

function normalizeRule(row: PortfolioRule): PortfolioRule {
  return {
    ...row,
    id: toNumber(row.id),
    asset_id: toNumber(row.asset_id),
    system_asset_id: toNumber(row.system_asset_id),
    incluido_en_simulacion: Boolean(row.incluido_en_simulacion),
  };
}

function normalizeTrade(row: Record<string, unknown>): Trade {
  const assetRow = relationRecord(row.asset);
  const systemRow = relationRecord(row.system);
  const asset: TradeAsset | null = assetRow
    ? {
        id: toNumber(assetRow.id),
        simbolo: String(assetRow.simbolo ?? ""),
        orden_intradia: 0,
      }
    : null;
  const system: TradeSystem | null = systemRow
    ? {
        id: String(systemRow.id),
        nombre: String(systemRow.nombre ?? ""),
        rr_objetivo: toNumber(systemRow.rr_objetivo),
        activo: systemRow.activo !== false,
      }
    : null;
  return {
    id: String(row.id),
    system_id: String(row.system_id),
    asset_id: toNumber(row.asset_id),
    system_asset_id: toNumber(row.system_asset_id),
    sesion: String(relationRecord(row.system_asset)?.sesion ?? "Única").trim() || "Única",
    fecha_operativa: String(row.fecha_operativa ?? ""),
    resultado_r: toNumber(row.resultado_r),
    rr_planificado: toNumber(row.rr_planificado),
    etiqueta_ejecucion:
      row.etiqueta_ejecucion === null || row.etiqueta_ejecucion === undefined
        ? null
        : String(row.etiqueta_ejecucion),
    notas: row.notas === null || row.notas === undefined ? null : String(row.notas),
    imagen_url: null,
    es_demo: Boolean(row.es_demo),
    created_at: String(row.created_at ?? ""),
    asset,
    system,
  };
}

/** Cuentas del usuario autenticado (RLS filtra por auth.uid()). */
export const getPortfolios = cache(async (): Promise<QueryResult<Portfolio[]>> => {
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return notConfigured();
    const { data, error } = await supabase
      .from("portfolios")
      .select(PORTFOLIO_COLUMNS)
      .order("created_at", { ascending: true })
      .returns<Portfolio[]>();
    if (error) return { data: null, error: mapDatabaseError(error, "portfolios") };
    return { data: (data ?? []).map(normalizePortfolio), error: null };
  } catch (error) {
    return { data: null, error: mapThrownError("portfolios", error) };
  }
});

/** Catálogo global de símbolos. */
export const getAssets = cache(async (): Promise<QueryResult<Asset[]>> => {
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return notConfigured();
    const { data, error } = await supabase
      .from("assets")
      .select(ASSET_COLUMNS)
      .order("simbolo", { ascending: true })
      .returns<Asset[]>();
    if (error) return { data: null, error: mapDatabaseError(error, "assets") };
    return { data: (data ?? []).map(normalizeAsset), error: null };
  } catch (error) {
    return { data: null, error: mapThrownError("assets", error) };
  }
});

/** Sistemas operativos propios. */
export const getSystems = cache(async (): Promise<QueryResult<System[]>> => {
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return notConfigured();
    const { data, error } = await supabase
      .from("systems")
      .select(SYSTEM_COLUMNS)
      .order("rr_objetivo", { ascending: true })
      .returns<Record<string, unknown>[]>();
    if (error) return { data: null, error: mapDatabaseError(error, "systems") };
    return { data: (data ?? []).map(normalizeSystem), error: null };
  } catch (error) {
    return { data: null, error: mapThrownError("systems", error) };
  }
});

/** Activos configurados dentro de cada sistema. */
export const getSystemAssets = cache(async (): Promise<QueryResult<SystemAsset[]>> => {
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return notConfigured();
    const { data, error } = await supabase
      .from("system_assets")
      .select(SYSTEM_ASSET_COLUMNS)
      .order("id", { ascending: true })
      .returns<Record<string, unknown>[]>();
    if (error) return { data: null, error: mapDatabaseError(error, "system_assets") };
    return {
      data: (data ?? [])
        .map(normalizeSystemAsset)
        .filter((configured): configured is SystemAsset => configured !== null),
      error: null,
    };
  } catch (error) {
    return { data: null, error: mapThrownError("system_assets", error) };
  }
});

/** Reglas (cuenta ↔ par sistema + activo) de las cuentas propias. */
export const getPortfolioRules = cache(async (): Promise<QueryResult<PortfolioRule[]>> => {
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return notConfigured();
    const { data, error } = await supabase
      .from("portfolio_rules")
      .select(RULE_COLUMNS)
      .order("id", { ascending: true })
      .returns<PortfolioRule[]>();
    if (error) return { data: null, error: mapDatabaseError(error, "portfolio_rules") };
    return { data: (data ?? []).map(normalizeRule), error: null };
  } catch (error) {
    return { data: null, error: mapThrownError("portfolio_rules", error) };
  }
});

/** Bitácora Maestra completa (operaciones reales y demo marcadas). */
export const getMasterTrades = cache(async (): Promise<QueryResult<Trade[]>> => {
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return notConfigured();
    const { data, error } = await fetchAllTrades(supabase);
    if (error) return { data: null, error: mapDatabaseError(error, "trades") };
    return { data: (data ?? []).map(normalizeTrade), error: null };
  } catch (error) {
    return { data: null, error: mapThrownError("trades", error) };
  }
});

/** Primer error disponible de varias consultas. */
export function firstError(...results: QueryResult<unknown>[]): WorkspaceError | null {
  return results.find((result) => result.error)?.error ?? null;
}
