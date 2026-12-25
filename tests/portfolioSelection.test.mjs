import test from "node:test";
import assert from "node:assert/strict";
import {
  activePairKeysForPortfolio,
  assignedPairKeysForPortfolio,
  buildSimulationAssetsForRules,
  pairKey,
  selectLogbookTrades,
  selectPortfolioTrades,
} from "../src/lib/portfolio/selection.ts";
import { calculateTradingAnalytics } from "../src/lib/tradingAnalytics.ts";

const systems = [
  { id: "sys-05", nombre: "Sistema 1:0.5", rr_objetivo: 0.5, activo: true, created_at: "2026-01-01" },
  { id: "sys-075", nombre: "Sistema 1:0.75", rr_objetivo: 0.75, activo: true, created_at: "2026-01-02" },
  { id: "sys-2", nombre: "Sistema 1:2", rr_objetivo: 2, activo: false, created_at: "2026-01-03" },
];

const assets = [
  { id: 1, simbolo: "XAUUSD" },
  { id: 2, simbolo: "JP225" },
];

function configured(id, systemId, assetId, order) {
  return {
    id,
    system_id: systemId,
    asset_id: assetId,
    desplazamiento_dia: 1,
    orden_intradia: order,
    asset: assets.find((asset) => asset.id === assetId),
  };
}

const systemAssets = [
  configured(1, "sys-05", 1, 1),
  configured(2, "sys-05", 2, 2),
  configured(3, "sys-075", 1, 1),
  configured(4, "sys-075", 2, 2),
  configured(5, "sys-2", 1, 1),
];

function rule(id, portfolioId, systemId, assetId, included = true) {
  return {
    id,
    portfolio_id: portfolioId,
    system_id: systemId,
    asset_id: assetId,
    incluido_en_simulacion: included,
    created_at: "2026-01-01",
  };
}

const rules = [
  rule(1, "cuenta-mixta", "sys-05", 1, true),
  rule(2, "cuenta-mixta", "sys-075", 1, true),
  rule(3, "cuenta-mixta", "sys-05", 2, false), // pausado
  rule(4, "cuenta-solo-05", "sys-05", 1, true),
  rule(5, "cuenta-solo-05", "sys-05", 2, true),
  rule(6, "cuenta-inactiva", "sys-2", 1, true),
  rule(7, "demo", "sys-075", 1, true),
];

const cuentaMixta = { id: "cuenta-mixta", es_demo: false };
const cuentaSolo05 = { id: "cuenta-solo-05", es_demo: false };
const cuentaInactiva = { id: "cuenta-inactiva", es_demo: false };
const cuentaDemo = { id: "demo", es_demo: true };

function trade(id, systemId, assetId, resultadoR, overrides = {}) {
  return {
    id,
    system_id: systemId,
    asset_id: assetId,
    fecha_operativa: "2026-12-01",
    resultado_r: resultadoR,
    rr_planificado: systems.find((system) => system.id === systemId).rr_objetivo,
    etiqueta_ejecucion: null,
    notas: null,
    imagen_url: null,
    es_demo: false,
    created_at: `2026-12-01T12:00:${String(id).padStart(2, "0")}.000Z`,
    asset: { id: assetId, simbolo: assets.find((asset) => asset.id === assetId).simbolo, orden_intradia: 1 },
    system: systems.find((system) => system.id === systemId),
    ...overrides,
  };
}

const trades = [
  trade("01", "sys-05", 1, 0.5),
  trade("02", "sys-075", 1, 0.75),
  trade("03", "sys-05", 2, -1),
  trade("04", "sys-075", 2, 0.75),
  trade("05", "sys-2", 1, 2),
  trade("06", "sys-075", 1, 0.75, { es_demo: true }),
];

test("Selección: el par (sistema + activo) distingue el mismo activo con R:R distinto", () => {
  assert.equal(new Set(activePairKeysForPortfolio("cuenta-mixta", rules, systems)).size, 2);
  const mixta = selectPortfolioTrades({ trades, rules, systems, portfolio: cuentaMixta });
  assert.deepEqual(mixta.map((item) => item.id), ["01", "02"]);

  const solo05 = selectPortfolioTrades({ trades, rules, systems, portfolio: cuentaSolo05 });
  assert.deepEqual(solo05.map((item) => item.id), ["01", "03"]);
  assert.equal(solo05.some((item) => item.id === "02"), false);
});

test("Selección: una regla pausada no alimenta la cuenta pero sí se informa como asignada", () => {
  const activas = selectPortfolioTrades({ trades, rules, systems, portfolio: cuentaMixta });
  assert.equal(activas.some((item) => item.id === "03"), false);

  const asignadas = selectPortfolioTrades({
    trades,
    rules,
    systems,
    portfolio: cuentaMixta,
    onlyIncluded: false,
  });
  assert.deepEqual(asignadas.map((item) => item.id), ["01", "02", "03"]);
  assert.equal(
    assignedPairKeysForPortfolio("cuenta-mixta", rules, systems).has(pairKey("sys-05", 2)),
    true,
  );
});

test("Selección: un sistema pausado queda fuera y una cuenta demo no lee trades reales", () => {
  assert.equal(selectPortfolioTrades({ trades, rules, systems, portfolio: cuentaInactiva }).length, 0);

  const demo = selectPortfolioTrades({ trades, rules, systems, portfolio: cuentaDemo });
  assert.deepEqual(demo.map((item) => item.id), ["06"]);
  assert.equal(demo.every((item) => item.es_demo), true);
  assert.equal(
    selectPortfolioTrades({ trades, rules, systems, portfolio: cuentaMixta }).some((item) => item.es_demo),
    false,
  );
});

test("Bitácora: por defecto solo muestra operaciones reales; el interruptor incluye demo", () => {
  const realOnly = selectLogbookTrades(trades);
  assert.deepEqual(realOnly.map((item) => item.id), ["01", "02", "03", "04", "05"]);
  assert.equal(realOnly.every((item) => !item.es_demo), true);
  assert.equal(realOnly.length, trades.length - 1);

  const withDemo = selectLogbookTrades(trades, true);
  assert.deepEqual(withDemo.map((item) => item.id), trades.map((item) => item.id));
  assert.equal(withDemo.some((item) => item.es_demo), true);
  // No muta la lista original.
  assert.equal(trades.length, 6);
});

test("Motor: simula solo el par activo y no mezcla el mismo activo de otro R:R", () => {
  const assetsForCuenta = buildSimulationAssetsForRules({
    rules,
    systems,
    systemAssets,
    portfolioId: "cuenta-mixta",
  });
  assert.deepEqual(
    assetsForCuenta.map((asset) => [asset.system_id, asset.id]),
    [["sys-05", 1], ["sys-075", 1]],
  );
  assert.deepEqual(assetsForCuenta.map((asset) => asset.rr_objetivo), [0.5, 0.75]);

  const assigned = selectPortfolioTrades({
    trades,
    rules,
    systems,
    portfolio: cuentaMixta,
    onlyIncluded: false,
  });
  const analytics = calculateTradingAnalytics({
    trades: assigned,
    portfolio: {
      id: "cuenta-mixta",
      nombre: "Cuenta Mixta",
      capital_base: 1000,
      riesgo_por_operacion: 0.01,
      interes_compuesto: false,
      moneda: "USD",
      max_daily_dd_pct: null,
      max_total_dd_pct: null,
      tipo_dd_total: "estatico",
    },
    assets: assetsForCuenta,
    now: "2026-12-24T15:00:00.000Z",
  });

  assert.equal(analytics.meta.includedTrades, 2); // XAUUSD en 0.5 y 0.75, no JP225 pausado
  assert.equal(analytics.meta.excludedInactiveAssetTrades, 1);
  assert.equal(analytics.meta.activeAssets.length, 2);
  assert.deepEqual(analytics.meta.activeAssets.map((asset) => asset.system_id), ["sys-05", "sys-075"]);
  assert.equal(analytics.edge.totalR, 1.25);
  assert.equal(analytics.edge.averageRRObjetivo, 0.625);
});

test("Motor: la misma cuenta con solo 1:0.75 lee únicamente XAUUSD 1:0.75", () => {
  const only075Rules = [rule(20, "solo-075", "sys-075", 1, true)];
  const assetsForCuenta = buildSimulationAssetsForRules({
    rules: only075Rules,
    systems,
    systemAssets,
    portfolioId: "solo-075",
  });
  const assigned = selectPortfolioTrades({
    trades,
    rules: only075Rules,
    systems,
    portfolio: { id: "solo-075", es_demo: false },
    onlyIncluded: false,
  });
  const analytics = calculateTradingAnalytics({
    trades: assigned,
    portfolio: {
      id: "solo-075",
      nombre: "Solo 075",
      capital_base: 1000,
      riesgo_por_operacion: 0.01,
      interes_compuesto: false,
      moneda: "USD",
      max_daily_dd_pct: null,
      max_total_dd_pct: null,
      tipo_dd_total: "estatico",
    },
    assets: assetsForCuenta,
    now: "2026-12-24T15:00:00.000Z",
  });
  assert.equal(analytics.meta.includedTrades, 1);
  assert.equal(analytics.edge.totalR, 0.75);
  assert.equal(analytics.meta.excludedInactiveAssetTrades, 0);
  assert.deepEqual(analytics.meta.activeAssets.map((asset) => asset.system_id), ["sys-075"]);
});
