import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows, type PageErrorLike, type PageResult } from "./pagination";

// `imagen_url` no se usa en ninguna vista: no se pide al servidor.
export const TRADE_COLUMNS =
  "id, system_id, asset_id, system_asset_id, fecha_operativa, resultado_r, rr_planificado, etiqueta_ejecucion, notas, created_at, es_demo, asset:assets(id, simbolo), system:systems(id, nombre, rr_objetivo, activo), system_asset:system_assets(id, sesion, desplazamiento_dia, orden_intradia)";

export type TradeQueryRow = Record<string, unknown>;
export type TradeQueryError = PageErrorLike;

/**
 * Lee TODA la Bitácora Maestra del usuario paginando en lotes de 1,000 filas.
 *
 * El orden es determinista y termina en `id` (clave primaria única): así dos
 * filas con la misma fecha y `created_at` nunca quedan en un orden ambiguo
 * entre una página y la siguiente. Cada página se pide con `.range(from, to)`
 * sobre una consulta nueva, porque PostgREST corta cualquier `.select()` a
 * 1,000 filas aunque no se indique `.limit()`.
 */
export async function fetchAllTrades(
  supabase: SupabaseClient,
): Promise<PageResult<TradeQueryRow, TradeQueryError>> {
  return fetchAllRows<TradeQueryRow, TradeQueryError>((from, to) =>
    supabase
      .from("trades")
      .select(TRADE_COLUMNS)
      .order("fecha_operativa", { ascending: true })
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to),
  );
}
