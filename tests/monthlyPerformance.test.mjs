import test from "node:test";
import assert from "node:assert/strict";
import { calculateTradingAnalytics } from "../src/lib/tradingAnalytics.ts";

const XAUUSD = {
  id: 1,
  system_id: "sys-05",
  simbolo: "XAUUSD",
  rr_objetivo: 0.5,
  desplazamiento_dia: 0,
  orden_intradia: 1,
  activo_en_simulacion: true,
};

function portfolio(overrides = {}) {
  return {
    id: "p-1",
    nombre: "Cuenta Principal",
    capital_base: 1000,
    riesgo_por_operacion: 0.01,
    interes_compuesto: true,
    moneda: "USD",
    max_daily_dd_pct: null,
    max_total_dd_pct: null,
    tipo_dd_total: "estatico",
    ...overrides,
  };
}

let tradeSequence = 0;
function trade(fecha_operativa, resultado_r) {
  tradeSequence += 1;
  return {
    id: `trade-${tradeSequence}`,
    system_id: "sys-05",
    asset_id: 1,
    fecha_operativa,
    resultado_r,
    rr_planificado: 0.5,
    etiqueta_ejecucion: null,
    notas: null,
    imagen_url: null,
    es_demo: false,
    created_at: `${fecha_operativa}T12:00:${String(tradeSequence % 60).padStart(2, "0")}.000Z`,
  };
}

function approx(actual, expected, epsilon = 1e-9, message = "") {
  assert.equal(typeof actual, "number", `Se esperaba un número. ${message}`);
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `${message ? message + ": " : ""}${actual} no es ≈ ${expected}`,
  );
}

const sum = (values) => values.reduce((total, value) => total + value, 0);

function monthlyFixture() {
  return calculateTradingAnalytics({
    trades: [
      trade("2026-01-05", 2),
      trade("2026-01-06", -1),
      trade("2026-01-10", 0.5),
      trade("2026-03-02", 1.5),
      trade("2026-03-03", -0.75),
      trade("2026-04-01", -1),
    ],
    portfolio: portfolio({ interes_compuesto: true }),
    assets: [XAUUSD],
    now: "2026-04-15T15:00:00.000Z",
  });
}

test("Mensual: cada mes trae su PnL en $ sumando los cierres diarios", () => {
  const analytics = monthlyFixture();
  const { byMonth } = analytics.breakdowns;

  assert.deepEqual(
    byMonth.map((bucket) => bucket.key),
    ["2026-01", "2026-02", "2026-03", "2026-04"],
  );
  approx(byMonth[0].totalR, 1.5);
  approx(byMonth[1].totalR, 0);
  approx(byMonth[2].totalR, 0.75);
  approx(byMonth[3].totalR, -1);

  for (const bucket of byMonth) {
    const daily = analytics.daily.series.filter((point) => point.date.startsWith(`${bucket.key}-`));
    approx(bucket.totalUsd, sum(daily.map((point) => point.dailyPnlUsd)), 1e-9, bucket.key);
    assert.equal(bucket.trades, sum(daily.map((point) => point.trades)), bucket.key);
    assert.equal(bucket.days, daily.length, bucket.key);
    assert.ok(Number.isFinite(bucket.totalUsd), bucket.key);
  }

  // Febrero no tuvo actividad: barras en cero, sin dinero inventado.
  assert.equal(byMonth[1].trades, 0);
  assert.equal(byMonth[1].days, 0);
  assert.equal(byMonth[1].totalUsd, 0);

  // El signo que colorea las barras: >= 0R es positivo (incluido el mes plano);
  // solo los meses con totalR < 0 son negativos.
  assert.deepEqual(
    byMonth.map((bucket) => bucket.totalR >= 0),
    [true, true, true, false],
  );
});

test("Mensual: los $ de todos los periodos reconcilian con el resultado neto", () => {
  const analytics = monthlyFixture();
  const { byMonth, byWeek, byWeekday, weekend } = analytics.breakdowns;
  const netProfit = analytics.daily.netProfitUsd;
  const netR = analytics.edge.totalR;

  assert.ok(netProfit > 0);
  approx(sum(byMonth.map((bucket) => bucket.totalUsd)), netProfit, 1e-9, "byMonth $");
  approx(sum(byWeek.map((bucket) => bucket.totalUsd)), netProfit, 1e-9, "byWeek $");
  approx(
    sum(byWeekday.map((bucket) => bucket.totalUsd)) + weekend.totalUsd,
    netProfit,
    1e-9,
    "byWeekday + weekend $",
  );

  approx(sum(byMonth.map((bucket) => bucket.totalR)), netR, 1e-9, "byMonth R");
  approx(sum(byWeek.map((bucket) => bucket.totalR)), netR, 1e-9, "byWeek R");

  // El fin de semana (10-ene) no queda huérfano: suma en la semana y en el mes.
  assert.equal(weekend.trades, 1);
  assert.equal(byMonth[0].trades, 3);
  assert.equal(byWeek.find((bucket) => bucket.weekStart === "2026-01-05")?.totalUsd, byMonth[0].totalUsd);
});

test("Mensual: sin operaciones, los buckets no tienen $ ni NaN", () => {
  const analytics = calculateTradingAnalytics({
    trades: [],
    portfolio: portfolio(),
    assets: [XAUUSD],
    now: "2026-04-15T15:00:00.000Z",
  });
  assert.deepEqual(analytics.breakdowns.byMonth, []);
  assert.equal(analytics.daily.netProfitUsd, 0);
});
