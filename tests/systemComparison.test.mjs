import test from "node:test";
import assert from "node:assert/strict";
import {
  ANNUALIZATION_DAYS,
  compareTradingSystems,
} from "../src/lib/tradingAnalytics.ts";

/* -------------------------------------------------------------------------- */
/*  Fixtures y utilidades                                                     */
/* -------------------------------------------------------------------------- */

const SYSTEM_A = {
  id: "sys-05",
  nombre: "Sistema 1:0.5",
  rr_objetivo: 0.5,
  activo: true,
  created_at: "2026-01-01T00:00:00.000Z",
};
const SYSTEM_B = {
  id: "sys-075",
  nombre: "Sistema 1:0.75",
  rr_objetivo: 0.75,
  activo: true,
  created_at: "2026-01-01T00:00:00.000Z",
};
const SYSTEMS = [SYSTEM_A, SYSTEM_B];

const ASSET_XAU = { id: 1, simbolo: "XAUUSD" };
const ASSET_UK = { id: 2, simbolo: "UK100" };
const ASSET_JP = { id: 3, simbolo: "JP225" };
const ASSET_HK = { id: 4, simbolo: "HK50" };
const ASSETS = [ASSET_XAU, ASSET_UK, ASSET_JP, ASSET_HK];

let tradeSequence = 0;
function trade(overrides = {}) {
  tradeSequence += 1;
  const systemId = overrides.system_id ?? SYSTEM_A.id;
  const assetId = overrides.asset_id ?? ASSET_XAU.id;
  const asset = overrides.asset_id && overrides.asset_id !== ASSET_XAU.id ? null : ASSET_XAU;
  const date = overrides.fecha_operativa ?? "2026-01-01";
  return {
    id: `00000000-0000-4000-8000-${String(tradeSequence).padStart(12, "0")}`,
    system_id: systemId,
    asset_id: assetId,
    fecha_operativa: date,
    resultado_r: 0.5,
    rr_planificado: systemId === SYSTEM_B.id ? 0.75 : 0.5,
    created_at: `${date}T12:00:00.000Z`,
    asset,
    ...overrides,
  };
}

function approx(actual, expected, epsilon = 1e-9, message = "") {
  assert.equal(typeof actual, "number", `Se esperaba un número. ${message}`);
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `${message ? message + ": " : ""}${actual} no es ≈ ${expected} (dif ${Math.abs(actual - expected)})`,
  );
}

function assertFiniteDeep(value, path = "result") {
  if (typeof value === "number") {
    assert.ok(Number.isFinite(value), `${path} debe ser finito, recibido ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertFiniteDeep(item, `${path}[${index}]`));
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, nested] of Object.entries(value)) {
      assertFiniteDeep(nested, `${path}.${key}`);
    }
  }
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function sampleStd(values) {
  const average = mean(values);
  const squares = values.reduce((sum, value) => sum + (value - average) ** 2, 0);
  return Math.sqrt(squares / (values.length - 1));
}

function downsideDev(values) {
  return Math.sqrt(values.reduce((sum, value) => sum + Math.min(0, value) ** 2, 0) / values.length);
}

function flipWinner(winner) {
  return winner === "a" ? "b" : winner === "b" ? "a" : winner;
}

function compare(overrides = {}) {
  return compareTradingSystems({
    trades: [],
    systems: SYSTEMS,
    systemAId: SYSTEM_A.id,
    systemBId: SYSTEM_B.id,
    assets: ASSETS,
    ...overrides,
  });
}

/* -------------------------------------------------------------------------- */
/*  Fixture de métricas: solo XAUUSD, 6 operaciones por sistema               */
/* -------------------------------------------------------------------------- */

const A_RESULTS = [0.5, -1, -1, 0.5, 0.5, -1];
const B_RESULTS = [0.75, -1, 0.75, 0.75, -1, -1];
const METRIC_DATES = [
  "2026-01-01",
  "2026-01-02",
  "2026-01-03",
  "2026-01-04",
  "2026-01-05",
  "2026-01-06",
];

function metricsTrades() {
  return METRIC_DATES.flatMap((date, index) => [
    trade({
      system_id: SYSTEM_A.id,
      fecha_operativa: date,
      resultado_r: A_RESULTS[index],
      created_at: `${date}T12:00:00.000Z`,
    }),
    trade({
      system_id: SYSTEM_B.id,
      fecha_operativa: date,
      resultado_r: B_RESULTS[index],
      created_at: `${date}T12:00:00.000Z`,
    }),
  ]);
}

/* -------------------------------------------------------------------------- */
/*  1. Métricas clave, umbral requerido y ganadores                           */
/* -------------------------------------------------------------------------- */

test("comparador: métricas de ambos sistemas y acierto de equilibrio requerido (66,7 % vs 57,1 %)", () => {
  const result = compare({ trades: metricsTrades() });
  assert.ok(result);

  const a = result.systemA.metrics;
  const b = result.systemB.metrics;

  // Sistema A (1:0.5): 3 ganadoras de 0.5R y 3 perdedoras de −1R.
  assert.equal(a.totalOps, 6);
  assert.equal(a.winningOps, 3);
  assert.equal(a.losingOps, 3);
  assert.equal(a.breakEvenOps, 0);
  assert.equal(a.tradingDays, 6);
  assert.equal(a.winRatePct, 50);
  approx(a.requiredWinRatePct, 100 / 1.5, 1e-9, "equilibrio requerido 1:0.5");
  approx(a.requiredWinRatePct, 66.6666666667, 1e-6);
  approx(a.winRateMarginPct, 50 - 100 / 1.5);
  assert.equal(a.averageWinR, 0.5);
  assert.equal(a.averageLossR, -1);
  assert.equal(a.payoffReal, 0.5);
  assert.equal(a.targetRR, 0.5);
  approx(a.payoffVsTargetRR, 0);
  assert.equal(a.expectancyR, -0.25);
  assert.equal(a.totalR, -1.5);
  assert.equal(a.grossProfitR, 1.5);
  assert.equal(a.grossLossR, 3);
  assert.equal(a.profitFactor, 0.5);
  assert.equal(a.kellyFraction, -0.5);
  assert.equal(a.kellyPct, -50);
  assert.equal(a.maxDrawdownR, 2);
  assert.equal(a.maxLosingStreak, 2);

  // Sharpe y Sortino anualizados √252 sobre los R diarios del sistema.
  approx(a.sharpeAnnualized, (mean(A_RESULTS) / sampleStd(A_RESULTS)) * Math.sqrt(ANNUALIZATION_DAYS));
  approx(a.sortinoAnnualized, (mean(A_RESULTS) / downsideDev(A_RESULTS)) * Math.sqrt(ANNUALIZATION_DAYS));

  // Sistema B (1:0.75): 3 ganadoras de 0.75R y 3 perdedoras de −1R.
  assert.equal(b.totalOps, 6);
  assert.equal(b.winRatePct, 50);
  approx(b.requiredWinRatePct, 100 / 1.75, 1e-9, "equilibrio requerido 1:0.75");
  approx(b.requiredWinRatePct, 57.1428571429, 1e-6);
  approx(b.winRateMarginPct, 50 - 100 / 1.75);
  assert.equal(b.payoffReal, 0.75);
  assert.equal(b.targetRR, 0.75);
  approx(b.payoffVsTargetRR, 0);
  assert.equal(b.expectancyR, -0.125);
  assert.equal(b.totalR, -0.75);
  assert.equal(b.profitFactor, 0.75);
  approx(b.kellyPct, (0.5 - 0.5 / 0.75) * 100);
  assert.equal(b.maxDrawdownR, 2);
  assert.equal(b.maxLosingStreak, 2);
  approx(b.sharpeAnnualized, (mean(B_RESULTS) / sampleStd(B_RESULTS)) * Math.sqrt(ANNUALIZATION_DAYS));
  approx(b.sortinoAnnualized, (mean(B_RESULTS) / downsideDev(B_RESULTS)) * Math.sqrt(ANNUALIZATION_DAYS));

  // Sistema B gana en las métricas donde hay diferencia; empate donde coincide.
  assert.equal(result.winners.winRatePct, "tie");
  assert.equal(result.winners.winRateMarginPct, "b");
  assert.equal(result.winners.payoffReal, "b");
  assert.equal(result.winners.payoffVsTargetRR, "tie");
  assert.equal(result.winners.expectancyR, "b");
  assert.equal(result.winners.totalR, "b");
  assert.equal(result.winners.profitFactor, "b");
  assert.equal(result.winners.kellyPct, "b");
  assert.equal(result.winners.sharpeAnnualized, "b");
  assert.equal(result.winners.sortinoAnnualized, "b");
  assert.equal(result.winners.maxDrawdownR, "tie");
  assert.equal(result.winners.maxLosingStreak, "tie");

  assertFiniteDeep(result);
});

/* -------------------------------------------------------------------------- */
/*  2. Curva de capital superpuesta y alineación por fecha operativa          */
/* -------------------------------------------------------------------------- */

test("comparador: curva superpuesta unifica fechas y arrastra el acumulado sin inventar operaciones", () => {
  const trades = [
    trade({ system_id: SYSTEM_A.id, fecha_operativa: "2026-01-01", resultado_r: 0.5 }),
    trade({ system_id: SYSTEM_A.id, fecha_operativa: "2026-01-03", resultado_r: -1 }),
    trade({ system_id: SYSTEM_A.id, fecha_operativa: "2026-01-04", resultado_r: 0.5 }),
    trade({ system_id: SYSTEM_B.id, fecha_operativa: "2026-01-02", resultado_r: 0.75 }),
    trade({ system_id: SYSTEM_B.id, fecha_operativa: "2026-01-03", resultado_r: 0.75 }),
  ];

  const result = compare({ trades });
  assert.ok(result);
  assert.deepEqual(result.curve, [
    {
      date: "2026-01-01",
      cumulativeA: 0.5,
      cumulativeB: 0,
      dailyA: 0.5,
      dailyB: 0,
      tradesA: 1,
      tradesB: 0,
      advantageR: 0.5,
    },
    {
      date: "2026-01-02",
      cumulativeA: 0.5,
      cumulativeB: 0.75,
      dailyA: 0,
      dailyB: 0.75,
      tradesA: 0,
      tradesB: 1,
      advantageR: -0.25,
    },
    {
      date: "2026-01-03",
      cumulativeA: -0.5,
      cumulativeB: 1.5,
      dailyA: -1,
      dailyB: 0.75,
      tradesA: 1,
      tradesB: 1,
      advantageR: -2,
    },
    {
      date: "2026-01-04",
      cumulativeA: 0,
      cumulativeB: 1.5,
      dailyA: 0.5,
      dailyB: 0,
      tradesA: 1,
      tradesB: 0,
      advantageR: -1.5,
    },
  ]);

  // El último punto de cada curva coincide con el R acumulado de su sistema.
  const last = result.curve[result.curve.length - 1];
  assert.equal(last.cumulativeA, result.systemA.metrics.totalR);
  assert.equal(last.cumulativeB, result.systemB.metrics.totalR);
  assert.equal(result.systemA.metrics.totalR, 0);
  assert.equal(result.systemB.metrics.totalR, 1.5);
  assert.equal(result.meta.firstDate, "2026-01-01");
  assert.equal(result.meta.lastDate, "2026-01-04");
  assertFiniteDeep(result);
});

/* -------------------------------------------------------------------------- */
/*  3. Desglose por activo, filtros y ganadores                                */
/* -------------------------------------------------------------------------- */

function assetTrades() {
  return [
    // Sistema A · 1:0.5
    trade({ system_id: SYSTEM_A.id, asset_id: ASSET_XAU.id, asset: ASSET_XAU, fecha_operativa: "2026-01-10", resultado_r: 0.5 }),
    trade({ system_id: SYSTEM_A.id, asset_id: ASSET_XAU.id, asset: ASSET_XAU, fecha_operativa: "2026-01-11", resultado_r: -1 }),
    trade({ system_id: SYSTEM_A.id, asset_id: ASSET_UK.id, asset: ASSET_UK, fecha_operativa: "2026-01-10", resultado_r: 0.5 }),
    trade({ system_id: SYSTEM_A.id, asset_id: ASSET_UK.id, asset: ASSET_UK, fecha_operativa: "2026-01-11", resultado_r: 0.5 }),
    trade({ system_id: SYSTEM_A.id, asset_id: ASSET_JP.id, asset: ASSET_JP, fecha_operativa: "2026-01-12", resultado_r: 0.5 }),
    // Sistema B · 1:0.75
    trade({ system_id: SYSTEM_B.id, asset_id: ASSET_XAU.id, asset: ASSET_XAU, fecha_operativa: "2026-01-10", resultado_r: 0.75 }),
    trade({ system_id: SYSTEM_B.id, asset_id: ASSET_XAU.id, asset: ASSET_XAU, fecha_operativa: "2026-01-11", resultado_r: 0.75 }),
    trade({ system_id: SYSTEM_B.id, asset_id: ASSET_XAU.id, asset: ASSET_XAU, fecha_operativa: "2026-01-12", resultado_r: -1 }),
    trade({ system_id: SYSTEM_B.id, asset_id: ASSET_UK.id, asset: ASSET_UK, fecha_operativa: "2026-01-11", resultado_r: -1 }),
    trade({ system_id: SYSTEM_B.id, asset_id: ASSET_UK.id, asset: ASSET_UK, fecha_operativa: "2026-01-12", resultado_r: -1 }),
    trade({ system_id: SYSTEM_B.id, asset_id: ASSET_HK.id, asset: ASSET_HK, fecha_operativa: "2026-01-12", resultado_r: 0.75 }),
  ];
}

test("comparador: por defecto solo activos en común y desglose cruzado con ganador por métrica", () => {
  const result = compare({ trades: assetTrades() });
  assert.ok(result);

  assert.equal(result.meta.assetScope, "common");
  assert.deepEqual(result.meta.availableAssets, ["HK50", "JP225", "UK100", "XAUUSD"]);
  assert.deepEqual(result.meta.commonAssets, ["UK100", "XAUUSD"]);
  assert.deepEqual(result.meta.selectedAssets, ["UK100", "XAUUSD"]);
  assert.deepEqual(result.byAsset.map((row) => row.simbolo), ["UK100", "XAUUSD"]);

  // Solo se incluyen las operaciones de los activos en común.
  assert.equal(result.systemA.metrics.totalOps, 4);
  assert.equal(result.systemB.metrics.totalOps, 5);
  assert.equal(result.systemA.metrics.totalR, 0.5);
  assert.equal(result.systemB.metrics.totalR, -1.5);

  const uk = result.byAsset.find((row) => row.simbolo === "UK100");
  assert.deepEqual(uk.a, { totalOps: 2, winRatePct: 100, expectancyR: 0.5, totalR: 1 });
  assert.deepEqual(uk.b, { totalOps: 2, winRatePct: 0, expectancyR: -1, totalR: -2 });
  assert.deepEqual(uk.winners, { winRatePct: "a", expectancyR: "a", totalR: "a" });
  assert.equal(uk.overallWinner, "a");

  const xau = result.byAsset.find((row) => row.simbolo === "XAUUSD");
  assert.equal(xau.a.totalOps, 2);
  assert.equal(xau.a.totalR, -0.5);
  approx(xau.a.expectancyR, -0.25);
  assert.equal(xau.a.winRatePct, 50);
  assert.equal(xau.b.totalOps, 3);
  assert.equal(xau.b.totalR, 0.5);
  approx(xau.b.expectancyR, 0.5 / 3);
  approx(xau.b.winRatePct, (2 / 3) * 100);
  assert.deepEqual(xau.winners, { winRatePct: "b", expectancyR: "b", totalR: "b" });
  assert.equal(xau.overallWinner, "b");

  assertFiniteDeep(result);
});

test("comparador: filtros 'all', símbolo concreto (insensible a mayúsculas) y lista de activos", () => {
  const trades = assetTrades();

  const all = compare({ trades, assetFilter: "all" });
  assert.ok(all);
  assert.equal(all.meta.assetScope, "all");
  assert.deepEqual(all.meta.selectedAssets, ["HK50", "JP225", "UK100", "XAUUSD"]);
  assert.deepEqual(all.byAsset.map((row) => row.simbolo), ["HK50", "JP225", "UK100", "XAUUSD"]);
  assert.equal(all.systemA.metrics.totalOps, 5);
  assert.equal(all.systemB.metrics.totalOps, 6);

  // Activos sin muestra en un lado: se muestran con ceros/null y sin ganador.
  const hk = all.byAsset.find((row) => row.simbolo === "HK50");
  assert.equal(hk.a.totalOps, 0);
  assert.equal(hk.a.winRatePct, null);
  assert.equal(hk.a.expectancyR, null);
  assert.equal(hk.a.totalR, 0);
  assert.equal(hk.b.totalOps, 1);
  assert.equal(hk.b.totalR, 0.75);
  assert.deepEqual(hk.winners, { winRatePct: "none", expectancyR: "none", totalR: "none" });
  assert.equal(hk.overallWinner, "none");

  const jp = all.byAsset.find((row) => row.simbolo === "JP225");
  assert.equal(jp.a.totalOps, 1);
  assert.equal(jp.b.totalOps, 0);
  assert.equal(jp.b.winRatePct, null);
  assert.equal(jp.overallWinner, "none");

  const onlyXau = compare({ trades, assetFilter: " xauusd " });
  assert.ok(onlyXau);
  assert.equal(onlyXau.meta.assetScope, "selected");
  assert.deepEqual(onlyXau.meta.selectedAssets, ["XAUUSD"]);
  assert.deepEqual(onlyXau.byAsset.map((row) => row.simbolo), ["XAUUSD"]);
  assert.equal(onlyXau.systemA.metrics.totalOps, 2);
  assert.equal(onlyXau.systemB.metrics.totalOps, 3);
  // El filtro de activo también afecta a la curva.
  assert.equal(onlyXau.curve.length, 3);
  assert.equal(onlyXau.curve[onlyXau.curve.length - 1].cumulativeB, 0.5);

  const list = compare({ trades, assetFilter: ["HK50", "XAUUSD"] });
  assert.ok(list);
  assert.deepEqual(list.meta.selectedAssets, ["HK50", "XAUUSD"]);
  assert.deepEqual(list.byAsset.map((row) => row.simbolo), ["HK50", "XAUUSD"]);

  // Lista vacía = sin filtro → activos en común, como el valor por defecto.
  const emptyList = compare({ trades, assetFilter: [] });
  assert.ok(emptyList);
  assert.equal(emptyList.meta.assetScope, "common");
  assert.deepEqual(emptyList.meta.selectedAssets, ["UK100", "XAUUSD"]);

  const unknown = compare({ trades, assetFilter: "NOPE" });
  assert.ok(unknown);
  assert.equal(unknown.meta.assetScope, "selected");
  assert.deepEqual(unknown.meta.selectedAssets, []);
  assert.deepEqual(unknown.byAsset, []);
  assert.deepEqual(unknown.curve, []);
  assert.equal(unknown.systemA.metrics.totalOps, 0);
  assert.equal(unknown.systemB.metrics.totalOps, 0);
  for (const winner of Object.values(unknown.winners)) assert.equal(winner, "none");

  // Un activo que solo opera un sistema no es "en común" pero sí se puede pedir.
  const onlyJp = compare({ trades, assetFilter: "JP225" });
  assert.ok(onlyJp);
  assert.equal(onlyJp.systemA.metrics.totalOps, 1);
  assert.equal(onlyJp.systemB.metrics.totalOps, 0);
  assert.equal(onlyJp.systemB.metrics.expectancyR, null);
  for (const winner of Object.values(onlyJp.winners)) assert.equal(winner, "none");
  assert.equal(onlyJp.byAsset[0].overallWinner, "none");
  // La curva solo tiene la fecha de A; B se queda en 0.
  assert.equal(onlyJp.curve.length, 1);
  assert.equal(onlyJp.curve[0].cumulativeA, 0.5);
  assert.equal(onlyJp.curve[0].cumulativeB, 0);

  assertFiniteDeep(all);
  assertFiniteDeep(onlyXau);
});

/* -------------------------------------------------------------------------- */
/*  4. Rango de fechas inclusivo y casos límite                               */
/* -------------------------------------------------------------------------- */

test("comparador: rango de fechas inclusivo, extremos abiertos y rango invertido", () => {
  const trades = metricsTrades();

  const windowed = compare({ trades, dateFrom: "2026-01-02", dateTo: "2026-01-04" });
  assert.ok(windowed);
  assert.equal(windowed.meta.dateFrom, "2026-01-02");
  assert.equal(windowed.meta.dateTo, "2026-01-04");
  assert.equal(windowed.meta.firstDate, "2026-01-02");
  assert.equal(windowed.meta.lastDate, "2026-01-04");
  assert.deepEqual(windowed.curve.map((point) => point.date), [
    "2026-01-02",
    "2026-01-03",
    "2026-01-04",
  ]);
  // A: −1 − 1 + 0.5 = −1.5 · B: −1 + 0.75 + 0.75 = 0.5
  assert.equal(windowed.systemA.metrics.totalOps, 3);
  assert.equal(windowed.systemA.metrics.totalR, -1.5);
  assert.equal(windowed.systemB.metrics.totalOps, 3);
  assert.equal(windowed.systemB.metrics.totalR, 0.5);

  const fromOnly = compare({ trades, dateFrom: "2026-01-05" });
  assert.ok(fromOnly);
  assert.equal(fromOnly.systemA.metrics.totalOps, 2);
  assert.equal(fromOnly.systemB.metrics.totalOps, 2);
  assert.equal(fromOnly.meta.dateTo, null);
  assert.equal(fromOnly.meta.lastDate, "2026-01-06");

  const toOnly = compare({ trades, dateTo: "2026-01-01" });
  assert.ok(toOnly);
  assert.equal(toOnly.systemA.metrics.totalOps, 1);
  assert.equal(toOnly.systemA.metrics.totalR, 0.5);
  assert.equal(toOnly.systemA.metrics.requiredWinRatePct, 100 / 1.5);
  assert.equal(toOnly.systemB.metrics.totalOps, 1);
  assert.equal(toOnly.systemB.metrics.totalR, 0.75);

  // Fecha inválida: se ignora el extremo (queda abierto), no rompe el cálculo.
  const invalidBound = compare({ trades, dateFrom: "2026-02-30", dateTo: "not-a-date" });
  assert.ok(invalidBound);
  assert.equal(invalidBound.systemA.metrics.totalOps, 6);
  assert.equal(invalidBound.meta.dateFrom, null);
  assert.equal(invalidBound.meta.dateTo, null);

  // Rango invertido: sin operaciones, sin activos y sin NaN/Infinity.
  const reversed = compare({ trades, dateFrom: "2026-01-05", dateTo: "2026-01-02" });
  assert.ok(reversed);
  assert.deepEqual(reversed.curve, []);
  assert.deepEqual(reversed.byAsset, []);
  assert.deepEqual(reversed.meta.selectedAssets, []);
  assert.equal(reversed.meta.firstDate, null);
  assert.equal(reversed.meta.lastDate, null);
  assert.equal(reversed.systemA.metrics.totalOps, 0);
  assert.equal(reversed.systemB.metrics.totalOps, 0);
  assertFiniteDeep(reversed);
});

test("comparador: sin operaciones devuelve ceros/null, nunca NaN/Infinity", () => {
  const result = compare({ trades: [] });
  assert.ok(result);

  for (const side of [result.systemA, result.systemB]) {
    const metrics = side.metrics;
    assert.equal(metrics.totalOps, 0);
    assert.equal(metrics.winningOps, 0);
    assert.equal(metrics.losingOps, 0);
    assert.equal(metrics.breakEvenOps, 0);
    assert.equal(metrics.tradingDays, 0);
    assert.equal(metrics.winRatePct, null);
    assert.equal(metrics.winRateMarginPct, null);
    assert.equal(metrics.averageWinR, null);
    assert.equal(metrics.averageLossR, null);
    assert.equal(metrics.payoffReal, null);
    assert.equal(metrics.payoffVsTargetRR, null);
    assert.equal(metrics.expectancyR, null);
    assert.equal(metrics.totalR, 0);
    assert.equal(metrics.grossProfitR, 0);
    assert.equal(metrics.grossLossR, 0);
    assert.equal(metrics.profitFactor, null);
    assert.equal(metrics.kellyFraction, null);
    assert.equal(metrics.kellyPct, null);
    assert.equal(metrics.sharpeAnnualized, null);
    assert.equal(metrics.sortinoAnnualized, null);
    assert.equal(metrics.maxDrawdownR, 0);
    assert.equal(metrics.maxLosingStreak, 0);
    // El umbral requerido depende solo del R:R objetivo del sistema.
    assert.equal(typeof metrics.requiredWinRatePct, "number");
  }

  approx(result.systemA.metrics.requiredWinRatePct, 66.6666666667, 1e-6);
  approx(result.systemB.metrics.requiredWinRatePct, 57.1428571429, 1e-6);
  assert.deepEqual(result.curve, []);
  assert.deepEqual(result.byAsset, []);
  assert.deepEqual(result.meta.selectedAssets, []);
  assert.deepEqual(result.meta.commonAssets, []);
  assert.deepEqual(result.meta.availableAssets, []);
  assert.equal(result.meta.firstDate, null);
  assert.equal(result.meta.lastDate, null);
  for (const winner of Object.values(result.winners)) assert.equal(winner, "none");
  assertFiniteDeep(result);
});

test("comparador: descarta operaciones inválidas y devuelve null si falta un sistema", () => {
  const trades = [
    trade({ system_id: SYSTEM_A.id, fecha_operativa: "2026-01-01", resultado_r: 0.5 }),
    trade({ system_id: SYSTEM_A.id, fecha_operativa: "2026-02-30", resultado_r: 0.5 }),
    trade({ system_id: SYSTEM_A.id, fecha_operativa: "2026-01-02", resultado_r: Number.NaN }),
    trade({ system_id: SYSTEM_B.id, fecha_operativa: "2026-01-01", resultado_r: 0.75 }),
  ];
  const result = compare({ trades });
  assert.ok(result);
  assert.equal(result.systemA.metrics.totalOps, 1);
  assert.equal(result.systemB.metrics.totalOps, 1);
  assertFiniteDeep(result);

  assert.equal(compare({ trades, systemAId: "no-existe" }), null);
  assert.equal(compare({ trades, systemBId: "no-existe" }), null);
});

test("comparador: mismo sistema en A y B deja todas las métricas comparables empatadas", () => {
  const result = compare({
    trades: metricsTrades(),
    systemAId: SYSTEM_A.id,
    systemBId: SYSTEM_A.id,
  });
  assert.ok(result);
  assert.deepEqual(result.systemA.metrics, result.systemB.metrics);
  assert.equal(result.systemA.metrics.totalOps, 6);
  for (const winner of Object.values(result.winners)) assert.equal(winner, "tie");
  assert.equal(result.curve.length, 6);
  for (const point of result.curve) {
    assert.equal(point.cumulativeA, point.cumulativeB);
    assert.equal(point.advantageR, 0);
  }
  for (const row of result.byAsset) {
    assert.equal(row.overallWinner, "tie");
    assert.deepEqual(row.winners, { winRatePct: "tie", expectancyR: "tie", totalR: "tie" });
  }
});

/* -------------------------------------------------------------------------- */
/*  5. Simetría al intercambiar A y B                                         */
/* -------------------------------------------------------------------------- */

test("comparador: intercambiar A y B intercambia métricas, curva y ganadores", () => {
  const trades = assetTrades();
  const normal = compare({ trades });
  const swapped = compare({
    trades,
    systemAId: SYSTEM_B.id,
    systemBId: SYSTEM_A.id,
  });
  assert.ok(normal);
  assert.ok(swapped);

  assert.deepEqual(swapped.systemA.metrics, normal.systemB.metrics);
  assert.deepEqual(swapped.systemB.metrics, normal.systemA.metrics);
  assert.equal(swapped.systemA.id, SYSTEM_B.id);
  assert.equal(swapped.systemB.id, SYSTEM_A.id);
  assert.deepEqual(swapped.meta.commonAssets, normal.meta.commonAssets);

  for (const [key, winner] of Object.entries(normal.winners)) {
    assert.equal(swapped.winners[key], flipWinner(winner), `ganador de ${key}`);
  }

  assert.equal(swapped.curve.length, normal.curve.length);
  normal.curve.forEach((point, index) => {
    const other = swapped.curve[index];
    assert.equal(other.date, point.date);
    assert.equal(other.cumulativeA, point.cumulativeB);
    assert.equal(other.cumulativeB, point.cumulativeA);
    assert.equal(other.dailyA, point.dailyB);
    assert.equal(other.dailyB, point.dailyA);
    assert.equal(other.tradesA, point.tradesB);
    assert.equal(other.tradesB, point.tradesA);
    approx(other.advantageR, point.advantageR === 0 ? 0 : -point.advantageR);
  });

  assert.equal(swapped.byAsset.length, normal.byAsset.length);
  normal.byAsset.forEach((row, index) => {
    const other = swapped.byAsset[index];
    assert.equal(other.simbolo, row.simbolo);
    assert.deepEqual(other.a, row.b);
    assert.deepEqual(other.b, row.a);
    assert.equal(other.winners.winRatePct, flipWinner(row.winners.winRatePct));
    assert.equal(other.winners.expectancyR, flipWinner(row.winners.expectancyR));
    assert.equal(other.winners.totalR, flipWinner(row.winners.totalR));
    assert.equal(other.overallWinner, flipWinner(row.overallWinner));
  });
});

/* -------------------------------------------------------------------------- */
/*  6. Profit Factor sin pérdidas y Kelly                                   */
/* -------------------------------------------------------------------------- */

test("comparador: Profit Factor sin pérdidas gana a uno finito sin devolver Infinity", () => {
  const trades = [
    trade({ system_id: SYSTEM_A.id, fecha_operativa: "2026-01-01", resultado_r: 0.5 }),
    trade({ system_id: SYSTEM_A.id, fecha_operativa: "2026-01-02", resultado_r: 0.5 }),
    trade({ system_id: SYSTEM_B.id, fecha_operativa: "2026-01-01", resultado_r: 0.75 }),
    trade({ system_id: SYSTEM_B.id, fecha_operativa: "2026-01-02", resultado_r: -1 }),
  ];
  const result = compare({ trades });
  assert.ok(result);

  const a = result.systemA.metrics;
  const b = result.systemB.metrics;
  assert.equal(a.grossLossR, 0);
  assert.equal(a.grossProfitR, 1);
  assert.equal(a.profitFactor, null);
  assert.equal(a.payoffReal, null);
  assert.equal(a.kellyPct, null);
  assert.equal(b.profitFactor, 0.75);
  assert.equal(result.winners.profitFactor, "a");
  // Sin pérdidas no hay payoff/Kelly comparable → sin ganador en esas métricas.
  assert.equal(result.winners.payoffReal, "none");
  assert.equal(result.winners.kellyPct, "none");
  assert.equal(result.winners.expectancyR, "a");
  assert.equal(result.winners.maxDrawdownR, "a"); // A 0R de caída vs B 1R: gana quien menos cae.
  assertFiniteDeep(result);
});

test("comparador: usa el catálogo de activos como respaldo si la operación no trae asset", () => {
  const trades = [
    trade({
      system_id: SYSTEM_A.id,
      asset_id: ASSET_UK.id,
      asset: null,
      fecha_operativa: "2026-01-01",
      resultado_r: 0.5,
    }),
    trade({
      system_id: SYSTEM_B.id,
      asset_id: ASSET_UK.id,
      asset: null,
      fecha_operativa: "2026-01-01",
      resultado_r: 0.75,
    }),
  ];
  const result = compare({ trades, assets: [ASSET_UK] });
  assert.ok(result);
  assert.deepEqual(result.meta.availableAssets, ["UK100"]);
  assert.deepEqual(result.meta.commonAssets, ["UK100"]);
  assert.equal(result.byAsset[0].simbolo, "UK100");
  assert.equal(result.systemA.metrics.totalR, 0.5);
  assert.equal(result.systemB.metrics.totalR, 0.75);
});

test("comparador: sin ids explícitos elige por defecto 1:0.5 (A) vs 1:0.75 (B)", () => {
  // El orden del arreglo no importa: el default es por R:R objetivo, no por posición.
  const systems = [SYSTEM_B, SYSTEM_A];
  const result = compareTradingSystems({ trades: metricsTrades(), systems });
  assert.ok(result);
  assert.equal(result.systemA.id, SYSTEM_A.id);
  assert.equal(result.systemB.id, SYSTEM_B.id);
  assert.equal(result.systemA.rrObjetivo, 0.5);
  assert.equal(result.systemB.rrObjetivo, 0.75);
  assert.equal(result.systemA.metrics.totalR, -1.5);
  assert.equal(result.systemB.metrics.totalR, -0.75);

  // Si no existen 0.5/0.75, se usan los dos primeros sistemas distintos por posición.
  const otherA = { ...SYSTEM_A, id: "sys-1", nombre: "Sistema 1:1", rr_objetivo: 1 };
  const otherB = { ...SYSTEM_B, id: "sys-2", nombre: "Sistema 1:2", rr_objetivo: 2 };
  const fallback = compareTradingSystems({
    trades: [
      trade({ system_id: otherA.id, fecha_operativa: "2026-01-01", resultado_r: 1 }),
      trade({ system_id: otherB.id, fecha_operativa: "2026-01-01", resultado_r: -1 }),
    ],
    systems: [otherA, otherB],
  });
  assert.ok(fallback);
  assert.equal(fallback.systemA.id, otherA.id);
  assert.equal(fallback.systemB.id, otherB.id);

  // Un id explícito inexistente sigue devolviendo null (no cae al default).
  assert.equal(compareTradingSystems({ trades: [], systems: [SYSTEM_A, SYSTEM_B], systemAId: "x" }), null);
  // Con un solo sistema y sin ids no hay comparación posible.
  assert.equal(compareTradingSystems({ trades: [], systems: [SYSTEM_A] }), null);
});

test("comparador: preserva el orden_intradia de cada system_asset y no altera las rachas", () => {
  // El orden configurado agrupa UK100 (01) antes que XAUUSD (02). Por
  // created_at, en cambio, las pérdidas quedarían intercaladas y la racha
  // perdedora sería 2 en vez de 1.
  const systemAssets = [
    { id: 101, orden_intradia: 1 },
    { id: 102, orden_intradia: 2 },
  ];
  const trades = [
    trade({
      system_id: SYSTEM_A.id,
      system_asset_id: 101,
      asset_id: ASSET_UK.id,
      asset: { id: ASSET_UK.id, simbolo: "UK100", orden_intradia: 99 },
      fecha_operativa: "2026-01-05",
      resultado_r: -1,
      created_at: "2026-01-05T09:00:00.000Z",
    }),
    trade({
      system_id: SYSTEM_A.id,
      system_asset_id: 102,
      asset_id: ASSET_XAU.id,
      asset: { id: ASSET_XAU.id, simbolo: "XAUUSD", orden_intradia: 98 },
      fecha_operativa: "2026-01-05",
      resultado_r: -1,
      created_at: "2026-01-05T09:30:00.000Z",
    }),
    trade({
      system_id: SYSTEM_A.id,
      system_asset_id: 101,
      asset_id: ASSET_UK.id,
      asset: { id: ASSET_UK.id, simbolo: "UK100", orden_intradia: 99 },
      fecha_operativa: "2026-01-05",
      resultado_r: 0.5,
      created_at: "2026-01-05T10:00:00.000Z",
    }),
    trade({
      system_id: SYSTEM_A.id,
      system_asset_id: 102,
      asset_id: ASSET_XAU.id,
      asset: { id: ASSET_XAU.id, simbolo: "XAUUSD", orden_intradia: 98 },
      fecha_operativa: "2026-01-05",
      resultado_r: 0.5,
      created_at: "2026-01-05T10:30:00.000Z",
    }),
  ];

  const result = compare({ trades, systemAssets, assetFilter: "all" });
  assert.ok(result);
  // Orden canónico: UK −1, UK +0.5, XAU −1, XAU +0.5.
  assert.equal(result.systemA.metrics.totalOps, 4);
  assert.equal(result.systemA.metrics.maxLosingStreak, 1);
  assert.equal(result.systemA.metrics.maxWinningStreak, 1);
  assert.equal(result.systemA.metrics.totalR, -1);
  assertFiniteDeep(result);

  // Respaldo: si no llega systemAssets, se usa el orden hidratado en trade.asset.
  const hydrated = trades.map((item) => ({
    ...item,
    asset: { ...item.asset, orden_intradia: item.system_asset_id === 101 ? 1 : 2 },
  }));
  const fallback = compare({ trades: hydrated, assetFilter: "all" });
  assert.ok(fallback);
  assert.equal(fallback.systemA.metrics.maxLosingStreak, 1);
  assert.equal(fallback.systemA.metrics.maxWinningStreak, 1);
});

test("comparador: los Break-Even (0R) son neutros en margen de equilibrio y Kelly", () => {
  // Sistema A (objetivo 1:0.5): 4 ganadoras +0.5R, 4 perdedoras −1R y 2 BE.
  const trades = [
    ...Array.from({ length: 4 }, (_, index) =>
      trade({
        system_id: SYSTEM_A.id,
        fecha_operativa: `2026-01-0${index + 1}`,
        resultado_r: 0.5,
      }),
    ),
    ...Array.from({ length: 4 }, (_, index) =>
      trade({
        system_id: SYSTEM_A.id,
        fecha_operativa: `2026-01-0${index + 5}`,
        resultado_r: -1,
      }),
    ),
    trade({ system_id: SYSTEM_A.id, fecha_operativa: "2026-01-09", resultado_r: 0 }),
    trade({ system_id: SYSTEM_A.id, fecha_operativa: "2026-01-10", resultado_r: 0 }),
  ];
  const result = compare({ trades, assetFilter: "all" });
  assert.ok(result);
  const a = result.systemA.metrics;
  assert.equal(a.totalOps, 10);
  assert.equal(a.winningOps, 4);
  assert.equal(a.losingOps, 4);
  assert.equal(a.breakEvenOps, 2);
  assert.equal(a.winRatePct, 40);
  // Umbral teórico del 1:0.5 ajustado por 20 % de 0R: 0,8 × 100 / 1,5.
  approx(a.requiredWinRatePct, 80 / 1.5);
  approx(a.winRateMarginPct, 40 - 80 / 1.5);
  approx(a.payoffReal, 0.5);
  // Kelly = p − q / payoff = 0,4 − 0,4 / 0,5 = −0,4.
  approx(a.kellyFraction, -0.4);
  approx(a.kellyPct, -40);
  assertFiniteDeep(result);
});
