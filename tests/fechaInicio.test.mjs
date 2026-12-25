import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  filterTradesByPortfolioStartDate,
  isTradeIncludedByPortfolioStartDate,
} from "../src/lib/tradingAnalytics.ts";
import {
  selectLogbookTrades,
  selectPortfolioTrades,
} from "../src/lib/portfolio/selection.ts";
import {
  calculateTradingAnalytics,
  runMonteCarlo,
} from "../src/lib/tradingAnalytics.ts";
import { buildMonthlyReport } from "../src/lib/monthlyReport.ts";
import { formatDateWithYear } from "../src/lib/format.ts";

/* -------------------------------------------------------------------------- */
/*  Fixtures                                                                  */
/* -------------------------------------------------------------------------- */

const systems = [
  {
    id: "sys-1",
    nombre: "Sistema 1:1",
    rr_objetivo: 1,
    activo: true,
    created_at: "2026-01-01T00:00:00.000Z",
  },
];

const assets = [{ id: 1, simbolo: "XAUUSD" }];

const rules = [
  {
    id: 1,
    portfolio_id: "p-corte",
    system_id: "sys-1",
    asset_id: 1,
    incluido_en_simulacion: true,
    created_at: "2026-01-01T00:00:00.000Z",
  },
];

const simulationAssets = [
  {
    id: 1,
    system_id: "sys-1",
    simbolo: "XAUUSD",
    rr_objetivo: 1,
    desplazamiento_dia: 0,
    orden_intradia: 1,
    activo_en_simulacion: true,
  },
];

let sequence = 0;
function trade(fecha, resultadoR, overrides = {}) {
  sequence += 1;
  return {
    id: `hist-${String(sequence).padStart(3, "0")}`,
    system_id: "sys-1",
    asset_id: 1,
    fecha_operativa: fecha,
    resultado_r: resultadoR,
    rr_planificado: 1,
    etiqueta_ejecucion: null,
    notas: null,
    imagen_url: null,
    es_demo: false,
    created_at: `${fecha}T12:00:00.000Z`,
    asset: { id: 1, simbolo: "XAUUSD", orden_intradia: 1 },
    system: systems[0],
    ...overrides,
  };
}

const START = "2026-12-26";

const portfolio = {
  id: "p-corte",
  nombre: "Cuenta en vivo",
  capital_base: 1000,
  riesgo_por_operacion: 0.01,
  interes_compuesto: false,
  moneda: "USD",
  max_daily_dd_pct: null,
  max_total_dd_pct: null,
  tipo_dd_total: "estatico",
  es_demo: false,
  fecha_inicio: START,
  created_at: "2026-12-01T00:00:00.000Z",
};

function history() {
  return [
    trade("2026-12-23", 1),
    trade("2026-12-24", 1),
    trade(START, -1),
    trade("2026-12-27", 2),
  ];
}

function analyticsFor(trades, fecha_inicio = START) {
  return calculateTradingAnalytics({
    trades,
    portfolio: { ...portfolio, fecha_inicio },
    assets: simulationAssets,
    now: "2026-12-28T15:00:00.000Z",
  });
}

/* -------------------------------------------------------------------------- */
/*  Selector de la cuenta                                                     */
/* -------------------------------------------------------------------------- */

test("Corte de cuenta: solo entran los trades desde fecha_inicio (día inclusivo)", () => {
  const trades = history();
  const cutoff = { id: "p-corte", es_demo: false, fecha_inicio: START };

  const filtered = selectPortfolioTrades({
    trades,
    rules,
    systems,
    portfolio: cutoff,
  });
  assert.deepEqual(
    filtered.map((item) => item.fecha_operativa),
    [START, "2026-12-27"],
  );
  assert.equal(filtered.length, 2);

  // El histórico no se borra ni se muta: sigue disponible para la Bitácora.
  const allHistory = selectPortfolioTrades({
    trades,
    rules,
    systems,
    portfolio: { ...cutoff, fecha_inicio: null },
  });
  assert.equal(allHistory.length, 4);
  assert.equal(trades.length, 4);

  // La Bitácora no aplica el corte: por defecto ve todo el histórico real.
  assert.equal(selectLogbookTrades(trades).length, 4);

  // Uso interno del motor/insignia: incluye las anteriores al corte.
  const withBefore = selectPortfolioTrades({
    trades,
    rules,
    systems,
    portfolio: cutoff,
    includeBeforeStart: true,
  });
  assert.equal(withBefore.length, 4);
});

test("Corte de cuenta: cada cuenta mantiene su propia fecha_inicio", () => {
  const trades = history();
  const sinCorte = selectPortfolioTrades({
    trades,
    rules,
    systems,
    portfolio: { id: "p-corte", es_demo: false },
  });
  const corteTardio = selectPortfolioTrades({
    trades,
    rules,
    systems,
    portfolio: { id: "p-corte", es_demo: false, fecha_inicio: "2026-12-27" },
  });
  assert.equal(sinCorte.length, 4);
  assert.equal(corteTardio.length, 1);
  assert.equal(corteTardio[0].fecha_operativa, "2026-12-27");
});

test("Helpers de corte: fecha inválida o ausente equivale a todo el historial", () => {
  const trades = history();
  assert.equal(filterTradesByPortfolioStartDate(trades, null).length, 4);
  assert.equal(filterTradesByPortfolioStartDate(trades, undefined).length, 4);
  assert.equal(filterTradesByPortfolioStartDate(trades, "no-es-fecha").length, 4);
  assert.deepEqual(
    filterTradesByPortfolioStartDate(trades, START).map((item) => item.fecha_operativa),
    [START, "2026-12-27"],
  );
  assert.equal(isTradeIncludedByPortfolioStartDate(trades[2], START), true);
  assert.equal(isTradeIncludedByPortfolioStartDate(trades[1], START), false);
});

/* -------------------------------------------------------------------------- */
/*  Motor estadístico                                                        */
/* -------------------------------------------------------------------------- */

test("Motor: ignora las operaciones anteriores a fecha_inicio y las informa aparte", () => {
  const trades = history();
  const result = analyticsFor(trades);

  assert.equal(result.meta.totalInputTrades, 4);
  assert.equal(result.meta.includedTrades, 2);
  assert.equal(result.meta.excludedBeforeStartTrades, 2);
  assert.equal(result.meta.excludedInvalidTrades, 0);
  assert.equal(result.meta.excludedInactiveAssetTrades, 0);
  assert.equal(result.edge.totalOps, 2);
  assert.equal(result.edge.totalR, 1); // −1R del día 26 + 2R del día 27
  assert.equal(result.edge.winRatePct, 50);
  assert.equal(result.daily.tradingDays, 2);
  assert.equal(result.daily.series[0].date, START);
  assert.equal(result.accountHealth.pendingFutureTrades, 0);
});

test("Motor: sin fecha_inicio (o null) sigue leyendo todo el historial", () => {
  const trades = history();
  for (const fecha of [null, undefined]) {
    const result = calculateTradingAnalytics({
      trades,
      portfolio: { ...portfolio, fecha_inicio: fecha },
      assets: simulationAssets,
      now: "2026-12-28T15:00:00.000Z",
    });
    assert.equal(result.meta.includedTrades, 4);
    assert.equal(result.meta.excludedBeforeStartTrades, 0);
    assert.equal(result.edge.totalOps, 4);
    assert.equal(result.edge.totalR, 3);
  }
});

test("Motor: una fecha inválida antes del corte se informa como inválida, no como histórica", () => {
  const trades = [...history(), trade("2026-02-30", 5)];
  const result = analyticsFor(trades);
  assert.equal(result.meta.totalInputTrades, 5);
  assert.equal(result.meta.includedTrades, 2);
  assert.equal(result.meta.excludedBeforeStartTrades, 2);
  assert.equal(result.meta.excludedInvalidTrades, 1);
  assert.equal(result.edge.totalR, 1);
});

test("Motor: el corte también se aplica cuando recibe las operaciones asignadas sin filtrar", () => {
  const trades = history();
  const assigned = selectPortfolioTrades({
    trades,
    rules,
    systems,
    portfolio: { ...portfolio },
    onlyIncluded: false,
    includeBeforeStart: true,
  });
  const analytics = calculateTradingAnalytics({
    trades: assigned,
    portfolio,
    assets: simulationAssets,
    now: "2026-12-28T15:00:00.000Z",
  });
  assert.equal(assigned.length, 4);
  assert.equal(analytics.meta.includedTrades, 2);
  assert.equal(analytics.meta.excludedBeforeStartTrades, 2);
  assert.equal(analytics.edge.totalR, 1);
});

/* -------------------------------------------------------------------------- */
/*  Montecarlo y reporte mensual                                              */
/* -------------------------------------------------------------------------- */

test("Montecarlo: la muestra histórica respeta la fecha_inicio de la cuenta", () => {
  const trades = history();
  const base = { trades, assets: simulationAssets, simulations: 10, horizon: 5, seed: 7 };
  const cutoff = runMonteCarlo({ ...base, portfolio });
  const all = runMonteCarlo({ ...base, portfolio: { ...portfolio, fecha_inicio: null } });
  assert.ok(cutoff);
  assert.ok(all);
  assert.equal(cutoff.tradesUsed, 2);
  assert.equal(all.tradesUsed, 4);
});

test("Reporte mensual: aunque reciba toda la Bitácora, ignora lo anterior al corte", () => {
  const trades = history();
  const analytics = analyticsFor(trades);
  const report = buildMonthlyReport({
    analytics,
    trades,
    portfolio,
    monthKey: "2026-12",
    now: "2026-12-28T15:00:00.000Z",
  });
  assert.equal(report.summary.trades, 2);
  assert.equal(report.summary.totalR, 1);
  assert.equal(report.summary.wins, 1);
  assert.equal(report.summary.losses, 1);
  assert.equal(report.summary.tradingDays, 2);
});

/* -------------------------------------------------------------------------- */
/*  SQL: esquema + migración idempotente                                      */
/* -------------------------------------------------------------------------- */

test("SQL: el esquema nuevo define portfolios.fecha_inicio date nullable", () => {
  const schema = readFileSync(new URL("../schema_supabase.sql", import.meta.url), "utf8");
  const block = schema.match(/create table if not exists public\.portfolios \(([\s\S]*?)\n\);/i);
  assert.ok(block, "No se encontró la tabla portfolios en el esquema.");
  assert.match(block[1], /\bfecha_inicio\s+date\b/i);
  assert.doesNotMatch(block[1], /\bfecha_inicio\s+date\s+not null\b/i);
  assert.match(schema, /comment on column public\.portfolios\.fecha_inicio is/i);
});

test("SQL: migration_fecha_inicio.sql es idempotente, no destructiva y refresca PostgREST", () => {
  const migration = readFileSync(
    new URL("../supabase/migration_fecha_inicio.sql", import.meta.url),
    "utf8",
  );
  assert.ok(
    migration.includes("ALTER TABLE public.portfolios ADD COLUMN IF NOT EXISTS fecha_inicio date;"),
  );
  assert.equal(
    (migration.match(/add column if not exists fecha_inicio date/gi) ?? []).length,
    1,
  );
  assert.match(migration, /^begin;$/m);
  assert.match(migration, /notify pgrst, 'reload schema';\s*commit;\s*$/i);
  assert.doesNotMatch(migration, /\b(drop\s+table|truncate|delete\s+from|update\s+public\.)/i);
});

/* -------------------------------------------------------------------------- */
/*  Formato de la insignia                                                    */
/* -------------------------------------------------------------------------- */

test("Insignia: la fecha se muestra como «26 dic 2026»", () => {
  assert.equal(formatDateWithYear("2026-12-26"), "26 dic 2026");
});
