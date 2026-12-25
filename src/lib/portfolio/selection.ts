import type {
  Portfolio,
  PortfolioRule,
  System,
  SystemAsset,
  Trade,
} from "../../types/trading";
import type { SimulationAsset } from "../tradingAnalytics";

/**
 * Selectores puros de la arquitectura Bitácora Maestra → Cuentas.
 *
 * Una cuenta nunca es dueña de operaciones: solo aporta reglas
 * `(portfolio_id, system_id, asset_id, incluido_en_simulacion)`. Todo lo que
 * muestran el Panel, el Análisis, el Historial y el CSV se deriva aquí.
 *
 * Reglas de selección:
 *   · El par se identifica por `(system_id, asset_id)`, nunca solo por activo.
 *   · Solo cuentan reglas cuyo sistema esté activo.
 *   · Las operaciones demo y las reales nunca se mezclan: una cuenta demo lee
 *     exclusivamente operaciones demo y una cuenta real, solo operaciones reales.
 */

export type PortfolioAudience = Pick<Portfolio, "id" | "es_demo">;

export function pairKey(systemId: string, assetId: number): string {
  return `${systemId}:${assetId}`;
}

export function rulePairKey(rule: Pick<PortfolioRule, "system_id" | "asset_id">): string {
  return pairKey(rule.system_id, rule.asset_id);
}

export function sortSystems(systems: readonly System[]): System[] {
  return [...systems].sort(
    (a, b) =>
      Number(a.rr_objetivo) - Number(b.rr_objetivo) ||
      a.created_at.localeCompare(b.created_at) ||
      a.id.localeCompare(b.id),
  );
}

export function sortSystemAssets(systemAssets: readonly SystemAsset[]): SystemAsset[] {
  return [...systemAssets].sort(
    (a, b) =>
      a.system_id.localeCompare(b.system_id) ||
      a.orden_intradia - b.orden_intradia ||
      a.asset.simbolo.localeCompare(b.asset.simbolo) ||
      a.id - b.id,
  );
}

export function systemAssetMap(systemAssets: readonly SystemAsset[]): Map<string, SystemAsset> {
  const map = new Map<string, SystemAsset>();
  for (const systemAsset of systemAssets) {
    map.set(pairKey(systemAsset.system_id, systemAsset.asset_id), systemAsset);
  }
  return map;
}

export function rulesForPortfolio(
  portfolioId: string,
  rules: readonly PortfolioRule[],
): PortfolioRule[] {
  return rules.filter((rule) => rule.portfolio_id === portfolioId);
}

/**
 * Claves de pares que alimentan la cuenta: regla incluida en simulación y
 * sistema activo. Es el universo que ven KPIs, Historial y exportaciones.
 */
export function activePairKeysForPortfolio(
  portfolioId: string,
  rules: readonly PortfolioRule[],
  systems: readonly System[],
): Set<string> {
  const activeSystems = new Set(
    systems.filter((system) => system.activo).map((system) => system.id),
  );
  return new Set(
    rules
      .filter(
        (rule) =>
          rule.portfolio_id === portfolioId &&
          rule.incluido_en_simulacion &&
          activeSystems.has(rule.system_id),
      )
      .map(rulePairKey),
  );
}

/**
 * Claves asignadas a la cuenta (regla existente, aunque esté pausada) con
 * sistema activo. Se usa como entrada del motor para que `meta` pueda informar
 * de las operaciones excluidas por pares pausados.
 */
export function assignedPairKeysForPortfolio(
  portfolioId: string,
  rules: readonly PortfolioRule[],
  systems: readonly System[],
): Set<string> {
  const activeSystems = new Set(
    systems.filter((system) => system.activo).map((system) => system.id),
  );
  return new Set(
    rules
      .filter(
        (rule) => rule.portfolio_id === portfolioId && activeSystems.has(rule.system_id),
      )
      .map(rulePairKey),
  );
}

function belongsToAudience(trade: Trade, portfolio: PortfolioAudience): boolean {
  return Boolean(trade.es_demo) === Boolean(portfolio.es_demo);
}

/**
 * Operaciones que enseña la Bitácora Maestra. Por defecto solo las reales: los
 * datos demo únicamente aparecen con el interruptor explícito `includeDemo`.
 */
export function selectLogbookTrades<T extends Pick<Trade, "es_demo">>(
  trades: readonly T[],
  includeDemo = false,
): T[] {
  return includeDemo ? [...trades] : trades.filter((trade) => !trade.es_demo);
}

/** Operaciones de la Bitácora que coinciden con las reglas de la cuenta. */
export function selectPortfolioTrades({
  trades,
  rules,
  systems,
  portfolio,
  onlyIncluded = true,
}: {
  trades: readonly Trade[];
  rules: readonly PortfolioRule[];
  systems: readonly System[];
  portfolio: PortfolioAudience | null | undefined;
  onlyIncluded?: boolean;
}): Trade[] {
  if (!portfolio) return [];
  const keys = onlyIncluded
    ? activePairKeysForPortfolio(portfolio.id, rules, systems)
    : assignedPairKeysForPortfolio(portfolio.id, rules, systems);

  return trades.filter(
    (trade) => belongsToAudience(trade, portfolio) && keys.has(pairKey(trade.system_id, trade.asset_id)),
  );
}

/**
 * Convierte las reglas activas de una cuenta en la lista de pares que espera
 * `calculateTradingAnalytics`. Cada elemento conserva `system_id` para que el
 * motor distinga, p. ej., XAUUSD de 1:0.5 de XAUUSD de 1:0.75.
 */
export function buildSimulationAssetsForRules({
  rules,
  systems,
  systemAssets,
  portfolioId,
}: {
  rules: readonly PortfolioRule[];
  systems: readonly System[];
  systemAssets: readonly SystemAsset[];
  portfolioId: string;
}): SimulationAsset[] {
  const systemsById = new Map(systems.map((system) => [system.id, system]));
  const assetByPair = systemAssetMap(systemAssets);
  const result: SimulationAsset[] = [];

  for (const rule of rules) {
    if (rule.portfolio_id !== portfolioId || !rule.incluido_en_simulacion) continue;
    const system = systemsById.get(rule.system_id);
    if (!system?.activo) continue;
    const configured = assetByPair.get(pairKey(rule.system_id, rule.asset_id));
    if (!configured) continue;

    result.push({
      id: configured.asset_id,
      system_id: system.id,
      simbolo: configured.asset.simbolo,
      rr_objetivo: system.rr_objetivo,
      desplazamiento_dia: configured.desplazamiento_dia,
      orden_intradia: configured.orden_intradia,
      activo_en_simulacion: true,
    });
  }

  return result.sort(
    (a, b) =>
      a.orden_intradia - b.orden_intradia ||
      a.simbolo.localeCompare(b.simbolo) ||
      Number(a.rr_objetivo) - Number(b.rr_objetivo) ||
      String(a.system_id ?? "").localeCompare(String(b.system_id ?? "")),
  );
}
