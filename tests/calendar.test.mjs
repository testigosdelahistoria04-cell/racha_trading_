import test from "node:test";
import assert from "node:assert/strict";
import {
  buildMonthCells,
  chunkIntoWeeks,
  isMonthKey,
  monthLabelEs,
  shiftMonthKey,
  shortMonthLabelEs,
  signOfDay,
  summarizeCalendarMonth,
} from "../src/lib/calendar.ts";
import { isDemoPortfolio } from "../src/lib/demo/demoPortfolio.ts";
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
    interes_compuesto: false,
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

function analyticsFor(trades, overrides = {}) {
  return calculateTradingAnalytics({
    trades,
    portfolio: portfolio(overrides),
    assets: [XAUUSD],
    now: "2026-12-24T15:00:00.000Z",
  });
}

function approx(actual, expected, epsilon = 1e-9, message = "") {
  assert.equal(typeof actual, "number", `Se esperaba un número. ${message}`);
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `${message ? message + ": " : ""}${actual} no es ≈ ${expected}`,
  );
}

/* -------------------------------------------------------------------------- */
/*  Cuadrícula mensual                                                        */
/* -------------------------------------------------------------------------- */

test("Calendario: cuadrícula tradicional de lunes a domingo", () => {
  // Diciembre 2026 empieza en martes: un hueco de lunes y 35 celdas (5 filas).
  const december = buildMonthCells("2026-12");
  assert.equal(december.length, 35);
  assert.equal(december[0], null);
  assert.deepEqual(december[1], { date: "2026-12-01", day: 1 });
  assert.equal(december[31].date, "2026-12-31");
  assert.deepEqual(december.slice(32), [null, null, null]);

  // Febrero 2027 empieza en lunes y tiene 28 días: 4 filas exactas sin huecos.
  const february = buildMonthCells("2027-02");
  assert.equal(february.length, 28);
  assert.ok(february.every(Boolean));
  assert.equal(february[0].date, "2027-02-01");
  assert.equal(february[27].date, "2027-02-28");

  // Noviembre 2026 empieza en domingo: 6 huecos iniciales y 42 celdas (6 filas).
  const november = buildMonthCells("2026-11");
  assert.equal(november.length, 42);
  assert.ok(november.slice(0, 6).every((cell) => cell === null));
  assert.deepEqual(november[6], { date: "2026-11-01", day: 1 });
  assert.equal(november[35].date, "2026-11-30");
  assert.ok(november.slice(36).every((cell) => cell === null));

  // Año bisiesto: febrero 2028 llega al día 29.
  const leapFebruary = buildMonthCells("2028-02");
  assert.equal(leapFebruary.filter(Boolean).length, 29);
  assert.equal(leapFebruary.find((cell) => cell?.day === 29)?.date, "2028-02-29");
});

test("Calendario: semanas completas de 7 sin fechas duplicadas", () => {
  for (const monthKey of [
    "2025-12",
    "2026-01",
    "2026-02",
    "2026-11",
    "2026-12",
    "2027-02",
    "2028-02",
    "2028-12",
  ]) {
    const cells = buildMonthCells(monthKey);
    assert.equal(cells.length % 7, 0);
    const weeks = chunkIntoWeeks(cells);
    assert.ok(weeks.every((week) => week.length === 7));

    const dates = cells.filter(Boolean).map((cell) => cell.date);
    assert.equal(new Set(dates).size, dates.length);
    assert.ok(dates.every((date) => date.startsWith(`${monthKey}-`)));
  }
});

test("Calendario: navegación entre meses, años y etiquetas", () => {
  assert.equal(shiftMonthKey("2026-12", 1), "2027-01");
  assert.equal(shiftMonthKey("2026-01", -1), "2025-12");
  assert.equal(shiftMonthKey("2026-12", 12), "2027-12");
  assert.equal(shiftMonthKey("2026-01", -13), "2024-12");
  assert.equal(shiftMonthKey("2026-03", 0), "2026-03");

  assert.equal(monthLabelEs("2026-12"), "Diciembre 2026");
  assert.equal(monthLabelEs("2027-01"), "Enero 2027");
  assert.equal(shortMonthLabelEs("2026-12"), "dic 26");
  assert.equal(shortMonthLabelEs("2027-01"), "ene 27");

  assert.equal(isMonthKey("2026-12"), true);
  assert.equal(isMonthKey("2026-13"), false);
  assert.equal(isMonthKey("2026-1"), false);
  assert.deepEqual(buildMonthCells("2026-13"), []);
});

/* -------------------------------------------------------------------------- */
/*  Resumen mensual                                                           */
/* -------------------------------------------------------------------------- */

function decemberFixture() {
  return [
    trade("2026-11-30", 1),
    trade("2026-12-01", 0.5),
    trade("2026-12-01", -0.25),
    trade("2026-12-02", -1),
    trade("2026-12-03", 0),
    trade("2026-12-04", 2),
    trade("2027-01-05", 1),
  ];
}

test("Calendario: resumen del mes con R, $, días verdes/rojos/planos y % ganador", () => {
  const analytics = analyticsFor(decemberFixture());
  const december = summarizeCalendarMonth(analytics.daily.series, "2026-12");

  assert.equal(december.label, "Diciembre 2026");
  assert.equal(december.tradingDays, 4);
  assert.equal(december.trades, 5);
  approx(december.totalR, 1.25);
  approx(december.totalUsd, 12.5);
  assert.equal(december.positiveDays, 2);
  assert.equal(december.negativeDays, 1);
  assert.equal(december.flatDays, 1);
  approx(december.winningDayPct, 50);

  const november = summarizeCalendarMonth(analytics.daily.series, "2026-11");
  assert.equal(november.tradingDays, 1);
  approx(november.totalR, 1);
  approx(november.totalUsd, 10);
  assert.equal(november.positiveDays, 1);
  assert.equal(november.negativeDays, 0);
  approx(november.winningDayPct, 100);

  const october = summarizeCalendarMonth(analytics.daily.series, "2026-10");
  assert.equal(october.label, "Octubre 2026");
  assert.equal(october.tradingDays, 0);
  assert.equal(october.trades, 0);
  assert.equal(october.totalR, 0);
  assert.equal(october.totalUsd, 0);
  assert.equal(october.positiveDays, 0);
  assert.equal(october.negativeDays, 0);
  assert.equal(october.flatDays, 0);
  assert.equal(october.winningDayPct, null);

  // El resumen del calendario reconcilia con el desglose mensual de /analitica.
  const bucket = analytics.breakdowns.byMonth.find((item) => item.key === "2026-12");
  assert.ok(bucket);
  approx(bucket.totalR, december.totalR);
  approx(bucket.totalUsd, december.totalUsd);
  assert.equal(bucket.trades, december.trades);
  assert.equal(bucket.days, december.tradingDays);
  assert.equal(bucket.positiveDays, december.positiveDays);
  assert.equal(bucket.negativeDays, december.negativeDays);
  assert.equal(bucket.flatDays, december.flatDays);
});

test("Calendario: el $ de cada día y del mes respeta el interés compuesto", () => {
  const analytics = analyticsFor(
    [trade("2026-12-01", 1), trade("2026-12-02", 1)],
    { interes_compuesto: true },
  );
  const [firstDay, secondDay] = analytics.daily.series;

  // 1R = 1 % del equity: 10 $ el primer día; 1 % de 1010 $ = 10,10 $ el segundo.
  approx(firstDay.dailyPnlUsd, 10);
  approx(secondDay.dailyPnlUsd, 10.1);

  const december = summarizeCalendarMonth(analytics.daily.series, "2026-12");
  approx(december.totalR, 2);
  approx(december.totalUsd, 20.1);
  approx(december.totalUsd, analytics.daily.netProfitUsd);
});

test("Calendario: signo del día — 0R (o casi) es plano", () => {
  assert.equal(signOfDay(0), "flat");
  assert.equal(signOfDay(1e-12), "flat");
  assert.equal(signOfDay(-1e-12), "flat");
  assert.equal(signOfDay(0.01), "positive");
  assert.equal(signOfDay(-0.01), "negative");
});

/* -------------------------------------------------------------------------- */
/*  Cuentas demo                                                              */
/* -------------------------------------------------------------------------- */

test("Demo: se reconoce la cuenta por bandera o por nombre histórico", () => {
  assert.equal(isDemoPortfolio({ es_demo: true, nombre: "Cualquier nombre" }), true);
  assert.equal(isDemoPortfolio({ es_demo: false, nombre: "Demo Algorítmica (Prueba)" }), true);
  assert.equal(isDemoPortfolio({ es_demo: false, nombre: "Cuenta Principal" }), false);
});
