import type { SystemAsset, Trade } from "../types/trading";
import { formatAssetSessionLabel, normalizeSessionLabel } from "./portfolio/session";

/**
 * Historial de la Bitácora filtrado por Activo · Sesión.
 *
 * Funciones puras y deterministas, sin Supabase ni DOM:
 *   · El filtro es estricto por `system_asset_id`: dos sesiones del mismo
 *     símbolo (p. ej. BTCUSD · Noche y BTCUSD · Día) nunca se mezclan, y una
 *     operación legada con `system_asset_id = 0` no entra al elegir una sesión.
 *   · El resumen de una sesión se calcula solo con las operaciones que reciba
 *     (ya filtradas por el sistema y los filtros visibles del historial). El
 *     Win Rate sigue la convención de toda la app: ganadas / total × 100; los
 *     BE cuentan como operaciones pero no como ganadas.
 */

export const SESSION_HISTORY_EPSILON = 1e-9;

export type SessionHistoryTradeLike = Pick<Trade, "system_asset_id" | "resultado_r">;

export type SessionHistorySummary = {
  total: number;
  wins: number;
  losses: number;
  breakeven: number;
  /** Porcentaje 0–100, o null cuando no hay operaciones. */
  winRate: number | null;
  /** Suma de R redondeada a 4 decimales para evitar ruido de coma flotante. */
  netR: number;
};

export type HistorySessionOption = {
  systemAssetId: number;
  /** Código visible de dos dígitos: «01» … «12». */
  code: string;
  /** Etiqueta «Activo · Sesión», p. ej. «XAUUSD · Noche (Asia)». */
  label: string;
};

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function roundR(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/**
 * Opciones del selector «Activo · Sesión» en orden intradía (el mismo orden y
 * numeración que la tira de chips del Cierre Diario): orden_intradia, símbolo,
 * etiqueta de sesión e id como desempate determinista.
 */
export function buildHistorySessionOptions(
  configured: readonly Pick<
    SystemAsset,
    "id" | "asset" | "sesion" | "orden_intradia"
  >[],
): HistorySessionOption[] {
  const sorted = [...configured].sort(
    (a, b) =>
      Number(a.orden_intradia) - Number(b.orden_intradia) ||
      compareText(a.asset.simbolo, b.asset.simbolo) ||
      compareText(normalizeSessionLabel(a.sesion), normalizeSessionLabel(b.sesion)) ||
      Number(a.id) - Number(b.id),
  );

  return sorted.map((item, index) => ({
    systemAssetId: Number(item.id),
    code: String(index + 1).padStart(2, "0"),
    label: formatAssetSessionLabel(item.asset.simbolo, item.sesion, true),
  }));
}

/**
 * Filtra operaciones por `system_asset_id`.
 *   · `null` = sin filtro de sesión (devuelve una copia con todas).
 *   · Cualquier número = igualdad estricta con `system_asset_id`; no hay
 *     respaldo por símbolo ni por `(system_id, asset_id)`. Un id inexistente
 *     o una operación con `system_asset_id = 0` devuelven una lista vacía.
 */
export function filterTradesBySystemAsset<T extends Pick<Trade, "system_asset_id">>(
  trades: readonly T[],
  systemAssetId: number | null,
): T[] {
  if (systemAssetId === null) return [...trades];
  const target = Number(systemAssetId);
  return trades.filter((trade) => Number(trade.system_asset_id) === target);
}

/**
 * Resumen estadístico de una sesión: operaciones totales, ganadas, perdidas,
 * BE, Win Rate (%) y PnL neto en R. Los resultados no finitos se tratan como
 * 0R (BE) para que el resumen nunca devuelva NaN.
 */
export function summarizeSessionHistory(
  trades: readonly SessionHistoryTradeLike[],
): SessionHistorySummary {
  let wins = 0;
  let losses = 0;
  let breakeven = 0;
  let sumR = 0;

  for (const trade of trades) {
    const numeric = Number(trade.resultado_r);
    const result = Number.isFinite(numeric) ? numeric : 0;
    if (result > SESSION_HISTORY_EPSILON) wins += 1;
    else if (result < -SESSION_HISTORY_EPSILON) losses += 1;
    else breakeven += 1;
    sumR += result;
  }

  const total = trades.length;
  const netR = roundR(sumR);

  return {
    total,
    wins,
    losses,
    breakeven,
    winRate: total > 0 ? (wins / total) * 100 : null,
    netR: netR === 0 ? 0 : netR,
  };
}
