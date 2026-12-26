import type {
  Portfolio,
  PortfolioRule,
  System,
  SystemAsset,
  Trade,
} from "../../types/trading";
import { DEFAULT_SESSION_LABEL } from "../../types/trading";
import {
  isTradeIncludedByPortfolioStartDate,
  type SimulationAsset,
} from "../tradingAnalytics";
import { resolveEffectivePortfolioStartDate } from "../propFirmAccount";
import { normalizeSessionLabel } from "./session";

/**
 * Selectores puros de la arquitectura Bitácora Maestra → Cuentas.
 *
 * Una cuenta nunca es dueña de operaciones: solo aporta reglas
 * `(portfolio_id, system_id, asset_id, incluido_en_simulacion)`. Todo lo que
 * muestran el Panel, el Análisis, el Historial y el CSV se deriva aquí.
 *
 * Reglas de selección:
 *   · La regla se identifica por `system_asset_id`, que incluye la sesión. El
 *     respaldo legado `(system_id, asset_id, sesion)` mantiene compatibilidad
 *     con datos anteriores a la migración multi-sesión.
 *   · Solo cuentan reglas cuyo sistema esté activo.
 *   · Las operaciones demo y las reales nunca se mezclan: una cuenta demo lee
 *     exclusivamente operaciones demo y una cuenta real, solo operaciones reales.
 *   · Si la cuenta tiene `fecha_inicio`, solo entran las operaciones con
 *     `fecha_operativa >= fecha_inicio`. El corte es inclusivo y no altera la
 *     Bitácora Maestra: los trades anteriores siguen guardados para el resto
 *     de vistas (Bitácora, Comparador, otras cuentas sin corte).
 */

export type PortfolioAudience = Pick<Portfolio, "id" | "es_demo"> & {
  /** Opcional para compatibilidad con llamadas/fixtures anteriores. */
  fecha_inicio?: string | null;
};

export function pairKey(
  systemId: string,
  assetId: number,
  sesion?: string | null,
): string {
  const legacy = `${systemId}:${assetId}`;
  const cleanSession = normalizeSessionLabel(sesion);
  // «Única» es la sesión por defecto: conserva la clave histórica. Las
  // etiquetas reales (Noche, Día…) sí necesitan distinguirse.
  return cleanSession && cleanSession !== DEFAULT_SESSION_LABEL
    ? `${legacy}:${encodeURIComponent(cleanSession)}`
    : legacy;
}

function configuredIdKey(value: unknown): string | null {
  const id = Number(value);
  return Number.isFinite(id) && id !== 0 ? `sa:${Math.trunc(id)}` : null;
}

/** Clave de una configuración de sesión. Los ids temporales optimistas también sirven. */
export function systemAssetKey(
  configured: Pick<SystemAsset, "id" | "system_id" | "asset_id" | "sesion">,
): string {
  return (
    configuredIdKey(configured.id) ??
    pairKey(configured.system_id, configured.asset_id, configured.sesion)
  );
}

export function rulePairKey(
  rule: Pick<PortfolioRule, "system_id" | "asset_id"> & {
    system_asset_id?: number | null;
    sesion?: string | null;
  },
): string {
  return (
    configuredIdKey(rule.system_asset_id) ??
    pairKey(rule.system_id, rule.asset_id, rule.sesion)
  );
}

export function tradePairKey(
  trade: Pick<Trade, "system_id" | "asset_id"> & {
    system_asset_id?: number | null;
    sesion?: string | null;
  },
): string {
  return (
    configuredIdKey(trade.system_asset_id) ??
    pairKey(trade.system_id, trade.asset_id, trade.sesion)
  );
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
      a.sesion.localeCompare(b.sesion) ||
      a.id - b.id,
  );
}

/**
 * Índice por `system_asset_id`. Además registra el alias legado
 * `(system_id, asset_id, sesión)` para fixtures o filas anteriores a la
 * migración que aún no traen el id de la configuración.
 */
export function systemAssetMap(systemAssets: readonly SystemAsset[]): Map<string, SystemAsset> {
  const map = new Map<string, SystemAsset>();
  for (const systemAsset of systemAssets) {
    map.set(systemAssetKey(systemAsset), systemAsset);
    map.set(
      pairKey(systemAsset.system_id, systemAsset.asset_id, systemAsset.sesion),
      systemAsset,
    );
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

/**
 * Operaciones de la Bitácora que coinciden con las reglas de la cuenta y, por
 * defecto, con su corte operativo (`fecha_inicio`). `includeBeforeStart: true`
 * devuelve también las anteriores al corte; se usa para que el motor informe
 * cuántas quedaron excluidas y para calcular la insignia del Panel.
 */
export function selectPortfolioTrades({
  trades,
  rules,
  systems,
  portfolio,
  onlyIncluded = true,
  includeBeforeStart = false,
}: {
  trades: readonly Trade[];
  rules: readonly PortfolioRule[];
  systems: readonly System[];
  portfolio: PortfolioAudience | null | undefined;
  onlyIncluded?: boolean;
  includeBeforeStart?: boolean;
}): Trade[] {
  if (!portfolio) return [];
  const keys = onlyIncluded
    ? activePairKeysForPortfolio(portfolio.id, rules, systems)
    : assignedPairKeysForPortfolio(portfolio.id, rules, systems);
  // Prop Firm: la etapa/ciclo vigente puede tener su propio corte
  // (prop_fecha_inicio_etapa) con prioridad sobre fecha_inicio.
  const effectiveStart = resolveEffectivePortfolioStartDate(portfolio);

  return trades.filter(
    (trade) =>
      belongsToAudience(trade, portfolio) &&
      keys.has(tradePairKey(trade)) &&
      (includeBeforeStart ||
        isTradeIncludedByPortfolioStartDate(trade, effectiveStart)),
  );
}

/**
 * Convierte las reglas activas de una cuenta en la lista de pares que espera
 * `calculateTradingAnalytics`. Cada elemento conserva `system_id`,
 * `system_asset_id` y `sesion` para que el motor distinga, p. ej., JP225 Noche
 * de JP225 Día o XAUUSD de 1:0.5 de XAUUSD de 1:0.75.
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
    const configured = assetByPair.get(rulePairKey(rule));
    if (!configured) continue;
    const hasStableLink = configuredIdKey(rule.system_asset_id) !== null;

    result.push({
      id: configured.asset_id,
      system_id: system.id,
      ...(hasStableLink
        ? {
            system_asset_id: configured.id,
            sesion: normalizeSessionLabel(configured.sesion) || DEFAULT_SESSION_LABEL,
          }
        : {}),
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
      String(a.system_id ?? "").localeCompare(String(b.system_id ?? "")) ||
      Number(a.system_asset_id ?? 0) - Number(b.system_asset_id ?? 0),
  );
}
