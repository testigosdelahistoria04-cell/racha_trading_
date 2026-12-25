import test from "node:test";
import assert from "node:assert/strict";
import {
  MONTE_CARLO_DEFAULT_SEED,
  MONTE_CARLO_HORIZONS,
  runMonteCarlo,
} from "../src/lib/tradingAnalytics.ts";

/* -------------------------------------------------------------------------- */
/*  Fixtures                                                                  */
/* -------------------------------------------------------------------------- */

const XAUUSD = {
  id: 1,
  system_id: "sys-xau",
  simbolo: "XAUUSD",
  rr_objetivo: 2,
  desplazamiento_dia: 0,
  orden_intradia: 1,
  activo_en_simulacion: true,
};

const UK100 = {
  id: 2,
  system_id: "sys-uk",
  simbolo: "UK100",
  rr_objetivo: 0.5,
  desplazamiento_dia: 0,
  orden_intradia: 2,
  activo_en_simulacion: true,
};

let sequence = 0;
function trade(resultado_r, overrides = {}) {
  sequence += 1;
  return {
    id: `mc-trade-${sequence}`,
    system_id: "sys-xau",
    asset_id: 1,
    fecha_operativa: "2026-12-01",
    resultado_r,
    rr_planificado: 2,
    created_at: `2026-12-01T12:00:${String(sequence % 60).padStart(2, "0")}.000Z`,
    ...overrides,
  };
}

function portfolio(overrides = {}) {
  return {
    id: "p-1",
    nombre: "Cuenta Principal",
    capital_base: 1000,
    riesgo_por_operacion: 0.01,
    interes_compuesto: false,
    moneda: "USD",
    max_daily_dd_pct: null,
    max_total_dd_pct: null,
    tipo_dd_total: "estatico",
    ...overrides,
  };
}

function baseInput(overrides = {}) {
  return {
    trades: [trade(1), trade(1), trade(-1), trade(-0.5)],
    portfolio: portfolio(),
    assets: [XAUUSD, UK100],
    horizon: 50,
    targetReturnPct: 10,
    mode: "historical",
    simulations: 1000,
    seed: 123456,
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

/* -------------------------------------------------------------------------- */
/*  Contrato general y reproducibilidad                                       */
/* -------------------------------------------------------------------------- */

test("Monte Carlo: misma entrada y semilla producen el mismo resultado", () => {
  const first = runMonteCarlo(baseInput());
  const second = runMonteCarlo(baseInput());
  assert.ok(first);
  assert.deepEqual(first, second);

  const otherSeed = runMonteCarlo(baseInput({ seed: 987654 }));
  assert.ok(otherSeed);
  assert.notDeepEqual(first.fan, otherSeed.fan);
});

test("Monte Carlo: usa 1,000 simulaciones por defecto y semilla estable", () => {
  const { simulations, seed, ...rest } = baseInput();
  const result = runMonteCarlo(rest);
  assert.ok(result);
  assert.equal(result.simulations, 1000);
  assert.equal(result.seed, MONTE_CARLO_DEFAULT_SEED);
  assert.equal(result.horizon, 50);
  assert.equal(result.mode, "historical");
  assert.deepEqual([...MONTE_CARLO_HORIZONS], [50, 100, 200]);
});

test("Monte Carlo: probabilidades y conteos forman una partición coherente", () => {
  const result = runMonteCarlo(baseInput({ simulations: 1500 }));
  assert.ok(result);

  assert.equal(result.counts.target + result.counts.ruin + result.counts.unresolved, 1500);
  approx(
    result.probabilityTargetPct + result.probabilityRuinPct + result.probabilityUnresolvedPct,
    100,
    1e-9,
  );
  approx(result.probabilityTargetPct, (result.counts.target / 1500) * 100);
  approx(result.probabilityRuinPct, (result.counts.ruin / 1500) * 100);
});

test("Monte Carlo: abanico de la operación 0 a la N y percentiles ordenados", () => {
  const result = runMonteCarlo(baseInput({ horizon: 100, targetReturnPct: 10 }));
  assert.ok(result);
  assert.equal(result.fan.length, 101);

  const start = result.fan[0];
  assert.equal(start.trade, 0);
  assert.equal(start.p5, 1000);
  assert.equal(start.p50, 1000);
  assert.equal(start.p95, 1000);
  assert.equal(start.drawdownLimit, null);

  for (const point of result.fan) {
    assert.ok(point.p5 <= point.p50 + 1e-9);
    assert.ok(point.p50 <= point.p95 + 1e-9);
    assert.equal(point.drawdownLimit, null);
  }

  const { p5, p50, p95 } = result.finalEquityPercentiles;
  assert.ok(p5 <= p50 && p50 <= p95);
  approx(p50, result.fan[result.fan.length - 1].p50);
  approx(p50, result.medianFinalEquityUsd);
});

test("Monte Carlo: escenarios conservador, mediano y optimista son coherentes", () => {
  const result = runMonteCarlo(
    baseInput({
      simulations: 2000,
      horizon: 100,
      targetReturnPct: 15,
      portfolio: portfolio({ max_total_dd_pct: 12, riesgo_por_operacion: 0.02 }),
    }),
  );
  assert.ok(result);

  const { conservative, median, optimistic } = result.scenarios;
  assert.equal(conservative.key, "conservative");
  assert.equal(median.key, "median");
  assert.equal(optimistic.key, "optimistic");

  assert.ok(conservative.finalEquityUsd <= median.finalEquityUsd + 1e-9);
  assert.ok(median.finalEquityUsd <= optimistic.finalEquityUsd + 1e-9);
  assert.ok(conservative.maxDrawdownPct >= median.maxDrawdownPct - 1e-9);
  assert.ok(median.maxDrawdownPct >= optimistic.maxDrawdownPct - 1e-9);

  approx(conservative.finalEquityUsd, result.finalEquityPercentiles.p5);
  approx(median.finalEquityUsd, result.finalEquityPercentiles.p50);
  approx(optimistic.finalEquityUsd, result.finalEquityPercentiles.p95);
  approx(conservative.maxDrawdownPct, result.maxDrawdownPctPercentiles.p95);
  approx(median.maxDrawdownPct, result.maxDrawdownPctPercentiles.p50);
  approx(optimistic.maxDrawdownPct, result.maxDrawdownPctPercentiles.p5);

  approx(conservative.capitalPercentile, 5);
  approx(conservative.drawdownPercentile, 95);
  approx(optimistic.capitalPercentile, 95);
  approx(optimistic.drawdownPercentile, 5);
});

/* -------------------------------------------------------------------------- */
/*  Parámetros manuales (Bernoulli)                                           */
/* -------------------------------------------------------------------------- */

test("Monte Carlo manual: 100 % de acierto con interés compuesto alcanza la meta", () => {
  const result = runMonteCarlo(
    baseInput({
      mode: "manual",
      manual: { winRatePct: 100, payoff: 1 },
      trades: [],
      horizon: 10,
      targetReturnPct: 8,
      portfolio: portfolio({ interes_compuesto: true }),
    }),
  );
  assert.ok(result);

  const expectedEquity = 1000 * 1.01 ** 10;
  approx(result.finalEquityPercentiles.p50, expectedEquity, 1e-6);
  approx(result.fan[10].p95, expectedEquity, 1e-6);
  approx(result.fan[10].p5, expectedEquity, 1e-6);
  assert.equal(result.probabilityTargetPct, 100);
  assert.equal(result.probabilityRuinPct, 0);
  assert.equal(result.probabilityUnresolvedPct, 0);
  assert.equal(result.maxDrawdownPctPercentiles.p50, 0);
  assert.equal(result.scenarios.median.maxDrawdownPct, 0);
  assert.equal(result.tradesUsed, 0);
  assert.equal(result.winRatePct, 100);
  assert.equal(result.payoff, 1);
  approx(result.expectancyR, 1);
  assert.equal(result.hasDrawdownLimit, false);
});

test("Monte Carlo manual: sin interés compuesto el riesgo es fijo sobre capital_base", () => {
  const result = runMonteCarlo(
    baseInput({
      mode: "manual",
      manual: { winRatePct: 100, payoff: 1 },
      trades: [],
      horizon: 10,
      targetReturnPct: 8,
      portfolio: portfolio({ interes_compuesto: false }),
    }),
  );
  assert.ok(result);
  approx(result.finalEquityPercentiles.p50, 1100);
  approx(result.fan[10].p50, 1100);
  assert.equal(result.probabilityTargetPct, 100);
});

test("Monte Carlo manual: 0 % de acierto viola el drawdown estático del 10 %", () => {
  const result = runMonteCarlo(
    baseInput({
      mode: "manual",
      manual: { winRatePct: 0, payoff: 2 },
      trades: [],
      horizon: 50,
      targetReturnPct: 20,
      portfolio: portfolio({
        max_total_dd_pct: 10,
        tipo_dd_total: "estatico",
        interes_compuesto: true,
      }),
    }),
  );
  assert.ok(result);

  assert.equal(result.probabilityTargetPct, 0);
  assert.equal(result.probabilityRuinPct, 100);
  assert.equal(result.probabilityUnresolvedPct, 0);
  assert.equal(result.hasDrawdownLimit, true);
  assert.equal(result.drawdownLimitPct, 10);

  const expectedEquity = 1000 * 0.99 ** 50;
  approx(result.finalEquityPercentiles.p50, expectedEquity, 1e-6);
  approx(result.maxDrawdownPctPercentiles.p50, (1 - 0.99 ** 50) * 100, 1e-6);
  approx(result.scenarios.conservative.maxDrawdownPct, (1 - 0.99 ** 50) * 100, 1e-6);
  approx(result.expectancyR, -1);

  // La línea de límite estático es capital_base × (1 − 10 %).
  for (const point of result.fan) approx(point.drawdownLimit, 900, 1e-9);
  assert.ok(result.fan[1].p50 > 900, "con 1 % de riesgo, la primera pérdida aún no rompe el límite");
});

test("Monte Carlo manual: la meta se comprueba operación a operación", () => {
  // +0.5R × 20 operaciones = +10R = +10 % con riesgo fijo del 1 %.
  const twenty = runMonteCarlo(
    baseInput({
      mode: "manual",
      manual: { winRatePct: 100, payoff: 0.5 },
      trades: [],
      horizon: 20,
      targetReturnPct: 10,
    }),
  );
  const nineteen = runMonteCarlo(
    baseInput({
      mode: "manual",
      manual: { winRatePct: 100, payoff: 0.5 },
      trades: [],
      horizon: 19,
      targetReturnPct: 10,
    }),
  );
  assert.ok(twenty && nineteen);
  assert.equal(twenty.probabilityTargetPct, 100);
  assert.equal(twenty.probabilityRuinPct, 0);
  approx(twenty.finalEquityPercentiles.p50, 1100);
  assert.equal(nineteen.probabilityTargetPct, 0);
  assert.equal(nineteen.probabilityUnresolvedPct, 100);
  approx(nineteen.finalEquityPercentiles.p50, 1095);
});

test("Monte Carlo manual: parámetros inválidos no producen una simulación", () => {
  const invalid = [
    { winRatePct: -1, payoff: 1 },
    { winRatePct: 101, payoff: 1 },
    { winRatePct: 50, payoff: 0 },
    { winRatePct: 50, payoff: -2 },
    { winRatePct: Number.NaN, payoff: 1 },
    { winRatePct: 50, payoff: Number.POSITIVE_INFINITY },
  ];

  for (const manual of invalid) {
    assert.equal(
      runMonteCarlo(baseInput({ mode: "manual", manual, trades: [] })),
      null,
      `manual inválido: ${JSON.stringify(manual)}`,
    );
  }

  assert.equal(runMonteCarlo(baseInput({ mode: "manual", manual: null, trades: [] })), null);

  const noCapital = runMonteCarlo(baseInput({ portfolio: portfolio({ capital_base: 0 }) }));
  assert.equal(noCapital, null);
});

/* -------------------------------------------------------------------------- */
/*  Reglas de la cuenta                                                       */
/* -------------------------------------------------------------------------- */

test("Monte Carlo: trailing protege el máximo y arriesga más que el estático", () => {
  const common = {
    horizon: 100,
    targetReturnPct: 40,
    simulations: 3000,
    seed: 424242,
    mode: "manual",
    manual: { winRatePct: 55, payoff: 1.5 },
    trades: [],
    portfolio: portfolio({
      riesgo_por_operacion: 0.05,
      max_total_dd_pct: 15,
      interes_compuesto: true,
    }),
  };
  const estatico = runMonteCarlo(baseInput({ ...common, portfolio: { ...common.portfolio, tipo_dd_total: "estatico" } }));
  const trailing = runMonteCarlo(baseInput({ ...common, portfolio: { ...common.portfolio, tipo_dd_total: "trailing" } }));
  assert.ok(estatico && trailing);

  // Todo lo que perfora el estático también perfora el trailing: el umbral
  // trailing sube con cada máximo y nunca queda por debajo del capital base.
  assert.ok(trailing.probabilityRuinPct >= estatico.probabilityRuinPct);
  assert.ok(trailing.probabilityTargetPct <= estatico.probabilityTargetPct);
  assert.ok(trailing.probabilityRuinPct > estatico.probabilityRuinPct);

  // El umbral trailing es una línea no decreciente que arranca en capital × (1 − límite).
  const limits = trailing.fan.map((point) => point.drawdownLimit);
  approx(limits[0], 850, 1e-9);
  for (let index = 1; index < limits.length; index += 1) {
    assert.ok(limits[index] >= limits[index - 1] - 1e-9, `umbral trailing no decrece en el paso ${index}`);
  }
  assert.ok(limits[limits.length - 1] > limits[0]);

  // El estático es una línea horizontal.
  for (const point of estatico.fan) approx(point.drawdownLimit, 850, 1e-9);

  // El drawdown reportado de cada escenario usa la definición de su cuenta.
  assert.ok(trailing.maxDrawdownPctPercentiles.p50 >= estatico.maxDrawdownPctPercentiles.p50 - 1e-9);
});

test("Monte Carlo: sin límite total, la ruina es quedarse sin equity", () => {
  const result = runMonteCarlo(
    baseInput({
      mode: "manual",
      manual: { winRatePct: 0, payoff: 1 },
      trades: [],
      horizon: 5,
      targetReturnPct: 10,
      portfolio: portfolio({ riesgo_por_operacion: 1, max_total_dd_pct: null }),
    }),
  );
  assert.ok(result);
  assert.equal(result.hasDrawdownLimit, false);
  assert.equal(result.probabilityRuinPct, 100);
  assert.equal(result.probabilityTargetPct, 0);
  approx(result.finalEquityPercentiles.p50, 0);
  approx(result.maxDrawdownPctPercentiles.p50, 100);
});

test("Monte Carlo: bootstrap usa solo operaciones de pares activos y fechas válidas", () => {
  const trades = [
    trade(2, { fecha_operativa: "2026-12-01" }),
    trade(1, { fecha_operativa: "2026-12-02" }),
    trade(-1, { fecha_operativa: "2026-12-03" }),
    trade(-1, { fecha_operativa: "2026-12-04" }),
    // Fuera de la simulación: activo inactivo, resultado enorme.
    trade(100, { asset_id: 999, system_id: "sys-inactivo", fecha_operativa: "2026-12-05" }),
    // Fecha inválida: también se descarta.
    trade(50, { fecha_operativa: "no-es-fecha" }),
    // Mismo activo pero otro sistema que no está en los pares activos.
    trade(50, { system_id: "sys-otro", fecha_operativa: "2026-12-06" }),
  ];
  const result = runMonteCarlo(baseInput({ trades, horizon: 60, simulations: 1200 }));
  assert.ok(result);

  assert.equal(result.tradesUsed, 4);
  approx(result.winRatePct, 50);
  approx(result.payoff, 1.5);
  approx(result.expectancyR, 0.25);
  // Ninguna trayectoria puede crecer como si existiera un +100R: con riesgo fijo
  // del 1 % y 60 operaciones, el máximo posible usando la muestra real es +2R por op.
  assert.ok(result.finalEquityPercentiles.p95 <= 1000 + 60 * 2 * 10 + 1e-9);
});

test("Monte Carlo: sin muestra histórica no inventa una proyección", () => {
  assert.equal(runMonteCarlo(baseInput({ trades: [] })), null);
  assert.equal(
    runMonteCarlo(
      baseInput({
        trades: [trade(1, { asset_id: 999, system_id: "sys-inactivo" })],
      }),
    ),
    null,
  );
  // Un activo pausado en la simulación no alimenta el bootstrap.
  assert.equal(
    runMonteCarlo(
      baseInput({
        assets: [{ ...XAUUSD, activo_en_simulacion: false }, { ...UK100, activo_en_simulacion: false }],
      }),
    ),
    null,
  );
});

test("Monte Carlo: el interés compuesto escala el resultado con el equity", () => {
  const base = baseInput({
    mode: "manual",
    manual: { winRatePct: 60, payoff: 2 },
    trades: [],
    horizon: 200,
    targetReturnPct: 50,
    simulations: 2500,
    seed: 777,
    portfolio: portfolio({ riesgo_por_operacion: 0.02 }),
  });
  const fijo = runMonteCarlo(base);
  const compuesto = runMonteCarlo({
    ...base,
    portfolio: { ...base.portfolio, interes_compuesto: true },
  });
  assert.ok(fijo && compuesto);

  assert.ok(compuesto.finalEquityPercentiles.p50 > fijo.finalEquityPercentiles.p50);
  assert.ok(compuesto.probabilityTargetPct >= fijo.probabilityTargetPct);
});
