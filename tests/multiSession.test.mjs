import test from "node:test";
import assert from "node:assert/strict";
import {
  activePairKeysForPortfolio,
  assignedPairKeysForPortfolio,
  buildSimulationAssetsForRules,
  pairKey,
  rulePairKey,
  selectPortfolioTrades,
  systemAssetKey,
  systemAssetMap,
} from "../src/lib/portfolio/selection.ts";
import {
  formatAssetSessionLabel,
  formatTradeSessionLabel,
  hasMultipleSessionsForAsset,
  normalizeSessionLabel,
  sessionLabelError,
  sessionOffsetLabel,
  shouldShowSessionLabel,
} from "../src/lib/portfolio/session.ts";
import {
  calculateTradingAnalytics,
  compareTradingSystems,
  getOperationalDateForAsset,
  runMonteCarlo,
} from "../src/lib/tradingAnalytics.ts";
import { buildMonthlyReport } from "../src/lib/monthlyReport.ts";
import {
  buildDemoTrades,
  resolveDemoSystems,
} from "../src/lib/demo/demoPortfolio.ts";

const assets = [
  { id: 1, simbolo: "UK100" },
  { id: 2, simbolo: "JP225" },
  { id: 3, simbolo: "HK50" },
];

const system = {
  id: "sys-1r",
  nombre: "Sistema 1:1",
  rr_objetivo: 1,
  activo: true,
  created_at: "2026-01-01T00:00:00.000Z",
};
const systems = [system];

const systemAssets = [
  {
    id: 101,
    system_id: "sys-1r",
    asset_id: 2,
    sesion: "Noche (Asia)",
    desplazamiento_dia: 1,
    orden_intradia: 2,
    asset: assets[1],
  },
  {
    id: 102,
    system_id: "sys-1r",
    asset_id: 2,
    sesion: "Día (Europa/NY)",
    desplazamiento_dia: 0,
    orden_intradia: 3,
    asset: assets[1],
  },
  {
    id: 103,
    system_id: "sys-1r",
    asset_id: 1,
    sesion: "Única",
    desplazamiento_dia: 0,
    orden_intradia: 1,
    asset: assets[0],
  },
  {
    id: 104,
    system_id: "sys-1r",
    asset_id: 3,
    sesion: "Única",
    desplazamiento_dia: 1,
    orden_intradia: 4,
    asset: assets[2],
  },
];

function rule(id, systemAssetId, included = true) {
  const configured = systemAssets.find((item) => item.id === systemAssetId);
  return {
    id,
    portfolio_id: "cuenta-sesiones",
    system_id: configured.system_id,
    asset_id: configured.asset_id,
    system_asset_id: systemAssetId,
    incluido_en_simulacion: included,
    created_at: "2026-01-01",
  };
}

const rules = [
  rule(1, 101, true),
  rule(2, 102, true),
  rule(3, 103, true),
  rule(4, 104, false),
];

function trade(id, linkId, result, date, overrides = {}) {
  const configured = systemAssets.find((item) => item.id === linkId);
  return {
    id,
    system_id: configured.system_id,
    asset_id: configured.asset_id,
    system_asset_id: linkId,
    sesion: configured.sesion,
    fecha_operativa: date,
    resultado_r: result,
    rr_planificado: 1,
    etiqueta_ejecucion: null,
    notas: null,
    imagen_url: null,
    es_demo: false,
    created_at: "2026-12-01T12:00:00.000Z",
    asset: {
      id: configured.asset_id,
      simbolo: configured.asset.simbolo,
      orden_intradia: configured.orden_intradia,
    },
    system,
    ...overrides,
  };
}

const trades = [
  trade("n1", 101, 2, "2026-12-26"),
  trade("n2", 101, -1, "2026-12-26"),
  trade("d1", 102, 1, "2026-12-25"),
  trade("d2", 102, -1.5, "2026-12-25"),
  trade("u1", 103, 0.5, "2026-12-24"),
  trade("p1", 104, 100, "2026-12-23"),
];

const portfolio = {
  id: "cuenta-sesiones",
  es_demo: false,
  nombre: "Cuenta Sesiones",
  capital_base: 1000,
  riesgo_por_operacion: 0.01,
  interes_compuesto: false,
  moneda: "USD",
  max_daily_dd_pct: null,
  max_total_dd_pct: null,
  tipo_dd_total: "estatico",
};

const NOW = "2026-12-30T15:00:00.000Z";

test("Sesiones: dos horarios del mismo activo sistema tienen claves y configuración distintas", () => {
  const night = systemAssets[0];
  const day = systemAssets[1];
  assert.equal(systemAssetKey(night), "sa:101");
  assert.equal(systemAssetKey(day), "sa:102");
  assert.notEqual(rulePairKey(rules[0]), rulePairKey(rules[1]));
  assert.notEqual(
    pairKey("sys-1r", 2, night.sesion),
    pairKey("sys-1r", 2, day.sesion),
  );
  const byKey = systemAssetMap(systemAssets);
  assert.equal(byKey.get(rulePairKey(rules[0])).sesion, "Noche (Asia)");
  assert.equal(byKey.get(rulePairKey(rules[1])).desplazamiento_dia, 0);
  assert.equal(byKey.get("sa:101").sesion, "Noche (Asia)");
  assert.equal(night.desplazamiento_dia, 1);
  assert.equal(day.desplazamiento_dia, 0);
  assert.equal(hasMultipleSessionsForAsset(night, systemAssets), true);
  assert.equal(hasMultipleSessionsForAsset(systemAssets[2], systemAssets), false);
});

test("Sesiones: reglas, activos de simulación y trades se filtran por system_asset_id", () => {
  assert.deepEqual(
    [...activePairKeysForPortfolio(portfolio.id, rules, systems)].sort(),
    ["sa:101", "sa:102", "sa:103"],
  );
  assert.deepEqual(
    [...assignedPairKeysForPortfolio(portfolio.id, rules, systems)].sort(),
    ["sa:101", "sa:102", "sa:103", "sa:104"],
  );

  const active = selectPortfolioTrades({
    trades,
    rules,
    systems,
    portfolio,
  });
  assert.deepEqual(active.map((item) => item.id), ["n1", "n2", "d1", "d2", "u1"]);
  const assigned = selectPortfolioTrades({
    trades,
    rules,
    systems,
    portfolio,
    onlyIncluded: false,
  });
  assert.equal(assigned.some((item) => item.id === "p1"), true);

  const simulationAssets = buildSimulationAssetsForRules({
    rules,
    systems,
    systemAssets,
    portfolioId: portfolio.id,
  });
  assert.deepEqual(
    simulationAssets.map((item) => [item.system_asset_id, item.sesion, item.desplazamiento_dia]),
    [
      [103, "Única", 0],
      [101, "Noche (Asia)", 1],
      [102, "Día (Europa/NY)", 0],
    ],
  );
});

test("Sesiones: fecha operativa de Bogotá aplica +1d a Noche y 0d a Día", () => {
  const night = systemAssets[0];
  const day = systemAssets[1];
  const lateBogota = "2026-12-31T23:30:00-05:00";
  assert.equal(getOperationalDateForAsset(night, lateBogota).operationalDate, "2027-01-01");
  assert.equal(getOperationalDateForAsset(day, lateBogota).operationalDate, "2026-12-31");
  assert.equal(getOperationalDateForAsset(night, lateBogota).offsetDays, 1);
  assert.equal(getOperationalDateForAsset(day, lateBogota).offsetDays, 0);
});

test("Motor: incluye solo la sesión activada y compara Noche +1d contra Día 0d", () => {
  const simulationAssets = buildSimulationAssetsForRules({
    rules,
    systems,
    systemAssets,
    portfolioId: portfolio.id,
  });
  const assigned = selectPortfolioTrades({
    trades,
    rules,
    systems,
    portfolio,
    onlyIncluded: false,
  });
  const analytics = calculateTradingAnalytics({
    trades: assigned,
    portfolio,
    assets: simulationAssets,
    now: NOW,
  });

  assert.equal(analytics.meta.includedTrades, 5);
  assert.equal(analytics.meta.excludedInactiveAssetTrades, 1);
  assert.equal(analytics.meta.excludedInvalidTrades, 0);
  assert.equal(analytics.edge.totalR, 1);
  assert.equal(analytics.edge.totalOps, 5);
  assert.equal(analytics.edge.winRatePct, 60);
  assert.equal(analytics.edge.profitFactor, 1.4);

  assert.deepEqual(
    analytics.breakdowns.byAsset.map((row) => [
      row.sesion,
      row.systemAssetId,
      row.trades,
      row.totalR,
    ]),
    [
      ["Noche (Asia)", 101, 2, 1],
      ["Única", 103, 1, 0.5],
      ["Día (Europa/NY)", 102, 2, -0.5],
    ],
  );
  assert.deepEqual(
    analytics.breakdowns.bySession.map((row) => [
      row.sesion,
      row.desplazamientoDia,
      row.trades,
      row.days,
      row.totalR,
      row.winRatePct,
      row.expectancyR,
      row.profitFactor,
    ]),
    [
      ["Noche (Asia)", 1, 2, 1, 1, 50, 0.5, 2],
      ["Única", 0, 1, 1, 0.5, 100, 0.5, null],
      ["Día (Europa/NY)", 0, 2, 1, -0.5, 50, -0.25, 1 / 1.5],
    ],
  );
  assert.equal(analytics.breakdowns.bySession[0].assets[0], "JP225 · Noche (Asia)");
  assert.equal(analytics.breakdowns.bySession[2].assets[0], "JP225 · Día (Europa/NY)");
  assert.equal(
    analytics.breakdowns.bySession.reduce((sum, row) => sum + row.totalR, 0),
    analytics.edge.totalR,
  );
  assert.equal(
    analytics.breakdowns.byAsset.reduce((sum, row) => sum + row.trades, 0),
    analytics.edge.totalOps,
  );
  assert.equal(
    analytics.meta.operationalDates.find((row) => row.systemAssetId === 101).operationalDate,
    "2026-12-31",
  );
  assert.equal(
    analytics.meta.operationalDates.find((row) => row.systemAssetId === 102).operationalDate,
    "2026-12-30",
  );
});

test("Simulador: apagar solo JP225 Día excluye sus trades y conserva JP225 Noche", () => {
  const withoutDay = rules.map((item) =>
    item.system_asset_id === 102 ? { ...item, incluido_en_simulacion: false } : item,
  );
  const simulationAssets = buildSimulationAssetsForRules({
    rules: withoutDay,
    systems,
    systemAssets,
    portfolioId: portfolio.id,
  });
  const assigned = selectPortfolioTrades({
    trades,
    rules: withoutDay,
    systems,
    portfolio,
    onlyIncluded: false,
  });
  const analytics = calculateTradingAnalytics({
    trades: assigned,
    portfolio,
    assets: simulationAssets,
    now: NOW,
  });

  assert.deepEqual(
    simulationAssets.map((item) => item.system_asset_id),
    [103, 101],
  );
  assert.equal(analytics.meta.includedTrades, 3);
  assert.equal(analytics.meta.excludedInactiveAssetTrades, 3);
  assert.equal(analytics.edge.totalR, 1.5);
  assert.deepEqual(
    analytics.breakdowns.bySession.map((row) => row.sesion),
    ["Noche (Asia)", "Única"],
  );
  assert.equal(
    analytics.breakdowns.bySession.some((row) => row.sesion === "Día (Europa/NY)"),
    false,
  );

  const montecarlo = runMonteCarlo({
    trades: assigned,
    portfolio,
    assets: simulationAssets,
    horizon: 20,
    simulations: 100,
    seed: 7,
    mode: "historical",
  });
  assert.ok(montecarlo);
  assert.equal(montecarlo.tradesUsed, 3);
});

test("Reporte mensual y comparador: conservan las operaciones ligadas a cada sesión", () => {
  const withoutDay = rules.map((item) =>
    item.system_asset_id === 102 ? { ...item, incluido_en_simulacion: false } : item,
  );
  const simulationAssets = buildSimulationAssetsForRules({
    rules: withoutDay,
    systems,
    systemAssets,
    portfolioId: portfolio.id,
  });
  const assigned = selectPortfolioTrades({
    trades,
    rules: withoutDay,
    systems,
    portfolio,
    onlyIncluded: false,
  });
  const analytics = calculateTradingAnalytics({
    trades: assigned,
    portfolio,
    assets: simulationAssets,
    now: NOW,
  });
  const report = buildMonthlyReport({
    analytics,
    trades: assigned,
    portfolio,
    monthKey: "2026-12",
    now: NOW,
  });
  assert.equal(report.summary.trades, 3);
  assert.equal(report.summary.totalR, 1.5);
  assert.deepEqual(
    report.assets.map((row) => [row.simbolo, row.trades, row.totalR]),
    [
      ["JP225", 2, 1],
      ["UK100", 1, 0.5],
    ],
  );

  const compSystems = [
    { id: "comp-a", nombre: "Sistema A", rr_objetivo: 1 },
    { id: "comp-b", nombre: "Sistema B", rr_objetivo: 1 },
  ];
  const compTrade = (id, systemId, linkId, sesion, result) => ({
    id,
    system_id: systemId,
    asset_id: 2,
    system_asset_id: linkId,
    sesion,
    fecha_operativa: "2026-12-25",
    resultado_r: result,
    rr_planificado: 1,
    created_at: "2026-12-25T15:00:00.000Z",
    asset: { id: 2, simbolo: "JP225" },
  });
  const comparison = compareTradingSystems({
    systems: compSystems,
    trades: [
      compTrade("a-noche", "comp-a", 1101, "Noche (Asia)", 1),
      compTrade("a-dia", "comp-a", 1102, "Día (Europa/NY)", -1),
      compTrade("b-noche", "comp-b", 1201, "Noche (Asia)", 2),
      compTrade("b-dia", "comp-b", 1202, "Día (Europa/NY)", 0.5),
    ],
    assets: [{ id: 2, simbolo: "JP225" }],
    assetFilter: "all",
  });
  assert.ok(comparison);
  assert.equal(comparison.systemA.metrics.totalOps, 2);
  assert.equal(comparison.systemB.metrics.totalOps, 2);
  assert.equal(comparison.systemA.metrics.totalR, 0);
  assert.equal(comparison.systemB.metrics.totalR, 2.5);
  assert.equal(comparison.byAsset.length, 1);
  assert.equal(comparison.byAsset[0].a.totalOps, 2);
  assert.equal(comparison.byAsset[0].b.totalOps, 2);
});

test("Etiquetas: normalización, validación y sufijo solo cuando aporta contexto", () => {
  assert.equal(normalizeSessionLabel("  Noche   (Asia) "), "Noche (Asia)");
  assert.equal(normalizeSessionLabel(null), "");
  assert.equal(sessionLabelError("Única"), null);
  assert.match(sessionLabelError("   "), /etiqueta de sesión/i);
  assert.match(sessionLabelError("x".repeat(61)), /60/);
  assert.equal(formatAssetSessionLabel("JP225", "Noche (Asia)"), "JP225 · Noche (Asia)");
  assert.equal(formatAssetSessionLabel("JP225", "Noche (Asia)", false), "JP225");
  assert.equal(formatTradeSessionLabel("JP225", "Noche (Asia)"), "JP225 · Noche (Asia)");
  assert.equal(formatTradeSessionLabel("JP225", "Única"), "JP225");
  assert.equal(shouldShowSessionLabel(systemAssets[0], systemAssets), true);
  assert.equal(shouldShowSessionLabel(systemAssets[2], systemAssets), false);
  assert.equal(sessionOffsetLabel(1), "Día siguiente (+1d)");
  assert.equal(sessionOffsetLabel(0), "Mismo día (0d)");
});

test("Demo: elige una sola configuración por símbolo y conserva su system_asset_id", () => {
  const demoSystems = [
    { id: "demo-05", nombre: "Sistema 1:0.5", rr_objetivo: 0.5, activo: true },
    { id: "demo-075", nombre: "Sistema 1:0.75", rr_objetivo: 0.75, activo: true },
  ];
  const baseSymbols = ["XAUUSD", "JP225", "HK50", "UK100"];
  const demoAssets = [];
  let nextId = 500;
  for (const systemItem of demoSystems) {
    baseSymbols.forEach((symbol, index) => {
      demoAssets.push({
        id: nextId++,
        system_id: systemItem.id,
        asset_id: index + 1,
        sesion: "Única",
        desplazamiento_dia: symbol === "UK100" ? 0 : 1,
        orden_intradia: index + 1,
        asset: { id: index + 1, simbolo: symbol },
      });
    });
    // Esta segunda configuración de JP225 no debe duplicar la muestra demo.
    demoAssets.push({
      id: nextId++,
      system_id: systemItem.id,
      asset_id: 2,
      sesion: "Noche (Asia)",
      desplazamiento_dia: 1,
      orden_intradia: 2,
      asset: { id: 2, simbolo: "JP225" },
    });
  }
  const resolved = resolveDemoSystems(demoSystems, demoAssets);
  assert.equal(resolved.length, 2);
  for (const item of resolved) {
    assert.deepEqual(
      item.assets.map((asset) => asset.simbolo),
      ["XAUUSD", "JP225", "HK50", "UK100"],
    );
    assert.equal(new Set(item.assets.map((asset) => asset.system_asset_id)).size, 4);
    assert.equal(item.assets.find((asset) => asset.simbolo === "JP225").sesion, "Única");
  }

  const demoTrades = buildDemoTrades({ systems: resolved, now: NOW });
  const expectedIds = new Set(
    resolved.flatMap((item) => item.assets.map((asset) => asset.system_asset_id)),
  );
  assert.equal(demoTrades.length, 120);
  assert.ok(demoTrades.every((item) => expectedIds.has(item.system_asset_id)));
  assert.equal(
    new Set(demoTrades.filter((item) => item.system_id === "demo-05").map((item) => item.system_asset_id)).size,
    4,
  );
});
