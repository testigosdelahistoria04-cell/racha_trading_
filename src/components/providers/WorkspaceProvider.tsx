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
  DEMO_BASE_SYMBOLS,
  DEMO_PORTFOLIO_CONFIG,
  DEMO_PORTFOLIO_NAME,
  DEMO_TRADE_COUNT,
  buildDemoTrades,
  isDemoPortfolio,
  resolveDemoSystems,
  type DemoTradeInsert,
} from "@/lib/demo/demoPortfolio";
import type { WorkspaceError } from "@/lib/data/workspace";
import { systemNameForRR } from "@/lib/format";
import {
  ACTIVE_PORTFOLIO_COOKIE,
  chooseActivePortfolio,
  readClientCookie,
  writeClientActivePortfolioCookie,
} from "@/lib/portfolio/active";
import {
  buildSimulationAssetsForRules,
  rulePairKey,
  selectPortfolioTrades,
  sortSystemAssets,
  sortSystems,
} from "@/lib/portfolio/selection";
import { normalizeSessionLabel, sessionLabelError } from "@/lib/portfolio/session";
import {
  normalizePropFirmAccountFields,
  propFirmEffectiveRiskFraction,
  resolveEffectivePortfolioStartDate,
  resolvePropFirmAccountSettings,
} from "@/lib/propFirmAccount";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { fetchAllRows } from "@/lib/supabase/pagination";
import { fetchAllTrades } from "@/lib/supabase/trades";
import {
  getBogotaDateTime,
  isTradeIncludedByPortfolioStartDate,
  normalizePortfolioStartDate,
  type SimulationAsset,
} from "@/lib/tradingAnalytics";
import type {
  Asset,
  DrawdownType,
  Portfolio,
  PortfolioRule,
  System,
  SystemAsset,
  Trade,
  TradeAsset,
  TradeSystem,
} from "@/types/trading";

/* ========================================================================== */
/*  Tipos públicos                                                            */
/* ========================================================================== */

export type WorkspaceStatus = "loading" | "ready" | "error" | "unauthenticated";

export type TradeWriteInput = {
  system_id: string;
  asset_id: number;
  /** Configuración de sesión (system_assets.id) a la que pertenece la operación. */
  system_asset_id: number;
  fecha_operativa: string;
  resultado_r: number;
  rr_planificado: number;
  etiqueta_ejecucion: string | null;
  notas: string | null;
};

export type TradeUpdateInput = TradeWriteInput;

export type PortfolioWriteInput = Pick<
  Portfolio,
  | "nombre"
  | "capital_base"
  | "riesgo_por_operacion"
  | "interes_compuesto"
  | "moneda"
  | "max_daily_dd_pct"
  | "max_total_dd_pct"
  | "tipo_dd_total"
  | "fecha_inicio"
  | "es_axi_select"
  | "axi_fase"
  | "axi_multiplicador"
  | "axi_profit_share"
  | "es_prop_firm"
  | "prop_fases"
  | "prop_fase_actual"
  | "prop_objetivo_f1_pct"
  | "prop_objetivo_f2_pct"
  | "prop_dias_minimos"
  | "prop_dd_diario_pct"
  | "prop_dd_total_pct"
  | "prop_dd_tipo"
  | "prop_profit_split"
  | "prop_frecuencia_pago"
  | "prop_fee_monto"
  | "prop_riesgo_evaluacion_pct"
  | "prop_riesgo_fondeada_pct"
  | "prop_fecha_inicio_etapa"
>;

export type PortfolioRuleInput = {
  system_id: string;
  asset_id: number;
  system_asset_id: number;
};

export type SystemWriteInput = { rr_objetivo: number };

export type SystemAssetWriteInput = {
  sesion: string;
  desplazamiento_dia: number;
  orden_intradia: number;
};

export type AssetWriteInput = { simbolo: string };

export type MutationField = "nombre" | "simbolo";
export type MutationFailure = { message: string; field?: MutationField };
export type MutationResult = { error: MutationFailure | null };
export type SystemMutationResult = MutationResult & { systemId?: string };
export type AssetMutationResult = MutationResult & { assetId?: number };
export type DemoCleanupResult = MutationResult & {
  /** Operaciones con `es_demo = true` que se eliminaron de Supabase. */
  removedTrades: number;
  /** Cuentas demo (bandera o nombre histórico) que se eliminaron. */
  removedPortfolios: number;
};

type WorkspaceData = {
  portfolios: Portfolio[];
  assets: Asset[];
  systems: System[];
  systemAssets: SystemAsset[];
  rules: PortfolioRule[];
  /** Toda la Bitácora Maestra del usuario (operaciones reales y demo marcadas). */
  trades: Trade[];
};

type WorkspaceState = WorkspaceData & {
  status: WorkspaceStatus;
  error: WorkspaceError | null;
  userEmail: string;
  activePortfolioId: string | null;
};

type LiveSimulationOverride = {
  portfolioId: string;
  /** Fracción 0–1 (0.01 = 1 %). */
  riskFraction: number;
  compounding: boolean;
};

type WorkspaceContextValue = WorkspaceState & {
  activePortfolio: Portfolio | null;
  /**
   * Cuenta activa con el riesgo por operación y el interés compuesto de la
   * simulación en vivo. Es la fuente única que consumen Panel, Análisis,
   * Calendario y Montecarlo; nunca modifica Supabase hasta «Guardar en cuenta».
   */
  simulationPortfolio: Portfolio | null;
  simulationRiskFraction: number;
  /**
   * Riesgo por defecto de la cuenta activa antes de la simulación en vivo:
   * el de la etapa actual si es Prop Firm o `riesgo_por_operacion` si no lo es.
   */
  defaultSimulationRiskFraction: number;
  simulationCompounding: boolean;
  /** True cuando la simulación difiere del riesgo/interés guardados en la cuenta. */
  isSimulationDirty: boolean;
  /** Reglas de la cuenta activa, incluidas las pausadas, para los chips en vivo. */
  activePortfolioRules: PortfolioRule[];
  /** Pares activos de la cuenta activa listos para el motor estadístico. */
  activeSimulationAssets: SimulationAsset[];
  /** Operaciones que hoy alimentan la cuenta activa (pares incluidos y sistema activo). */
  portfolioTrades: Trade[];
  /** Operaciones de los pares asignados (incluye pausados) para que el motor informe exclusiones. */
  assignedPortfolioTrades: Trade[];
  /**
   * Operaciones que la cuenta activa tendría sin corte (pares activos) pero
   * que `fecha_inicio` deja fuera. La insignia del Panel usa este número; los
   * trades siguen intactos en la Bitácora Maestra.
   */
  excludedHistoricalTrades: number;
  refreshWorkspace: () => Promise<void>;
  setActivePortfolio: (portfolioId: string) => void;
  setSimulationRiskFraction: (riskFraction: number) => void;
  setSimulationCompounding: (compounding: boolean) => void;
  restoreSimulationSettings: () => void;
  /** Persiste riesgo_por_operacion + interes_compuesto de la cuenta activa. */
  saveSimulationSettings: () => Promise<MutationResult>;
  createTrade: (input: TradeWriteInput) => Promise<MutationResult>;
  updateTrade: (tradeId: string, input: TradeUpdateInput) => Promise<MutationResult>;
  deleteTrade: (tradeId: string) => Promise<MutationResult>;
  createSystem: (input: SystemWriteInput) => Promise<SystemMutationResult>;
  setSystemActive: (systemId: string, active: boolean) => Promise<MutationResult>;
  createAsset: (input: AssetWriteInput) => Promise<AssetMutationResult>;
  addSystemAsset: (
    systemId: string,
    assetId: number,
    input: SystemAssetWriteInput,
  ) => Promise<MutationResult>;
  updateSystemAsset: (
    systemAssetId: number,
    input: SystemAssetWriteInput,
  ) => Promise<MutationResult>;
  removeSystemAsset: (systemAssetId: number) => Promise<MutationResult>;
  setSimulation: (ruleId: number, active: boolean) => Promise<MutationResult>;
  createPortfolio: (
    input: PortfolioWriteInput,
    pairs: PortfolioRuleInput[],
  ) => Promise<MutationResult>;
  updatePortfolio: (
    portfolioId: string,
    input: PortfolioWriteInput,
    pairs: PortfolioRuleInput[],
  ) => Promise<MutationResult>;
  deletePortfolio: (portfolioId: string) => Promise<MutationResult>;
  createDemoPortfolio: () => Promise<MutationResult>;
  /**
   * Elimina todas las operaciones demo y cuentas demo del usuario. Es la vía de
   * emergencia para restos huérfanos: nunca toca operaciones ni cuentas reales.
   */
  purgeDemoData: () => Promise<DemoCleanupResult>;
};

/* ========================================================================== */
/*  Columnas y normalización                                                  */
/* ========================================================================== */

const PORTFOLIO_COLUMNS =
  "id, nombre, capital_base, riesgo_por_operacion, interes_compuesto, moneda, max_daily_dd_pct, max_total_dd_pct, tipo_dd_total, es_demo, fecha_inicio, es_axi_select, axi_fase, axi_multiplicador, axi_profit_share, es_prop_firm, prop_fases, prop_fase_actual, prop_objetivo_f1_pct, prop_objetivo_f2_pct, prop_dias_minimos, prop_dd_diario_pct, prop_dd_total_pct, prop_dd_tipo, prop_profit_split, prop_frecuencia_pago, prop_fee_monto, prop_riesgo_evaluacion_pct, prop_riesgo_fondeada_pct, prop_fecha_inicio_etapa, created_at";
const ASSET_COLUMNS = "id, simbolo";
const SYSTEM_COLUMNS = "id, nombre, rr_objetivo, activo, created_at";
const SYSTEM_ASSET_COLUMNS =
  "id, system_id, asset_id, sesion, desplazamiento_dia, orden_intradia, asset:assets(id, simbolo)";
const RULE_COLUMNS =
  "id, portfolio_id, system_id, asset_id, system_asset_id, incluido_en_simulacion, created_at";

type SupabaseBrowser = NonNullable<ReturnType<typeof getSupabaseBrowserClient>>;
type DbErrorLike = { code?: string | null; message?: string | null };

const INITIAL_STATE: WorkspaceState = {
  status: "loading",
  error: null,
  userEmail: "",
  portfolios: [],
  assets: [],
  systems: [],
  systemAssets: [],
  rules: [],
  trades: [],
  activePortfolioId: null,
};

function toNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Limita la fracción de riesgo a 0–1 y la redondea a numeric(6,5). */
function clampRiskFraction(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const clamped = Math.min(1, Math.max(0, value));
  return Math.round(clamped * 100_000) / 100_000;
}

/**
 * Riesgo guardado con el que arranca la simulación de una cuenta: para Prop
 * Firm, el de la etapa actual (prop_riesgo_evaluacion_pct en Fase 1/2 o
 * prop_riesgo_fondeada_pct en Fondeada) con fallback a riesgo_por_operacion.
 */
function savedSimulationRiskFraction(portfolio: Portfolio): number {
  const propRisk = propFirmEffectiveRiskFraction(portfolio);
  return clampRiskFraction(propRisk ?? portfolio.riesgo_por_operacion);
}

/** Porcentaje de riesgo Prop Firm con la precisión de numeric(6, 3). */
function propRiskPercentFromFraction(fraction: number): number {
  return Math.round(clampRiskFraction(fraction) * 100 * 1000) / 1000;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function relationRecord(value: unknown): Record<string, unknown> | null {
  if (Array.isArray(value)) return asRecord(value[0]);
  return asRecord(value);
}

function normalizeDrawdownType(value: unknown): DrawdownType {
  return value === "trailing" ? "trailing" : "estatico";
}

function normalizePortfolioRow(row: Record<string, unknown>): Portfolio {
  const rawAxiMultiplier = Number(row.axi_multiplicador);
  const rawAxiShare =
    row.axi_profit_share === null || row.axi_profit_share === undefined
      ? 1
      : Number(row.axi_profit_share);
  return {
    id: String(row.id),
    nombre: String(row.nombre ?? ""),
    capital_base: toNumber(row.capital_base),
    riesgo_por_operacion: toNumber(row.riesgo_por_operacion),
    interes_compuesto: Boolean(row.interes_compuesto),
    moneda: String(row.moneda ?? "USD"),
    max_daily_dd_pct:
      row.max_daily_dd_pct === null || row.max_daily_dd_pct === undefined
        ? null
        : toNumber(row.max_daily_dd_pct),
    max_total_dd_pct:
      row.max_total_dd_pct === null || row.max_total_dd_pct === undefined
        ? null
        : toNumber(row.max_total_dd_pct),
    tipo_dd_total: normalizeDrawdownType(row.tipo_dd_total),
    es_demo: Boolean(row.es_demo),
    fecha_inicio: normalizePortfolioStartDate(row.fecha_inicio),
    es_axi_select: Boolean(row.es_axi_select),
    axi_fase:
      typeof row.axi_fase === "string" && row.axi_fase.trim()
        ? row.axi_fase.trim()
        : null,
    axi_multiplicador:
      Number.isFinite(rawAxiMultiplier) && rawAxiMultiplier > 0
        ? rawAxiMultiplier
        : 1,
    axi_profit_share: Number.isFinite(rawAxiShare)
      ? Math.min(1, Math.max(0, rawAxiShare))
      : 1,
    ...normalizePropFirmAccountFields(row),
    created_at: String(row.created_at ?? ""),
  };
}

function normalizeAssetRow(row: Record<string, unknown>): Asset {
  return {
    id: toNumber(row.id),
    simbolo: String(row.simbolo ?? ""),
  };
}

function normalizeSystemRow(row: Record<string, unknown>): System {
  return {
    id: String(row.id),
    nombre: String(row.nombre ?? ""),
    rr_objetivo: toNumber(row.rr_objetivo),
    activo: row.activo !== false,
    created_at: String(row.created_at ?? ""),
  };
}

function normalizeSystemAssetRow(row: Record<string, unknown>): SystemAsset | null {
  const assetRow = relationRecord(row.asset);
  if (!assetRow) return null;
  return {
    id: toNumber(row.id),
    system_id: String(row.system_id),
    asset_id: toNumber(row.asset_id),
    sesion: normalizeSessionLabel(String(row.sesion ?? "")) || "Única",
    desplazamiento_dia: toNumber(row.desplazamiento_dia) === 1 ? 1 : 0,
    orden_intradia: toNumber(row.orden_intradia),
    asset: normalizeAssetRow(assetRow),
  };
}

function normalizeRuleRow(row: Record<string, unknown>): PortfolioRule {
  return {
    id: toNumber(row.id),
    portfolio_id: String(row.portfolio_id),
    system_id: String(row.system_id),
    asset_id: toNumber(row.asset_id),
    system_asset_id: toNumber(row.system_asset_id),
    incluido_en_simulacion: Boolean(row.incluido_en_simulacion),
    created_at: String(row.created_at ?? ""),
  };
}

function normalizeTradeAsset(value: unknown): TradeAsset | null {
  const row = relationRecord(value);
  if (!row) return null;
  return {
    id: toNumber(row.id),
    simbolo: String(row.simbolo ?? ""),
    orden_intradia: toNumber(row.orden_intradia),
  };
}

function normalizeTradeSystem(value: unknown): TradeSystem | null {
  const row = relationRecord(value);
  if (!row) return null;
  return {
    id: String(row.id),
    nombre: String(row.nombre ?? ""),
    rr_objetivo: toNumber(row.rr_objetivo),
    activo: row.activo !== false,
  };
}

function normalizeTradeRow(row: Record<string, unknown>): Trade {
  return {
    id: String(row.id),
    system_id: String(row.system_id),
    asset_id: toNumber(row.asset_id),
    system_asset_id: toNumber(row.system_asset_id),
    sesion: normalizeSessionLabel(
      String(relationRecord(row.system_asset)?.sesion ?? "Única"),
    ) || "Única",
    fecha_operativa: String(row.fecha_operativa ?? ""),
    resultado_r: toNumber(row.resultado_r),
    rr_planificado: toNumber(row.rr_planificado),
    etiqueta_ejecucion:
      row.etiqueta_ejecucion === null || row.etiqueta_ejecucion === undefined
        ? null
        : String(row.etiqueta_ejecucion),
    notas: row.notas === null || row.notas === undefined ? null : String(row.notas),
    imagen_url: row.imagen_url === null || row.imagen_url === undefined ? null : String(row.imagen_url),
    es_demo: Boolean(row.es_demo),
    created_at: String(row.created_at ?? ""),
    asset: normalizeTradeAsset(row.asset),
    system: normalizeTradeSystem(row.system),
  };
}

function sortAssets(assets: readonly Asset[]): Asset[] {
  return [...assets].sort(
    (a, b) => a.simbolo.localeCompare(b.simbolo) || a.id - b.id,
  );
}

function sortPortfolios(portfolios: readonly Portfolio[]): Portfolio[] {
  return [...portfolios].sort(
    (a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id),
  );
}

function sortTrades(trades: readonly Trade[]): Trade[] {
  return [...trades].sort(
    (a, b) =>
      a.fecha_operativa.localeCompare(b.fecha_operativa) ||
      a.created_at.localeCompare(b.created_at) ||
      a.id.localeCompare(b.id),
  );
}

/**
 * La sesión se resuelve por `system_asset_id`: dos configuraciones del mismo
 * activo pueden tener orden y etiqueta distintos sin pisarse.
 */
function applyConfiguredOrder(
  trades: readonly Trade[],
  systemAssets: readonly SystemAsset[],
): Trade[] {
  const configuredById = new Map(systemAssets.map((configured) => [configured.id, configured]));
  return trades.map((trade) =>
    trade.asset && configuredById.has(trade.system_asset_id)
      ? (() => {
          const configured = configuredById.get(trade.system_asset_id)!;
          return {
            ...trade,
            sesion: configured.sesion,
            asset: {
              ...trade.asset,
              orden_intradia: configured.orden_intradia,
            },
          };
        })()
      : trade,
  );
}

/* ========================================================================== */
/*  Carga y errores                                                           */
/* ========================================================================== */

type FetchOutcome =
  | { kind: "ok"; userEmail: string; data: WorkspaceData }
  | { kind: "unauthenticated" }
  | { kind: "error"; error: WorkspaceError };

function notConfiguredError(): WorkspaceError {
  return {
    kind: "not_configured",
    message:
      "Supabase aún no está conectado. Copia .env.example a .env.local, añade tus claves y reinicia la app.",
  };
}

function mapDatabaseError(error: DbErrorLike, context: string): WorkspaceError {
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

async function fetchWorkspaceSnapshot(supabase: SupabaseBrowser): Promise<FetchOutcome> {
  try {
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || !sessionData.session?.user) return { kind: "unauthenticated" };

    const userEmail = sessionData.session.user.email ?? "Cuenta privada";

    const [portfoliosRes, assetsRes, systemsRes, systemAssetsRes, rulesRes, tradesRes] =
      await Promise.all([
        supabase
          .from("portfolios")
          .select(PORTFOLIO_COLUMNS)
          .order("created_at", { ascending: true }),
        supabase.from("assets").select(ASSET_COLUMNS).order("simbolo", { ascending: true }),
        supabase
          .from("systems")
          .select(SYSTEM_COLUMNS)
          .order("rr_objetivo", { ascending: true })
          .order("created_at", { ascending: true }),
        supabase.from("system_assets").select(SYSTEM_ASSET_COLUMNS).order("id", { ascending: true }),
        supabase.from("portfolio_rules").select(RULE_COLUMNS).order("id", { ascending: true }),
        // Lee TODA la bitácora: PostgREST corta cada respuesta a 1,000 filas.
        fetchAllTrades(supabase),
      ]);

    const firstFailure = [
      ["portfolios", portfoliosRes.error],
      ["assets", assetsRes.error],
      ["systems", systemsRes.error],
      ["system_assets", systemAssetsRes.error],
      ["portfolio_rules", rulesRes.error],
      ["trades", tradesRes.error],
    ].find(([, error]) => error) as [string, DbErrorLike] | undefined;

    if (firstFailure) {
      return {
        kind: "error",
        error: mapDatabaseError(firstFailure[1], firstFailure[0]),
      };
    }

    const portfolios = sortPortfolios(
      ((portfoliosRes.data ?? []) as unknown as Record<string, unknown>[]).map(
        normalizePortfolioRow,
      ),
    );
    const assets = sortAssets(
      ((assetsRes.data ?? []) as unknown as Record<string, unknown>[]).map(normalizeAssetRow),
    );
    const systems = sortSystems(
      ((systemsRes.data ?? []) as unknown as Record<string, unknown>[]).map(normalizeSystemRow),
    );
    const systemAssets = sortSystemAssets(
      ((systemAssetsRes.data ?? []) as unknown as Record<string, unknown>[])
        .map(normalizeSystemAssetRow)
        .filter((configured): configured is SystemAsset => configured !== null),
    );
    const rules = ((rulesRes.data ?? []) as unknown as Record<string, unknown>[]).map(
      normalizeRuleRow,
    );
    const trades = sortTrades(
      applyConfiguredOrder(
        ((tradesRes.data ?? []) as unknown as Record<string, unknown>[]).map(normalizeTradeRow),
        systemAssets,
      ),
    );

    return {
      kind: "ok",
      userEmail,
      data: { portfolios, assets, systems, systemAssets, rules, trades },
    };
  } catch (error) {
    return { kind: "error", error: mapThrownError("workspace", error) };
  }
}

/* ========================================================================== */
/*  Traducción de errores de escritura                                        */
/* ========================================================================== */

function isPermissionError(error: DbErrorLike): boolean {
  const message = (error.message ?? "").toLowerCase();
  return (
    error.code === "42501" ||
    error.code === "PGRST301" ||
    message.includes("row-level security") ||
    message.includes("permission denied") ||
    message.includes("not permitted")
  );
}

function tradeFailure(error: DbErrorLike): MutationFailure {
  const code = error.code ?? "";
  const message = (error.message ?? "").toLowerCase();

  if (code === "23514" || message.includes("check constraint")) {
    return { message: "Algún valor no cumple las reglas de la operación. Revisa el resultado y la fecha." };
  }
  if (code === "23503" || message.includes("foreign key")) {
    return { message: "El sistema o el activo ya no están disponibles. Cierra el formulario y recarga la página." };
  }
  if (isPermissionError(error)) {
    return { message: "No tienes permiso para guardar esta operación en tu Bitácora Maestra." };
  }
  if (code === "PGRST116") {
    return { message: "La operación ya no existe. Cierra el formulario y recarga la página." };
  }
  console.error("[racha] Error guardando operación:", code, error.message);
  return { message: "No pudimos guardar la operación. Revisa tu conexión e inténtalo de nuevo." };
}

function tradeDeleteFailure(error: DbErrorLike): MutationFailure {
  if (isPermissionError(error)) return { message: "No tienes permiso para eliminar esta operación." };
  console.error("[racha] Error eliminando operación:", error.code, error.message);
  return { message: "No pudimos eliminar la operación. Revisa tu conexión e inténtalo de nuevo." };
}

/* ----------------------- Limpieza de datos demo ----------------------- */

type DemoPurgeOutcome = {
  error: DbErrorLike | null;
  removed: number;
  remaining: number;
};

async function countDemoTrades(
  supabase: SupabaseBrowser,
): Promise<{ error: DbErrorLike | null; count: number }> {
  const { count, error } = await supabase
    .from("trades")
    .select("id", { count: "exact", head: true })
    .eq("es_demo", true);
  if (error) return { error, count: 0 };
  if (count !== null) return { error: null, count };

  // Si el proxy no devuelve Content-Range, contar listando las filas.
  const { data, error: listError } = await fetchAllRows<{ id: string }, DbErrorLike>(
    (from, to) =>
      supabase
        .from("trades")
        .select("id")
        .eq("es_demo", true)
        .order("id", { ascending: true })
        .range(from, to),
  );
  if (listError) return { error: listError, count: 0 };
  return { error: null, count: data?.length ?? 0 };
}

/**
 * Borra TODAS las operaciones `es_demo = true` del usuario y comprueba en
 * Supabase que no queda ninguna. Antes se ignoraba el error del DELETE y la
 * cuenta demo se daba por eliminada aunque sus operaciones siguieran allí;
 * ahora un fallo o un resto se devuelven como error para no mentir al usuario.
 */
async function purgeAllDemoTrades(supabase: SupabaseBrowser): Promise<DemoPurgeOutcome> {
  const before = await countDemoTrades(supabase);
  if (before.error) return { error: before.error, removed: 0, remaining: 0 };
  if (before.count === 0) return { error: null, removed: 0, remaining: 0 };

  const { error } = await supabase.from("trades").delete().eq("es_demo", true).select("id");
  if (error) return { error, removed: 0, remaining: before.count };

  const after = await countDemoTrades(supabase);
  if (after.error) return { error: after.error, removed: 0, remaining: before.count };
  if (after.count > 0) {
    console.error(
      `[racha] Limpieza demo incompleta: quedaron ${after.count} de ${before.count} operaciones.`,
    );
    return {
      error: {
        code: "PGRST_DEMO_RESIDUAL",
        message: `Quedaron ${after.count} de ${before.count} operaciones demo sin eliminar.`,
      },
      removed: before.count - after.count,
      remaining: after.count,
    };
  }

  return { error: null, removed: before.count, remaining: 0 };
}

function demoCleanupFailure(error: DbErrorLike): MutationFailure {
  if (isPermissionError(error)) {
    return {
      message:
        "Tu sesión no tiene permiso para eliminar las operaciones demo. Vuelve a iniciar sesión y, si persiste, revisa las políticas RLS de trades.",
    };
  }
  if (error.code === "PGRST_DEMO_RESIDUAL") {
    return {
      message:
        "La cuenta demo no se eliminó porque quedaron operaciones demo sin borrar. Vuelve a intentarlo o usa «Limpiar datos demo residuales» en Ajustes.",
    };
  }
  console.error("[racha] No se pudieron eliminar las operaciones demo:", error.code, error.message);
  return {
    message:
      "No se pudieron eliminar las operaciones demo, así que la cuenta demo no se borró para no dejar registros huérfanos. Revisa tu conexión e inténtalo de nuevo.",
  };
}

function portfolioFailure(error: DbErrorLike): MutationFailure {
  const code = error.code ?? "";
  const message = (error.message ?? "").toLowerCase();

  if (code === "23505" || message.includes("duplicate key") || message.includes("portfolios_user_nombre_key")) {
    return { field: "nombre", message: "Ya tienes una cuenta con ese nombre. Elige otro." };
  }
  if (code === "23514" || message.includes("check constraint")) {
    return {
      message:
        "Algún valor no cumple las reglas de la cuenta. Revisa capital, riesgo, moneda, límites de drawdown y configuración Axi Select.",
    };
  }
  if (
    code === "42703" ||
    code === "PGRST204" ||
    message.includes("schema cache") ||
    message.includes("does not exist")
  ) {
    return {
      message:
        "El esquema aún no incluye los campos de Axi Select. Ejecuta supabase/migration_axi_select.sql en el SQL Editor de Supabase y recarga la página.",
    };
  }
  if (isPermissionError(error)) {
    return { message: "No tienes permiso para modificar esta cuenta. Vuelve a iniciar sesión e inténtalo de nuevo." };
  }
  if (code === "23503" || message.includes("foreign key")) {
    return { message: "Uno de los pares activo + sistema ya no existe. Recarga la página e inténtalo de nuevo." };
  }
  console.error("[racha] Error guardando cuenta:", code, error.message);
  return { message: "No pudimos guardar la cuenta. Revisa tu conexión e inténtalo de nuevo." };
}

function portfolioDeleteFailure(error: DbErrorLike): MutationFailure {
  if (isPermissionError(error)) return { message: "No tienes permiso para eliminar esta cuenta." };
  console.error("[racha] Error eliminando cuenta:", error.code, error.message);
  return { message: "No pudimos eliminar la cuenta. Revisa tu conexión e inténtalo de nuevo." };
}

function systemFailure(error: DbErrorLike): MutationFailure {
  const code = error.code ?? "";
  const message = (error.message ?? "").toLowerCase();

  if (code === "23505" || message.includes("duplicate key")) {
    return { message: "Ya existe un sistema con ese R:R. Usa otro objetivo o edita el existente." };
  }
  if (code === "23514" || message.includes("check constraint")) {
    return { message: "El R:R objetivo debe ser mayor que 0 (máximo 3 decimales)." };
  }
  if (isPermissionError(error)) {
    return { message: "No tienes permiso para crear sistemas operativos. Vuelve a iniciar sesión." };
  }
  console.error("[racha] Error guardando sistema:", code, error.message);
  return { message: "No pudimos guardar el sistema. Revisa tu conexión e inténtalo de nuevo." };
}

function assetFailure(error: DbErrorLike): MutationFailure {
  const code = error.code ?? "";
  const message = (error.message ?? "").toLowerCase();

  if (code === "23505" || message.includes("duplicate key") || message.includes("assets_simbolo_key")) {
    return { field: "simbolo", message: "Ya existe un activo con ese símbolo. El símbolo es único en el catálogo." };
  }
  if (code === "23514" || message.includes("check constraint")) {
    return { message: "El símbolo debe estar en mayúsculas, sin espacios, entre 1 y 20 caracteres." };
  }
  if (isPermissionError(error)) {
    return { message: "No tienes permiso para crear activos. Revisa los permisos de la tabla assets." };
  }
  console.error("[racha] Error guardando activo:", code, error.message);
  return { message: "No pudimos guardar el activo. Revisa tu conexión e inténtalo de nuevo." };
}

function systemAssetFailure(error: DbErrorLike): MutationFailure {
  const code = error.code ?? "";
  const message = (error.message ?? "").toLowerCase();
  if (code === "23505" || message.includes("duplicate key")) {
    return {
      message:
        "Ese activo ya tiene una sesión con esa etiqueta en este sistema. Usa otro nombre de sesión.",
    };
  }
  if (code === "23514" || message.includes("check constraint")) {
    return {
      message:
        "Revisa la etiqueta de sesión (1–60 caracteres), el orden intradía (entero) y el desplazamiento de jornada.",
    };
  }
  if (code === "23503" || message.includes("foreign key")) {
    return { message: "El activo o el sistema ya no existe. Recarga la página e inténtalo de nuevo." };
  }
  if (isPermissionError(error)) {
    return { message: "No tienes permiso para modificar los activos de este sistema." };
  }
  console.error("[racha] Error guardando activo del sistema:", code, error.message);
  return { message: "No pudimos guardar la configuración del activo. Revísala e inténtalo de nuevo." };
}

/* ========================================================================== */
/*  Contexto                                                                  */
/* ========================================================================== */

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function useWorkspace(): WorkspaceContextValue {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error("useWorkspace debe usarse dentro de WorkspaceProvider.");
  return context;
}

function requestedActiveFromBrowser(): { queryId: string | undefined; cookieId: string | null } {
  if (typeof window === "undefined") return { queryId: undefined, cookieId: null };
  return {
    queryId: new URLSearchParams(window.location.search).get("cuenta")?.trim() || undefined,
    cookieId: readClientCookie(ACTIVE_PORTFOLIO_COOKIE),
  };
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<WorkspaceState>(INITIAL_STATE);
  const stateRef = useRef(state);
  stateRef.current = state;

  const [liveSimulation, setLiveSimulation] = useState<LiveSimulationOverride | null>(null);
  const liveSimulationRef = useRef<LiveSimulationOverride | null>(null);
  liveSimulationRef.current = liveSimulation;

  const mutationRevision = useRef(0);
  const pendingMutationsRef = useRef(0);
  const refreshPromiseRef = useRef<Promise<void> | null>(null);
  const refreshAgainRef = useRef(false);
  const tempLinkIdRef = useRef(0);

  const nextTempLinkId = useCallback(() => {
    tempLinkIdRef.current -= 1;
    return tempLinkIdRef.current;
  }, []);

  /**
   * Vuelca la cuenta activa en cookie + URL sin pedir nada al servidor de
   * Next.js. `history.replaceState` está integrado con el router de la App.
   */
  const applyActivePortfolio = useCallback((nextId: string | null) => {
    writeClientActivePortfolioCookie(nextId);

    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (nextId) url.searchParams.set("cuenta", nextId);
      else url.searchParams.delete("cuenta");
      window.history.replaceState(
        window.history.state,
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
    }

    setState((current) => ({ ...current, activePortfolioId: nextId }));
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (refreshPromiseRef.current) {
      refreshAgainRef.current = true;
      return refreshPromiseRef.current;
    }

    const task = (async () => {
      do {
        refreshAgainRef.current = false;
        const revisionAtStart = mutationRevision.current;
        const supabase = getSupabaseBrowserClient();

        if (!supabase) {
          setState((current) => ({
            ...current,
            status: current.status === "ready" ? "ready" : "error",
            error: notConfiguredError(),
          }));
          return;
        }

        const outcome = await fetchWorkspaceSnapshot(supabase);

        if (outcome.kind === "unauthenticated") {
          setState((current) => ({
            ...current,
            status: "unauthenticated",
            error: null,
            portfolios: [],
            assets: [],
            systems: [],
            systemAssets: [],
            rules: [],
            trades: [],
            activePortfolioId: null,
          }));
          return;
        }

        if (outcome.kind === "error") {
          console.error("[racha] No se pudo refrescar el workspace:", outcome.error.message);
          if (stateRef.current.status !== "ready") {
            setState((current) => ({ ...current, status: "error", error: outcome.error }));
          }
          return;
        }

        // Si una mutación optimista ocurrió mientras llegaba esta respuesta, o
        // todavía hay escrituras en curso, la foto puede ser anterior a ellas.
        // La descartamos y esperamos a que terminen antes de volver a pedirla.
        if (revisionAtStart !== mutationRevision.current || pendingMutationsRef.current > 0) {
          refreshAgainRef.current = true;
          while (pendingMutationsRef.current > 0) {
            await new Promise((resolve) => setTimeout(resolve, 25));
          }
          continue;
        }

        setState((current) => {
          const { queryId, cookieId } = requestedActiveFromBrowser();
          const active = chooseActivePortfolio(
            outcome.data.portfolios,
            current.activePortfolioId,
            queryId,
            cookieId,
          );
          return {
            ...current,
            status: "ready",
            error: null,
            userEmail: outcome.userEmail,
            portfolios: outcome.data.portfolios,
            assets: outcome.data.assets,
            systems: outcome.data.systems,
            systemAssets: outcome.data.systemAssets,
            rules: outcome.data.rules,
            trades: outcome.data.trades,
            activePortfolioId: active?.id ?? null,
          };
        });
      } while (refreshAgainRef.current);
    })();

    refreshPromiseRef.current = task;
    try {
      await task;
    } finally {
      if (refreshPromiseRef.current === task) refreshPromiseRef.current = null;
    }
  }, []);

  useEffect(() => {
    void refreshWorkspace();
  }, [refreshWorkspace]);

  const setActivePortfolio = useCallback(
    (portfolioId: string) => {
      if (!stateRef.current.portfolios.some((portfolio) => portfolio.id === portfolioId)) return;
      applyActivePortfolio(portfolioId);
    },
    [applyActivePortfolio],
  );

  /* -------------------------- Simulación en vivo ------------------------- */

  const liveSimulationBase = useCallback((): LiveSimulationOverride | null => {
    const current = stateRef.current;
    const portfolio = current.portfolios.find(
      (candidate) => candidate.id === current.activePortfolioId,
    );
    if (!portfolio) return null;

    const live = liveSimulationRef.current;
    if (live && live.portfolioId === portfolio.id) return live;
    return {
      portfolioId: portfolio.id,
      riskFraction: savedSimulationRiskFraction(portfolio),
      compounding: Boolean(portfolio.interes_compuesto),
    };
  }, []);

  const setSimulationRiskFraction = useCallback(
    (riskFraction: number) => {
      const base = liveSimulationBase();
      if (!base) return;
      const next = clampRiskFraction(riskFraction);
      if (Math.abs(base.riskFraction - next) < 1e-9) return;

      const updated = { ...base, riskFraction: next };
      liveSimulationRef.current = updated;
      setLiveSimulation(updated);
    },
    [liveSimulationBase],
  );

  const setSimulationCompounding = useCallback(
    (compounding: boolean) => {
      const base = liveSimulationBase();
      if (!base) return;
      const next = Boolean(compounding);
      if (base.compounding === next) return;

      const updated = { ...base, compounding: next };
      liveSimulationRef.current = updated;
      setLiveSimulation(updated);
    },
    [liveSimulationBase],
  );

  const restoreSimulationSettings = useCallback(() => {
    liveSimulationRef.current = null;
    setLiveSimulation(null);
  }, []);

  const saveSimulationSettings = useCallback(async (): Promise<MutationResult> => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return { error: { message: notConfiguredError().message } };

    const current = stateRef.current;
    const original = current.portfolios.find(
      (portfolio) => portfolio.id === current.activePortfolioId,
    );
    if (!original) return { error: { message: "No hay una cuenta activa para guardar." } };

    const live =
      liveSimulationRef.current?.portfolioId === original.id
        ? liveSimulationRef.current
        : null;
    const propSettings = resolvePropFirmAccountSettings(original);
    const isPropFirm = propSettings.activa;
    const savedRisk = savedSimulationRiskFraction(original);
    const nextRisk = clampRiskFraction(live ? live.riskFraction : savedRisk);
    const nextCompounding = live ? live.compounding : original.interes_compuesto;

    if (nextRisk <= 0 || nextRisk > 1) {
      return {
        error: {
          message: "El riesgo por operación debe ser mayor que 0 % y como máximo 100 %.",
        },
      };
    }

    if (
      Math.abs(nextRisk - savedRisk) < 1e-9 &&
      nextCompounding === original.interes_compuesto
    ) {
      liveSimulationRef.current = null;
      setLiveSimulation(null);
      return { error: null };
    }

    // En una cuenta Prop Firm el riesgo editado en vivo pertenece a la etapa
    // actual: se guarda en su columna prop_riesgo_* sin pisar el riesgo de la
    // otra etapa. En una cuenta normal se guarda riesgo_por_operacion.
    const nextRiskPct = propRiskPercentFromFraction(nextRisk);
    const riskPatch = isPropFirm
      ? propSettings.faseActual === 3
        ? { prop_riesgo_fondeada_pct: nextRiskPct }
        : { prop_riesgo_evaluacion_pct: nextRiskPct }
      : { riesgo_por_operacion: nextRisk };

    const optimistic: Portfolio = {
      ...original,
      ...riskPatch,
      interes_compuesto: nextCompounding,
    };

    pendingMutationsRef.current += 1;
    mutationRevision.current += 1;
    setState((last) => ({
      ...last,
      portfolios: last.portfolios.map((portfolio) =>
        portfolio.id === original.id ? optimistic : portfolio,
      ),
    }));

    const rollback = () => {
      mutationRevision.current += 1;
      setState((last) => ({
        ...last,
        portfolios: last.portfolios.map((portfolio) =>
          portfolio.id === original.id ? original : portfolio,
        ),
      }));
    };

    try {
      const { data, error } = await supabase
        .from("portfolios")
        .update({
          ...riskPatch,
          interes_compuesto: nextCompounding,
        })
        .eq("id", original.id)
        .select("id");

      if (error || !data || data.length === 0) {
        rollback();
        return {
          error: error
            ? portfolioFailure(error)
            : { message: "La cuenta ya no existe. Recarga la página." },
        };
      }

      liveSimulationRef.current = null;
      setLiveSimulation(null);
      void refreshWorkspace();
      return { error: null };
    } catch (caught) {
      console.error("[racha] Error inesperado guardando la simulación en la cuenta:", caught);
      rollback();
      return {
        error: {
          message: "No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo.",
        },
      };
    } finally {
      pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
    }
  }, [refreshWorkspace]);

  /* ------------------------------ Trades ------------------------------- */

  const createTrade = useCallback(
    async (input: TradeWriteInput): Promise<MutationResult> => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return { error: { message: notConfiguredError().message } };

      const id = crypto.randomUUID();
      const current = stateRef.current;
      const configured = current.systemAssets.find(
        (candidate) => candidate.id === input.system_asset_id,
      );
      if (
        !configured ||
        configured.system_id !== input.system_id ||
        configured.asset_id !== input.asset_id
      ) {
        return {
          error: {
            message:
              "La sesión configurada para este activo ya no existe. Cierra el formulario y recarga la página.",
          },
        };
      }
      const asset = current.assets.find((candidate) => candidate.id === configured.asset_id) ?? null;
      const system = current.systems.find((candidate) => candidate.id === configured.system_id) ?? null;
      const optimistic: Trade = {
        id,
        ...input,
        system_id: configured.system_id,
        asset_id: configured.asset_id,
        system_asset_id: configured.id,
        sesion: configured.sesion,
        es_demo: false,
        imagen_url: null,
        created_at: new Date().toISOString(),
        asset: asset
          ? {
              id: asset.id,
              simbolo: asset.simbolo,
              orden_intradia: configured?.orden_intradia ?? 0,
            }
          : null,
        system: system
          ? {
              id: system.id,
              nombre: system.nombre,
              rr_objetivo: system.rr_objetivo,
              activo: system.activo,
            }
          : null,
      };

      pendingMutationsRef.current += 1;
      mutationRevision.current += 1;
      setState((current) => ({ ...current, trades: sortTrades([...current.trades, optimistic]) }));

      const rollback = () => {
        mutationRevision.current += 1;
        setState((current) => ({
          ...current,
          trades: current.trades.filter((trade) => trade.id !== id),
        }));
      };

      try {
        const { error } = await supabase.from("trades").insert({
          id,
          ...input,
          es_demo: false,
        });
        if (error) {
          rollback();
          return { error: tradeFailure(error) };
        }
        void refreshWorkspace();
        return { error: null };
      } catch (caught) {
        console.error("[racha] Error inesperado guardando operación:", caught);
        rollback();
        return { error: { message: "No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo." } };
      } finally {
        pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
      }
    },
    [refreshWorkspace],
  );

  const updateTrade = useCallback(
    async (tradeId: string, input: TradeUpdateInput): Promise<MutationResult> => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return { error: { message: notConfiguredError().message } };

      const current = stateRef.current;
      const original = current.trades.find((trade) => trade.id === tradeId);
      if (!original) {
        return { error: { message: "La operación ya no existe. Cierra el formulario y recarga la página." } };
      }

      const configured = current.systemAssets.find(
        (candidate) => candidate.id === input.system_asset_id,
      );
      if (
        !configured ||
        configured.system_id !== input.system_id ||
        configured.asset_id !== input.asset_id
      ) {
        return {
          error: {
            message:
              "La sesión configurada para este activo ya no existe. Cierra el formulario y recarga la página.",
          },
        };
      }
      const asset = current.assets.find((candidate) => candidate.id === configured.asset_id) ?? null;
      const system = current.systems.find((candidate) => candidate.id === configured.system_id) ?? null;
      const optimistic: Trade = {
        ...original,
        ...input,
        system_id: configured.system_id,
        asset_id: configured.asset_id,
        system_asset_id: configured.id,
        sesion: configured.sesion,
        asset: asset
          ? {
              id: asset.id,
              simbolo: asset.simbolo,
              orden_intradia: configured?.orden_intradia ?? 0,
            }
          : null,
        system: system
          ? {
              id: system.id,
              nombre: system.nombre,
              rr_objetivo: system.rr_objetivo,
              activo: system.activo,
            }
          : null,
      };

      pendingMutationsRef.current += 1;
      mutationRevision.current += 1;
      setState((current) => ({
        ...current,
        trades: sortTrades(current.trades.map((trade) => (trade.id === tradeId ? optimistic : trade))),
      }));

      const rollback = () => {
        mutationRevision.current += 1;
        setState((current) => ({
          ...current,
          trades: sortTrades(
            current.trades.map((trade) => (trade.id === tradeId ? original : trade)),
          ),
        }));
      };

      try {
        const { data, error } = await supabase
          .from("trades")
          .update(input)
          .eq("id", tradeId)
          .select("id");
        if (error) {
          rollback();
          return { error: tradeFailure(error) };
        }
        if (!data || data.length === 0) {
          rollback();
          return { error: { message: "La operación ya no existe. Cierra el formulario y recarga la página." } };
        }
        void refreshWorkspace();
        return { error: null };
      } catch (caught) {
        console.error("[racha] Error inesperado actualizando operación:", caught);
        rollback();
        return { error: { message: "No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo." } };
      } finally {
        pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
      }
    },
    [refreshWorkspace],
  );

  const deleteTrade = useCallback(
    async (tradeId: string): Promise<MutationResult> => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return { error: { message: notConfiguredError().message } };

      const original = stateRef.current.trades.find((trade) => trade.id === tradeId);
      if (!original) return { error: { message: "La operación ya no existe. Recarga la página." } };

      pendingMutationsRef.current += 1;
      mutationRevision.current += 1;
      setState((current) => ({
        ...current,
        trades: current.trades.filter((trade) => trade.id !== tradeId),
      }));

      const rollback = () => {
        mutationRevision.current += 1;
        setState((current) => ({
          ...current,
          trades: sortTrades([...current.trades.filter((trade) => trade.id !== tradeId), original]),
        }));
      };

      try {
        const { data, error } = await supabase
          .from("trades")
          .delete()
          .eq("id", tradeId)
          .select("id");
        if (error) {
          rollback();
          return { error: tradeDeleteFailure(error) };
        }
        if (!data || data.length === 0) {
          rollback();
          return { error: { message: "La operación ya no existe. Cierra este diálogo y recarga la página." } };
        }
        void refreshWorkspace();
        return { error: null };
      } catch (caught) {
        console.error("[racha] Error inesperado eliminando operación:", caught);
        rollback();
        return { error: { message: "No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo." } };
      } finally {
        pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
      }
    },
    [refreshWorkspace],
  );

  /* ------------------------------ Systems ------------------------------- */

  const createSystem = useCallback(
    async (input: SystemWriteInput): Promise<SystemMutationResult> => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return { error: { message: notConfiguredError().message } };

      const rr = Math.round(Number(input.rr_objetivo) * 1000) / 1000;
      if (!Number.isFinite(rr) || rr <= 0) {
        return { error: { message: "El R:R objetivo debe ser mayor que 0." } };
      }
      if (stateRef.current.systems.some((system) => Math.abs(system.rr_objetivo - rr) < 1e-9)) {
        return { error: { message: "Ya existe un sistema con ese R:R. Usa otro objetivo." } };
      }

      const id = crypto.randomUUID();
      const optimistic: System = {
        id,
        nombre: systemNameForRR(rr),
        rr_objetivo: rr,
        activo: true,
        created_at: new Date().toISOString(),
      };

      pendingMutationsRef.current += 1;
      mutationRevision.current += 1;
      setState((current) => ({ ...current, systems: sortSystems([...current.systems, optimistic]) }));

      const rollback = () => {
        mutationRevision.current += 1;
        setState((current) => ({
          ...current,
          systems: current.systems.filter((system) => system.id !== id),
        }));
      };

      try {
        const { data, error } = await supabase
          .from("systems")
          .insert({ id, nombre: optimistic.nombre, rr_objetivo: rr, activo: true })
          .select(SYSTEM_COLUMNS)
          .single();
        if (error || !data) {
          rollback();
          return { error: error ? systemFailure(error) : { message: "Supabase no devolvió el sistema guardado. Recarga la página." } };
        }
        const saved = normalizeSystemRow(data as Record<string, unknown>);
        mutationRevision.current += 1;
        setState((current) => ({
          ...current,
          systems: sortSystems(current.systems.map((system) => (system.id === id ? saved : system))),
        }));
        void refreshWorkspace();
        return { error: null, systemId: id };
      } catch (caught) {
        console.error("[racha] Error inesperado creando sistema:", caught);
        rollback();
        return { error: { message: "No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo." } };
      } finally {
        pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
      }
    },
    [refreshWorkspace],
  );

  const setSystemActive = useCallback(
    async (systemId: string, active: boolean): Promise<MutationResult> => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return { error: { message: notConfiguredError().message } };

      const original = stateRef.current.systems.find((system) => system.id === systemId);
      if (!original) return { error: { message: "El sistema ya no existe. Recarga la página." } };

      pendingMutationsRef.current += 1;
      mutationRevision.current += 1;
      setState((current) => ({
        ...current,
        systems: current.systems.map((system) =>
          system.id === systemId ? { ...system, activo: active } : system,
        ),
        trades: current.trades.map((trade) =>
          trade.system_id === systemId && trade.system
            ? { ...trade, system: { ...trade.system, activo: active } }
            : trade,
        ),
      }));

      const rollback = () => {
        mutationRevision.current += 1;
        setState((current) => ({
          ...current,
          systems: current.systems.map((system) =>
            system.id === systemId ? { ...system, activo: original.activo } : system,
          ),
          trades: current.trades.map((trade) =>
            trade.system_id === systemId && trade.system
              ? { ...trade, system: { ...trade.system, activo: original.activo } }
              : trade,
          ),
        }));
      };

      try {
        const { data, error } = await supabase
          .from("systems")
          .update({ activo: active })
          .eq("id", systemId)
          .select("id");
        if (error || !data || data.length === 0) {
          rollback();
          return { error: error ? systemFailure(error) : { message: "El sistema ya no existe. Recarga la página." } };
        }
        void refreshWorkspace();
        return { error: null };
      } catch (caught) {
        console.error("[racha] Error inesperado actualizando sistema:", caught);
        rollback();
        return { error: { message: "No pudimos conectar con Supabase. El sistema no cambió de estado." } };
      } finally {
        pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
      }
    },
    [refreshWorkspace],
  );

  /* ------------------------------- Assets ------------------------------- */

  const createAsset = useCallback(
    async (input: AssetWriteInput): Promise<AssetMutationResult> => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return { error: { message: notConfiguredError().message } };

      const simbolo = input.simbolo.trim().toUpperCase();
      if (!simbolo) return { error: { field: "simbolo", message: "Escribe el símbolo del activo." } };
      if (stateRef.current.assets.some((asset) => asset.simbolo === simbolo)) {
        return { error: { field: "simbolo", message: "Ya existe un activo con ese símbolo." } };
      }

      const tempId = nextTempLinkId();
      const optimistic: Asset = { id: tempId, simbolo };

      pendingMutationsRef.current += 1;
      mutationRevision.current += 1;
      setState((current) => ({ ...current, assets: sortAssets([...current.assets, optimistic]) }));

      const rollback = () => {
        mutationRevision.current += 1;
        setState((current) => ({
          ...current,
          assets: current.assets.filter((asset) => asset.id !== tempId),
        }));
      };

      try {
        const { data, error } = await supabase
          .from("assets")
          .insert({ simbolo })
          .select(ASSET_COLUMNS)
          .single();
        if (error || !data) {
          rollback();
          return {
            error: error
              ? assetFailure(error)
              : { message: "Supabase no devolvió el activo guardado. Recarga la página para ver el resultado." },
          };
        }

        const saved = normalizeAssetRow(data as Record<string, unknown>);
        mutationRevision.current += 1;
        setState((current) => ({
          ...current,
          assets: sortAssets(
            current.assets.map((asset) => (asset.id === tempId ? saved : asset)),
          ),
        }));
        void refreshWorkspace();
        return { error: null, assetId: saved.id };
      } catch (caught) {
        console.error("[racha] Error inesperado guardando activo:", caught);
        rollback();
        return { error: { message: "No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo." } };
      } finally {
        pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
      }
    },
    [nextTempLinkId, refreshWorkspace],
  );

  const addSystemAsset = useCallback(
    async (
      systemId: string,
      assetId: number,
      input: SystemAssetWriteInput,
    ): Promise<MutationResult> => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return { error: { message: notConfiguredError().message } };

      const sesion = normalizeSessionLabel(input.sesion);
      const sesionError = sessionLabelError(sesion);
      if (sesionError) return { error: { message: sesionError } };

      const current = stateRef.current;
      let asset = current.assets.find((candidate) => candidate.id === assetId);
      if (!asset) {
        // Un símbolo recién creado puede no estar aún en el snapshot de React
        // (createAsset + addSystemAsset se encadenan). Lo leemos de Supabase
        // antes de construir la fila optimista del sistema.
        const { data, error } = await supabase
          .from("assets")
          .select(ASSET_COLUMNS)
          .eq("id", assetId)
          .single();
        if (error || !data) {
          return { error: { message: "El activo ya no existe en el catálogo." } };
        }
        asset = normalizeAssetRow(data as Record<string, unknown>);
        setState((state) => ({
          ...state,
          assets: state.assets.some((candidate) => candidate.id === assetId)
            ? state.assets
            : sortAssets([...state.assets, asset as Asset]),
        }));
      }
      if (
        current.systemAssets.some(
          (configured) =>
            configured.system_id === systemId &&
            configured.asset_id === assetId &&
            normalizeSessionLabel(configured.sesion) === sesion,
        )
      ) {
        return {
          error: {
            message: `Ese activo ya tiene una sesión «${sesion}» en este sistema. Elige otra etiqueta para añadir un horario distinto.`,
          },
        };
      }

      const tempId = nextTempLinkId();
      const optimistic: SystemAsset = {
        id: tempId,
        system_id: systemId,
        asset_id: assetId,
        sesion,
        desplazamiento_dia: input.desplazamiento_dia === 1 ? 1 : 0,
        orden_intradia: input.orden_intradia,
        asset,
      };

      pendingMutationsRef.current += 1;
      mutationRevision.current += 1;
      setState((current) => ({
        ...current,
        systemAssets: sortSystemAssets([...current.systemAssets, optimistic]),
      }));

      const rollback = () => {
        mutationRevision.current += 1;
        setState((current) => ({
          ...current,
          systemAssets: current.systemAssets.filter((configured) => configured.id !== tempId),
        }));
      };

      try {
        const { data, error } = await supabase
          .from("system_assets")
          .insert({
            system_id: systemId,
            asset_id: assetId,
            sesion: optimistic.sesion,
            desplazamiento_dia: optimistic.desplazamiento_dia,
            orden_intradia: input.orden_intradia,
          })
          .select("id, system_id, asset_id, sesion, desplazamiento_dia, orden_intradia")
          .single();
        if (error || !data) {
          rollback();
          return {
            error: error
              ? systemAssetFailure(error)
              : { message: "Supabase no devolvió el activo configurado. Recarga la página." },
          };
        }
        const row = data as Record<string, unknown>;
        const saved: SystemAsset = {
          id: toNumber(row.id),
          system_id: String(row.system_id),
          asset_id: toNumber(row.asset_id),
          sesion: normalizeSessionLabel(String(row.sesion ?? "")) || "Única",
          desplazamiento_dia: toNumber(row.desplazamiento_dia) === 1 ? 1 : 0,
          orden_intradia: toNumber(row.orden_intradia),
          asset,
        };
        mutationRevision.current += 1;
        setState((current) => ({
          ...current,
          systemAssets: sortSystemAssets(
            current.systemAssets.map((configured) => (configured.id === tempId ? saved : configured)),
          ),
        }));
        void refreshWorkspace();
        return { error: null };
      } catch (caught) {
        console.error("[racha] Error inesperado añadiendo activo al sistema:", caught);
        rollback();
        return { error: { message: "No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo." } };
      } finally {
        pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
      }
    },
    [nextTempLinkId, refreshWorkspace],
  );

  const replaceSystemAssetEverywhere = useCallback((updated: SystemAsset) => {
    setState((current) => ({
      ...current,
      systemAssets: sortSystemAssets(
        current.systemAssets.map((configured) =>
          configured.id === updated.id ? updated : configured,
        ),
      ),
      trades: current.trades.map((trade) =>
        trade.asset && trade.system_asset_id === updated.id
          ? {
              ...trade,
              sesion: updated.sesion,
              asset: { ...trade.asset, orden_intradia: updated.orden_intradia },
            }
          : trade,
      ),
    }));
  }, []);

  const updateSystemAsset = useCallback(
    async (
      systemAssetId: number,
      input: SystemAssetWriteInput,
    ): Promise<MutationResult> => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return { error: { message: notConfiguredError().message } };

      const original = stateRef.current.systemAssets.find(
        (configured) => configured.id === systemAssetId,
      );
      if (!original) return { error: { message: "La configuración del activo ya no existe. Recarga la página." } };

      const sesion = normalizeSessionLabel(input.sesion);
      const sesionError = sessionLabelError(sesion);
      if (sesionError) return { error: { message: sesionError } };
      if (
        stateRef.current.systemAssets.some(
          (configured) =>
            configured.id !== original.id &&
            configured.system_id === original.system_id &&
            configured.asset_id === original.asset_id &&
            normalizeSessionLabel(configured.sesion) === sesion,
        )
      ) {
        return {
          error: {
            message: `${original.asset.simbolo} ya tiene una sesión «${sesion}» en este sistema. Usa otra etiqueta.`,
          },
        };
      }

      const optimistic: SystemAsset = {
        ...original,
        sesion,
        desplazamiento_dia: input.desplazamiento_dia === 1 ? 1 : 0,
        orden_intradia: input.orden_intradia,
      };

      pendingMutationsRef.current += 1;
      mutationRevision.current += 1;
      replaceSystemAssetEverywhere(optimistic);

      const rollback = () => {
        mutationRevision.current += 1;
        replaceSystemAssetEverywhere(original);
      };

      try {
        const { data, error } = await supabase
          .from("system_assets")
          .update({
            sesion: optimistic.sesion,
            desplazamiento_dia: optimistic.desplazamiento_dia,
            orden_intradia: optimistic.orden_intradia,
          })
          .eq("id", systemAssetId)
          .select("id");
        if (error || !data || data.length === 0) {
          rollback();
          return {
            error: error
              ? systemAssetFailure(error)
              : { message: "La configuración del activo ya no existe. Recarga la página." },
          };
        }
        void refreshWorkspace();
        return { error: null };
      } catch (caught) {
        console.error("[racha] Error inesperado actualizando activo del sistema:", caught);
        rollback();
        return { error: { message: "No pudimos conectar con Supabase. La configuración no cambió." } };
      } finally {
        pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
      }
    },
    [refreshWorkspace, replaceSystemAssetEverywhere],
  );

  const removeSystemAsset = useCallback(
    async (systemAssetId: number): Promise<MutationResult> => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return { error: { message: notConfiguredError().message } };

      const current = stateRef.current;
      const original = current.systemAssets.find((configured) => configured.id === systemAssetId);
      if (!original) return { error: { message: "El activo del sistema ya no existe. Recarga la página." } };

      const originalRules = current.rules.filter(
        (rule) => rule.system_asset_id === original.id,
      );

      pendingMutationsRef.current += 1;
      mutationRevision.current += 1;
      setState((current) => ({
        ...current,
        systemAssets: current.systemAssets.filter((configured) => configured.id !== systemAssetId),
        rules: current.rules.filter((rule) => rule.system_asset_id !== original.id),
      }));

      const rollback = () => {
        mutationRevision.current += 1;
        setState((current) => ({
          ...current,
          systemAssets: sortSystemAssets([...current.systemAssets, original]),
          rules: [...current.rules.filter((rule) => !originalRules.some((item) => item.id === rule.id)), ...originalRules],
        }));
      };

      try {
        const { data, error } = await supabase
          .from("system_assets")
          .delete()
          .eq("id", systemAssetId)
          .select("id");
        if (error || !data || data.length === 0) {
          rollback();
          return {
            error: error
              ? {
                  message:
                    error.code === "23503"
                      ? "No se puede quitar esta sesión porque tiene operaciones en la Bitácora. El historial se conserva; primero elimina o reasigna esas operaciones."
                      : "No se pudo quitar esta sesión del sistema. Revisa tu sesión e inténtalo de nuevo.",
                }
              : { message: "El activo del sistema ya no existe. Recarga la página." },
          };
        }
        void refreshWorkspace();
        return { error: null };
      } catch (caught) {
        console.error("[racha] Error inesperado quitando activo del sistema:", caught);
        rollback();
        return { error: { message: "No pudimos conectar con Supabase. El activo sigue en el sistema." } };
      } finally {
        pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
      }
    },
    [refreshWorkspace],
  );

  /* ------------------------------- Rules -------------------------------- */

  const setSimulation = useCallback(
    async (ruleId: number, active: boolean): Promise<MutationResult> => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return { error: { message: notConfiguredError().message } };

      const original = stateRef.current.rules.find((rule) => rule.id === ruleId);
      if (!original) return { error: { message: "La regla de esta cuenta ya no existe. Recarga la página." } };

      pendingMutationsRef.current += 1;
      mutationRevision.current += 1;
      setState((current) => ({
        ...current,
        rules: current.rules.map((rule) =>
          rule.id === ruleId ? { ...rule, incluido_en_simulacion: active } : rule,
        ),
      }));

      const rollback = () => {
        mutationRevision.current += 1;
        setState((current) => ({
          ...current,
          rules: current.rules.map((rule) =>
            rule.id === ruleId
              ? { ...rule, incluido_en_simulacion: original.incluido_en_simulacion }
              : rule,
          ),
        }));
      };

      try {
        const { data, error } = await supabase
          .from("portfolio_rules")
          .update({ incluido_en_simulacion: active })
          .eq("id", ruleId)
          .eq("portfolio_id", original.portfolio_id)
          .select("id");
        if (error || !data || data.length === 0) {
          rollback();
          return {
            error: {
              message: error
                ? "No se pudo guardar el cambio de simulación. Revisa tu sesión e inténtalo de nuevo."
                : "La regla de esta cuenta ya no existe. Recarga la página.",
            },
          };
        }
        void refreshWorkspace();
        return { error: null };
      } catch (caught) {
        console.error("[racha] Error inesperado actualizando simulación:", caught);
        rollback();
        return { error: { message: "No pudimos conectar con Supabase. El par no cambió de estado." } };
      } finally {
        pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
      }
    },
    [refreshWorkspace],
  );

  /* ----------------------------- Portfolios ----------------------------- */

  const validPairs = useCallback((pairs: readonly PortfolioRuleInput[]): PortfolioRuleInput[] => {
    const current = stateRef.current;
    const seen = new Set<string>();
    const result: PortfolioRuleInput[] = [];
    for (const pair of pairs) {
      const key = rulePairKey(pair);
      if (seen.has(key)) continue;
      const configured = current.systemAssets.find(
        (configured) =>
          configured.id === pair.system_asset_id &&
          configured.system_id === pair.system_id &&
          configured.asset_id === pair.asset_id,
      );
      if (!configured) continue;
      seen.add(key);
      result.push({
        system_id: configured.system_id,
        asset_id: configured.asset_id,
        system_asset_id: configured.id,
      });
    }
    return result;
  }, []);

  const makeOptimisticRule = useCallback(
    (portfolioId: string, pair: PortfolioRuleInput): PortfolioRule => ({
      id: nextTempLinkId(),
      portfolio_id: portfolioId,
      system_id: pair.system_id,
      asset_id: pair.asset_id,
      system_asset_id: pair.system_asset_id,
      incluido_en_simulacion: true,
      created_at: new Date().toISOString(),
    }),
    [nextTempLinkId],
  );

  const createPortfolio = useCallback(
    async (
      input: PortfolioWriteInput,
      pairs: PortfolioRuleInput[],
    ): Promise<MutationResult> => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return { error: { message: notConfiguredError().message } };

      const id = crypto.randomUUID();
      const previousActive = stateRef.current.activePortfolioId;
      const wantedPairs = validPairs(pairs);
      const normalizedInput: PortfolioWriteInput = {
        ...input,
        prop_fecha_inicio_etapa: input.es_prop_firm
          ? normalizePortfolioStartDate(input.prop_fecha_inicio_etapa)
          : null,
      };
      const optimisticPortfolio: Portfolio = {
        id,
        ...normalizedInput,
        es_demo: false,
        created_at: new Date().toISOString(),
      };
      const optimisticRules = wantedPairs.map((pair) => makeOptimisticRule(id, pair));

      pendingMutationsRef.current += 1;
      mutationRevision.current += 1;
      setState((current) => ({
        ...current,
        portfolios: sortPortfolios([...current.portfolios, optimisticPortfolio]),
        rules: [...current.rules, ...optimisticRules],
      }));
      applyActivePortfolio(id);

      const rollback = () => {
        mutationRevision.current += 1;
        setState((current) => ({
          ...current,
          portfolios: current.portfolios.filter((portfolio) => portfolio.id !== id),
          rules: current.rules.filter((rule) => rule.portfolio_id !== id),
        }));
        applyActivePortfolio(previousActive);
      };

      try {
        const { data: created, error: createError } = await supabase
          .from("portfolios")
          .insert({ id, ...normalizedInput, es_demo: false })
          .select(PORTFOLIO_COLUMNS)
          .single();

        if (createError || !created) {
          rollback();
          return {
            error: createError
              ? portfolioFailure(createError)
              : { message: "Supabase no devolvió la cuenta creada. Recarga la página para ver el resultado." },
          };
        }

        if (wantedPairs.length > 0) {
          const { error: ruleError } = await supabase.from("portfolio_rules").insert(
            wantedPairs.map((pair) => ({
              portfolio_id: id,
              system_id: pair.system_id,
              asset_id: pair.asset_id,
              system_asset_id: pair.system_asset_id,
              incluido_en_simulacion: true,
            })),
          );
          if (ruleError) {
            const { error: rollbackError } = await supabase.from("portfolios").delete().eq("id", id);
            rollback();
            if (rollbackError) void refreshWorkspace();
            return {
              error: {
                message: !rollbackError
                  ? "No se pudieron asignar los pares activo + sistema, así que la cuenta no se creó. Inténtalo de nuevo."
                  : "La cuenta se creó, pero no se pudieron asignar sus pares. Búscala en la lista y edítala para completarla.",
              },
            };
          }
        }

        const normalized = normalizePortfolioRow(created as Record<string, unknown>);
        mutationRevision.current += 1;
        setState((current) => ({
          ...current,
          portfolios: sortPortfolios(
            current.portfolios.map((portfolio) => (portfolio.id === id ? normalized : portfolio)),
          ),
        }));
        void refreshWorkspace();
        return { error: null };
      } catch (caught) {
        console.error("[racha] Error inesperado guardando cuenta:", caught);
        rollback();
        return { error: { message: "No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo." } };
      } finally {
        pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
      }
    },
    [applyActivePortfolio, makeOptimisticRule, refreshWorkspace, validPairs],
  );

  const updatePortfolio = useCallback(
    async (
      portfolioId: string,
      input: PortfolioWriteInput,
      pairs: PortfolioRuleInput[],
    ): Promise<MutationResult> => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return { error: { message: notConfiguredError().message } };

      const current = stateRef.current;
      const originalPortfolio = current.portfolios.find((portfolio) => portfolio.id === portfolioId);
      if (!originalPortfolio) return { error: { message: "La cuenta ya no existe. Recarga la página." } };

      const wantedPairs = validPairs(pairs);
      const wantedKeys = new Set(wantedPairs.map((pair) => rulePairKey(pair)));
      const originalRules = current.rules.filter((rule) => rule.portfolio_id === portfolioId);
      const existingKeys = new Set(
        originalRules.map((rule) => rulePairKey(rule)),
      );
      const removeIds = originalRules
        .filter((rule) => !wantedKeys.has(rulePairKey(rule)))
        .map((rule) => rule.id);
      const addPairs = wantedPairs.filter(
        (pair) => !existingKeys.has(rulePairKey(pair)),
      );
      const optimisticRules = addPairs.map((pair) => makeOptimisticRule(portfolioId, pair));
      // Al cambiar Fase 1 → Fase 2 → Fondeada la nueva etapa arranca hoy. El
      // formulario ya lo propone; aquí se garantiza también para cualquier
      // llamada directa que olvide enviar `prop_fecha_inicio_etapa`.
      const stageChanged =
        originalPortfolio.es_prop_firm &&
        input.es_prop_firm &&
        resolvePropFirmAccountSettings(originalPortfolio).faseActual !==
          resolvePropFirmAccountSettings(input).faseActual;
      const requestedStageStart = normalizePortfolioStartDate(input.prop_fecha_inicio_etapa);
      const normalizedInput: PortfolioWriteInput = {
        ...input,
        prop_fecha_inicio_etapa: input.es_prop_firm
          ? stageChanged && !requestedStageStart
            ? getBogotaDateTime(new Date()).date
            : requestedStageStart
          : null,
      };
      const optimistic = { ...originalPortfolio, ...normalizedInput };

      pendingMutationsRef.current += 1;
      mutationRevision.current += 1;
      setState((current) => ({
        ...current,
        portfolios: current.portfolios.map((portfolio) =>
          portfolio.id === portfolioId ? optimistic : portfolio,
        ),
        rules: [
          ...current.rules.filter(
            (rule) =>
              rule.portfolio_id !== portfolioId ||
              wantedKeys.has(rulePairKey(rule)),
          ),
          ...optimisticRules,
        ],
      }));

      const rollbackAll = () => {
        mutationRevision.current += 1;
        setState((current) => ({
          ...current,
          portfolios: current.portfolios.map((portfolio) =>
            portfolio.id === portfolioId ? originalPortfolio : portfolio,
          ),
          rules: [
            ...current.rules.filter((rule) => rule.portfolio_id !== portfolioId),
            ...originalRules,
          ],
        }));
      };

      try {
        const { data, error: updateError } = await supabase
          .from("portfolios")
          .update(normalizedInput)
          .eq("id", portfolioId)
          .select("id");
        if (updateError || !data || data.length === 0) {
          rollbackAll();
          return {
            error: updateError
              ? portfolioFailure(updateError)
              : { message: "La cuenta ya no existe. Recarga la página." },
          };
        }

        let ruleSyncError: DbErrorLike | null = null;
        if (removeIds.length > 0) {
          const { error } = await supabase.from("portfolio_rules").delete().in("id", removeIds);
          if (error) ruleSyncError = error;
        }
        if (!ruleSyncError && addPairs.length > 0) {
          const { error } = await supabase.from("portfolio_rules").insert(
            addPairs.map((pair) => ({
              portfolio_id: portfolioId,
              system_id: pair.system_id,
              asset_id: pair.asset_id,
              system_asset_id: pair.system_asset_id,
              incluido_en_simulacion: true,
            })),
          );
          if (error) ruleSyncError = error;
        }

        if (ruleSyncError) {
          console.error("[racha] Error sincronizando reglas de cuenta:", ruleSyncError.message);
          void refreshWorkspace();
          return {
            error: {
              message:
                "Los datos de la cuenta se guardaron, pero no se pudieron actualizar todos sus pares activo + sistema. Vuelve a intentarlo para completar el cambio.",
            },
          };
        }

        if (portfolioId === stateRef.current.activePortfolioId) {
          liveSimulationRef.current = null;
          setLiveSimulation(null);
        }
        void refreshWorkspace();
        return { error: null };
      } catch (caught) {
        console.error("[racha] Error inesperado guardando cuenta:", caught);
        rollbackAll();
        return { error: { message: "No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo." } };
      } finally {
        pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
      }
    },
    [makeOptimisticRule, refreshWorkspace, validPairs],
  );

  const deletePortfolio = useCallback(
    async (portfolioId: string): Promise<MutationResult> => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return { error: { message: notConfiguredError().message } };

      const current = stateRef.current;
      const originalPortfolio = current.portfolios.find((portfolio) => portfolio.id === portfolioId);
      if (!originalPortfolio) return { error: { message: "La cuenta ya no existe. Recarga la página." } };

      const originalRules = current.rules.filter((rule) => rule.portfolio_id === portfolioId);
      // Una cuenta real NUNCA posee ni borra operaciones de la Bitácora Maestra.
      // Solo la cuenta demo se lleva sus propias operaciones marcadas `es_demo`.
      // Se reconoce también por nombre histórico: una demo creada antes de la
      // bandera `es_demo` debe limpiar igualmente las operaciones demo.
      const isDemoAccount = isDemoPortfolio(originalPortfolio);
      const originalDemoTrades = isDemoAccount
        ? current.trades.filter((trade) => trade.es_demo)
        : [];
      const previousActive = current.activePortfolioId;
      const wasActive = previousActive === portfolioId;
      const nextActive = wasActive
        ? current.portfolios.find((portfolio) => portfolio.id !== portfolioId)?.id ?? null
        : previousActive;

      pendingMutationsRef.current += 1;
      mutationRevision.current += 1;
      setState((current) => ({
        ...current,
        portfolios: current.portfolios.filter((portfolio) => portfolio.id !== portfolioId),
        rules: current.rules.filter((rule) => rule.portfolio_id !== portfolioId),
        trades: current.trades.filter(
          (trade) => !originalDemoTrades.some((demoTrade) => demoTrade.id === trade.id),
        ),
      }));
      if (wasActive) applyActivePortfolio(nextActive);

      const rollback = (restoreDemoTrades = true) => {
        mutationRevision.current += 1;
        setState((current) => ({
          ...current,
          portfolios: sortPortfolios([
            ...current.portfolios.filter((portfolio) => portfolio.id !== portfolioId),
            originalPortfolio,
          ]),
          rules: [
            ...current.rules.filter((rule) => rule.portfolio_id !== portfolioId),
            ...originalRules,
          ],
          trades: restoreDemoTrades
            ? sortTrades([...current.trades, ...originalDemoTrades])
            : current.trades,
          activePortfolioId: previousActive,
        }));
        applyActivePortfolio(previousActive);
      };

      let demoTradesPurged = false;
      try {
        // Primero se eliminan TODAS las operaciones `es_demo = true` y se
        // verifica en Supabase que quedaron en cero. Si esta limpieza falla, la
        // cuenta no se borra: así nunca quedan trades demo huérfanos.
        if (isDemoAccount) {
          const purge = await purgeAllDemoTrades(supabase);
          if (purge.error) {
            rollback();
            return { error: demoCleanupFailure(purge.error) };
          }
          demoTradesPurged = true;
        }

        const { data, error } = await supabase
          .from("portfolios")
          .delete()
          .eq("id", portfolioId)
          .select("id");
        if (error) {
          rollback(!demoTradesPurged);
          if (demoTradesPurged) void refreshWorkspace();
          return { error: portfolioDeleteFailure(error) };
        }
        if (!data || data.length === 0) {
          rollback(!demoTradesPurged);
          if (demoTradesPurged) void refreshWorkspace();
          return { error: { message: "La cuenta ya no existe. Cierra el diálogo y recarga la página." } };
        }

        void refreshWorkspace();
        return { error: null };
      } catch (caught) {
        console.error("[racha] Error inesperado eliminando cuenta:", caught);
        rollback(!demoTradesPurged);
        if (demoTradesPurged) void refreshWorkspace();
        return { error: { message: "No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo." } };
      } finally {
        pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
      }
    },
    [applyActivePortfolio, refreshWorkspace],
  );

  /* -------------------------------- Demo -------------------------------- */

  /**
   * Crea la cuenta demo y sus operaciones en la Bitácora Maestra. Los datos
   * demo quedan aislados por `es_demo`: ninguna cuenta real los lee. Al borrar
   * la cuenta demo se limpian también sus operaciones demo, nunca las reales.
   */
  const createDemoPortfolio = useCallback(async (): Promise<MutationResult> => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return { error: { message: notConfiguredError().message } };

    const current = stateRef.current;
    if (current.portfolios.some((portfolio) => isDemoPortfolio(portfolio))) {
      return {
        error: {
          message:
            "Ya existe una cuenta demo («Demo Algorítmica (Prueba)»). Elimínala antes de crear otra.",
        },
      };
    }

    const demoSystems = resolveDemoSystems(current.systems, current.systemAssets);
    if (demoSystems.length !== 2) {
      return {
        error: {
          message:
            "No se puede crear la demo: activa los sistemas base «Sistema 1:0.5» y «Sistema 1:0.75» en la Bitácora.",
        },
      };
    }
    for (const system of demoSystems) {
      if (system.assets.length !== DEMO_BASE_SYMBOLS.length) {
        const present = new Set(system.assets.map((asset) => asset.simbolo));
        const missing = DEMO_BASE_SYMBOLS.filter((symbol) => !present.has(symbol));
        return {
          error: {
            message: `No se puede crear la demo: a ${system.nombre} le faltan los activos base ${missing.join(", ")}.`,
          },
        };
      }
    }

    const portfolioId = crypto.randomUUID();
    let demoRows: DemoTradeInsert[];
    try {
      demoRows = buildDemoTrades({ systems: demoSystems, now: new Date() });
    } catch (caught) {
      console.error("[racha] No se pudieron construir los datos demo:", caught);
      return {
        error: { message: "No se pudieron construir las operaciones demo de ambos sistemas." },
      };
    }

    const cleanup = async () => {
      const { error: portfolioError } = await supabase
        .from("portfolios")
        .delete()
        .eq("id", portfolioId);
      const tradesPurge = await purgeAllDemoTrades(supabase);
      if (portfolioError || tradesPurge.error) {
        console.error(
          "[racha] Limpieza incompleta de la demo:",
          portfolioError?.message,
          tradesPurge.error?.message,
        );
      }
      void refreshWorkspace();
    };

    try {
      // Restos de una demo anterior que haya quedado sin cuenta asociada.
      const previousPurge = await purgeAllDemoTrades(supabase);
      if (previousPurge.error) {
        return { error: { message: "No se pudieron limpiar restos de una demo anterior. Recarga e inténtalo de nuevo." } };
      }

      const { error: createError } = await supabase
        .from("portfolios")
        .insert({
          id: portfolioId,
          nombre: DEMO_PORTFOLIO_NAME,
          ...DEMO_PORTFOLIO_CONFIG,
          es_demo: true,
        })
        .select("id")
        .single();
      if (createError) return { error: portfolioFailure(createError) };

      const demoPairs = demoSystems.flatMap((system) =>
        system.assets.map((asset) => ({
          system_id: system.id,
          asset_id: asset.asset_id,
          system_asset_id: asset.system_asset_id,
        })),
      );
      const { error: ruleError } = await supabase.from("portfolio_rules").insert(
        demoPairs.map((pair) => ({
          portfolio_id: portfolioId,
          system_id: pair.system_id,
          asset_id: pair.asset_id,
          system_asset_id: pair.system_asset_id,
          incluido_en_simulacion: true,
        })),
      );
      if (ruleError) {
        console.error("[racha] Error asignando pares de la demo:", ruleError.code, ruleError.message);
        await cleanup();
        return {
          error: {
            message: "No se pudo crear la cuenta demo: fallaron sus reglas de pares activo + sistema. No se guardó ninguna operación.",
          },
        };
      }

      const { error: tradesError } = await supabase.from("trades").insert(demoRows);
      if (tradesError) {
        console.error("[racha] Error insertando trades de la demo:", tradesError.code, tradesError.message);
        await cleanup();
        return {
          error: {
            message: `No se pudieron guardar las ${DEMO_TRADE_COUNT} operaciones demo. La cuenta temporal se eliminó; inténtalo de nuevo.`,
          },
        };
      }

      applyActivePortfolio(portfolioId);
      await refreshWorkspace();
      return { error: null };
    } catch (caught) {
      console.error("[racha] Error inesperado creando la cuenta demo:", caught);
      try {
        await cleanup();
      } catch (cleanupCaught) {
        console.error("[racha] Error limpiando la cuenta demo incompleta:", cleanupCaught);
      }
      return { error: { message: "No pudimos conectar con Supabase. No se guardó la cuenta demo." } };
    }
  }, [applyActivePortfolio, refreshWorkspace]);

  /**
   * Botón de emergencia de Ajustes: borra todas las operaciones `es_demo = true`
   * y las cuentas demo del usuario, incluso si ya no existe ninguna cuenta demo
   * que las acompañe. Comprueba la limpieza contra Supabase antes de informar
   * éxito y nunca toca registros reales.
   */
  const purgeDemoData = useCallback(async (): Promise<DemoCleanupResult> => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      return {
        error: { message: notConfiguredError().message },
        removedTrades: 0,
        removedPortfolios: 0,
      };
    }

    const current = stateRef.current;
    const demoPortfolios = current.portfolios.filter((portfolio) => isDemoPortfolio(portfolio));
    const demoPortfolioIds = new Set(demoPortfolios.map((portfolio) => portfolio.id));
    const demoTrades = current.trades.filter((trade) => trade.es_demo);
    const originalRules = current.rules.filter((rule) => demoPortfolioIds.has(rule.portfolio_id));

    const previousActive = current.activePortfolioId;
    const activeWasDemo = previousActive !== null && demoPortfolioIds.has(previousActive);
    const nextActive = activeWasDemo
      ? current.portfolios.find((portfolio) => !demoPortfolioIds.has(portfolio.id))?.id ?? null
      : previousActive;

    pendingMutationsRef.current += 1;
    mutationRevision.current += 1;
    setState((current) => ({
      ...current,
      portfolios: current.portfolios.filter((portfolio) => !demoPortfolioIds.has(portfolio.id)),
      rules: current.rules.filter((rule) => !demoPortfolioIds.has(rule.portfolio_id)),
      trades: current.trades.filter((trade) => !trade.es_demo),
    }));
    if (activeWasDemo) applyActivePortfolio(nextActive);

    const rollback = (restoreDemoTrades = true) => {
      mutationRevision.current += 1;
      setState((current) => ({
        ...current,
        portfolios: sortPortfolios([
          ...current.portfolios.filter((portfolio) => !demoPortfolioIds.has(portfolio.id)),
          ...demoPortfolios,
        ]),
        rules: [
          ...current.rules.filter((rule) => !demoPortfolioIds.has(rule.portfolio_id)),
          ...originalRules,
        ],
        trades: restoreDemoTrades
          ? sortTrades([...current.trades, ...demoTrades])
          : current.trades,
        activePortfolioId: previousActive,
      }));
      applyActivePortfolio(previousActive);
    };

    let demoTradesPurged = false;
    try {
      // Las operaciones van primero: si no se pueden limpiar (o queda alguna),
      // no se borran cuentas demo y el usuario ve el error.
      const purge = await purgeAllDemoTrades(supabase);
      if (purge.error) {
        rollback();
        return {
          error: demoCleanupFailure(purge.error),
          removedTrades: 0,
          removedPortfolios: 0,
        };
      }
      demoTradesPurged = true;

      // Se borran por bandera y por nombre histórico, no solo por los IDs que
      // haya cargados el cliente: así también desaparecen cuentas demo que no
      // estuvieran en la foto local (p. ej. truncada por el límite de filas).
      let removedPortfolios = 0;
      const deleteDemoPortfolios = async (column: "es_demo" | "nombre", value: boolean | string) => {
        const { data, error } = await supabase
          .from("portfolios")
          .delete()
          .eq(column, value)
          .select("id");
        if (error) {
          console.error("[racha] Error eliminando cuentas demo:", error.code, error.message);
          return false;
        }
        removedPortfolios += data?.length ?? 0;
        return true;
      };
      if (
        !(await deleteDemoPortfolios("es_demo", true)) ||
        !(await deleteDemoPortfolios("nombre", DEMO_PORTFOLIO_NAME))
      ) {
        rollback(false);
        void refreshWorkspace();
        return {
          error: {
            message: `Se eliminaron ${purge.removed} operaciones demo, pero no se pudieron eliminar todas las cuentas demo. Vuelve a intentarlo.`,
          },
          removedTrades: purge.removed,
          removedPortfolios,
        };
      }

      void refreshWorkspace();
      return {
        error: null,
        removedTrades: purge.removed,
        removedPortfolios,
      };
    } catch (caught) {
      console.error("[racha] Error inesperado limpiando datos demo:", caught);
      rollback(!demoTradesPurged);
      if (demoTradesPurged) void refreshWorkspace();
      return {
        error: { message: "No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo." },
        removedTrades: 0,
        removedPortfolios: 0,
      };
    } finally {
      pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
    }
  }, [applyActivePortfolio, refreshWorkspace]);

  const activePortfolio = useMemo(
    () => state.portfolios.find((portfolio) => portfolio.id === state.activePortfolioId) ?? null,
    [state.portfolios, state.activePortfolioId],
  );

  // Al cambiar de cuenta se vuelve a inicializar la simulación con los valores
  // guardados de esa cuenta; nunca se arrastra el riesgo editado de otra.
  useEffect(() => {
    liveSimulationRef.current = null;
    setLiveSimulation(null);
  }, [activePortfolio?.id]);

  const defaultSimulationRiskFraction = useMemo(
    () => (activePortfolio ? savedSimulationRiskFraction(activePortfolio) : 0),
    [activePortfolio],
  );

  const simulationPortfolio = useMemo<Portfolio | null>(() => {
    if (!activePortfolio) return null;
    const live =
      liveSimulation && liveSimulation.portfolioId === activePortfolio.id
        ? liveSimulation
        : null;

    if (!resolvePropFirmAccountSettings(activePortfolio).activa) {
      if (!live) return activePortfolio;
      return {
        ...activePortfolio,
        riesgo_por_operacion: live.riskFraction,
        interes_compuesto: live.compounding,
      };
    }

    // Cuenta Prop Firm: el motor aplica el riesgo de la etapa actual (Fase 1/2
    // → prop_riesgo_evaluacion_pct; Fondeada → prop_riesgo_fondeada_pct), con
    // fallback al riesgo general. La copia de simulación refleja ese riesgo en
    // la columna prop_* vigente para que insignia, Panel, Informes y PNG
    // muestren exactamente el riesgo aplicado (también el editado en vivo).
    const riskFraction = live
      ? live.riskFraction
      : defaultSimulationRiskFraction;
    const riskPct = propRiskPercentFromFraction(riskFraction);
    return {
      ...activePortfolio,
      // El motor de análisis filtra por `fecha_inicio`: para una cuenta Prop
      // Firm es el inicio de la etapa/ciclo vigente (COALESCE con la fecha
      // general), así no arrastra trades de fases ni retiros anteriores.
      fecha_inicio: resolveEffectivePortfolioStartDate(activePortfolio),
      riesgo_por_operacion: riskFraction,
      interes_compuesto: live ? live.compounding : activePortfolio.interes_compuesto,
      ...(activePortfolio.prop_fase_actual === 3
        ? { prop_riesgo_fondeada_pct: riskPct }
        : { prop_riesgo_evaluacion_pct: riskPct }),
    };
  }, [activePortfolio, liveSimulation, defaultSimulationRiskFraction]);

  const simulationRiskFraction = simulationPortfolio?.riesgo_por_operacion ?? 0;
  const simulationCompounding = simulationPortfolio?.interes_compuesto ?? false;
  const isSimulationDirty = Boolean(
    activePortfolio &&
      simulationPortfolio &&
      (Math.abs(simulationRiskFraction - defaultSimulationRiskFraction) > 1e-9 ||
        simulationPortfolio.interes_compuesto !== activePortfolio.interes_compuesto),
  );

  const activePortfolioRules = useMemo(
    () =>
      state.activePortfolioId
        ? state.rules.filter((rule) => rule.portfolio_id === state.activePortfolioId)
        : [],
    [state.rules, state.activePortfolioId],
  );

  const activeSimulationAssets = useMemo(
    () =>
      state.activePortfolioId
        ? buildSimulationAssetsForRules({
            rules: state.rules,
            systems: state.systems,
            systemAssets: state.systemAssets,
            portfolioId: state.activePortfolioId,
          })
        : [],
    [state.rules, state.systems, state.systemAssets, state.activePortfolioId],
  );

  const portfolioTrades = useMemo(
    () =>
      selectPortfolioTrades({
        trades: state.trades,
        rules: state.rules,
        systems: state.systems,
        portfolio: activePortfolio,
        onlyIncluded: true,
      }),
    [state.trades, state.rules, state.systems, activePortfolio],
  );

  const assignedPortfolioTrades = useMemo(
    () =>
      selectPortfolioTrades({
        trades: state.trades,
        rules: state.rules,
        systems: state.systems,
        portfolio: activePortfolio,
        onlyIncluded: false,
        // El motor aplica el corte por `fecha_inicio` y así puede informar
        // cuántas operaciones históricas quedaron excluidas de la cuenta.
        includeBeforeStart: true,
      }),
    [state.trades, state.rules, state.systems, activePortfolio],
  );

  const excludedHistoricalTrades = useMemo(() => {
    if (!activePortfolio) return 0;
    const effectiveStart = resolveEffectivePortfolioStartDate(activePortfolio);
    if (!effectiveStart) return 0;
    const allAccountTrades = selectPortfolioTrades({
      trades: state.trades,
      rules: state.rules,
      systems: state.systems,
      portfolio: activePortfolio,
      onlyIncluded: true,
      includeBeforeStart: true,
    });
    return allAccountTrades.filter(
      (trade) => !isTradeIncludedByPortfolioStartDate(trade, effectiveStart),
    ).length;
  }, [state.trades, state.rules, state.systems, activePortfolio]);

  const contextValue = useMemo<WorkspaceContextValue>(
    () => ({
      ...state,
      activePortfolio,
      simulationPortfolio,
      simulationRiskFraction,
      defaultSimulationRiskFraction,
      simulationCompounding,
      isSimulationDirty,
      activePortfolioRules,
      activeSimulationAssets,
      portfolioTrades,
      assignedPortfolioTrades,
      excludedHistoricalTrades,
      refreshWorkspace,
      setActivePortfolio,
      setSimulationRiskFraction,
      setSimulationCompounding,
      restoreSimulationSettings,
      saveSimulationSettings,
      createTrade,
      updateTrade,
      deleteTrade,
      createSystem,
      setSystemActive,
      createAsset,
      addSystemAsset,
      updateSystemAsset,
      removeSystemAsset,
      setSimulation,
      createPortfolio,
      updatePortfolio,
      deletePortfolio,
      createDemoPortfolio,
      purgeDemoData,
    }),
    [
      state,
      activePortfolio,
      simulationPortfolio,
      simulationRiskFraction,
      defaultSimulationRiskFraction,
      simulationCompounding,
      isSimulationDirty,
      activePortfolioRules,
      activeSimulationAssets,
      portfolioTrades,
      assignedPortfolioTrades,
      excludedHistoricalTrades,
      refreshWorkspace,
      setActivePortfolio,
      setSimulationRiskFraction,
      setSimulationCompounding,
      restoreSimulationSettings,
      saveSimulationSettings,
      createTrade,
      updateTrade,
      deleteTrade,
      createSystem,
      setSystemActive,
      createAsset,
      addSystemAsset,
      updateSystemAsset,
      removeSystemAsset,
      setSimulation,
      createPortfolio,
      updatePortfolio,
      deletePortfolio,
      createDemoPortfolio,
      purgeDemoData,
    ],
  );

  return <WorkspaceContext.Provider value={contextValue}>{children}</WorkspaceContext.Provider>;
}
