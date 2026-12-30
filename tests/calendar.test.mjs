import test from "node:test";
import assert from "node:assert/strict";
import {
  buildMonthCells,
  buildOperationalMonthWeeks,
  calculateCalendarReturnPct,
  chunkIntoWeeks,
  dailyCalendarReturnPct,
  isMonthKey,
  isWeekdayIsoDate,
  monthLabelEs,
  shiftMonthKey,
  shortMonthLabelEs,
  signOfDay,
  summarizeCalendarMonth,
  summarizeCalendarWeek,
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

test("Calendario: cuadrícula operativa de lunes a viernes, sin sábado ni domingo", () => {
  const december = buildOperationalMonthWeeks("2026-12");
  assert.equal(december.length, 5);
  assert.ok(december.every((week) => week.length === 5));
  assert.deepEqual(december[0], [
    null,
    { date: "2026-12-01", day: 1 },
    { date: "2026-12-02", day: 2 },
    { date: "2026-12-03", day: 3 },
    { date: "2026-12-04", day: 4 },
  ]);
  assert.deepEqual(december[4], [
    { date: "2026-12-28", day: 28 },
    { date: "2026-12-29", day: 29 },
    { date: "2026-12-30", day: 30 },
    { date: "2026-12-31", day: 31 },
    null,
  ]);
  const dates = december.flat().filter(Boolean).map((cell) => cell.date);
  assert.equal(dates.length, 23);
  assert.equal(new Set(dates).size, dates.length);
  assert.ok(dates.every((date) => isWeekdayIsoDate(date)));
  assert.ok(
    dates.every((date) => {
      const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
      return weekday >= 1 && weekday <= 5;
    }),
  );

  // Noviembre 2026 empieza en domingo: la primera fila arranca el lunes 2,
  // sin una fila vacía que solo contendría sábado y domingo.
  const november = buildOperationalMonthWeeks("2026-11");
  assert.equal(november.length, 5);
  assert.deepEqual(november[0][0], { date: "2026-11-02", day: 2 });
  assert.deepEqual(november[4], [
    { date: "2026-11-30", day: 30 },
    null,
    null,
    null,
    null,
  ]);

  // Agosto 2026 empieza en sábado: se omite la fila del fin de semana y la
  // primera fila operativa es lunes 3 a viernes 7.
  const august = buildOperationalMonthWeeks("2026-08");
  assert.equal(august.length, 5);
  assert.deepEqual(august[0], [
    { date: "2026-08-03", day: 3 },
    { date: "2026-08-04", day: 4 },
    { date: "2026-08-05", day: 5 },
    { date: "2026-08-06", day: 6 },
    { date: "2026-08-07", day: 7 },
  ]);
  assert.ok(august.every((week) => week.length === 5 && week.some(Boolean)));

  // Febrero 2027: 4 filas exactas de lunes a viernes, 20 días hábiles.
  const february = buildOperationalMonthWeeks("2027-02");
  assert.equal(february.length, 4);
  assert.ok(february.every((week) => week.every(Boolean)));
  assert.equal(february.flat().filter(Boolean).length, 20);

  assert.equal(isWeekdayIsoDate("2026-12-04"), true); // viernes
  assert.equal(isWeekdayIsoDate("2026-12-05"), false); // sábado
  assert.equal(isWeekdayIsoDate("2026-12-06"), false); // domingo
  assert.equal(isWeekdayIsoDate("2026-02-30"), false); // fecha inexistente
  assert.equal(isWeekdayIsoDate("no-es-fecha"), false);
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

test("Calendario: rendimiento porcentual diario sobre capital de referencia y fallback por R", () => {
  // Capital de 1000 con riesgo de 1 %: +1,50R = +1,50 % y −0,75R = −0,75 %.
  approx(
    calculateCalendarReturnPct({
      totalR: 1.5,
      totalUsd: 15,
      referenceCapital: 1000,
      riskPerOperation: 0.01,
    }),
    1.5,
  );
  approx(
    calculateCalendarReturnPct({
      totalR: -0.75,
      totalUsd: -7.5,
      referenceCapital: 1000,
      riskPerOperation: 0.01,
    }),
    -0.75,
  );
  // Sin capital en dinero (capital 0): resultadoR × riesgoPorOperación%.
  approx(
    calculateCalendarReturnPct({
      totalR: 1.5,
      totalUsd: 0,
      referenceCapital: 0,
      riskPerOperation: 0.01,
    }),
    1.5,
  );
  approx(
    calculateCalendarReturnPct({
      totalR: -0.75,
      totalUsd: 0,
      referenceCapital: 0,
      riskPerOperation: 0.01,
    }),
    -0.75,
  );

  const simple = analyticsFor([trade("2026-12-01", 1.5), trade("2026-12-02", -0.75)]);
  const simpleContext = {
    referenceCapital: 1000,
    riskPerOperation: 0.01,
    compounding: false,
  };
  approx(dailyCalendarReturnPct(simple.daily.series[0], simpleContext), 1.5);
  approx(dailyCalendarReturnPct(simple.daily.series[1], simpleContext), -0.75);

  // Con interés compuesto la referencia diaria es el equity al iniciar el día.
  const compound = analyticsFor(
    [trade("2026-12-01", 1), trade("2026-12-02", 1)],
    { interes_compuesto: true },
  );
  const compoundContext = {
    referenceCapital: 1000,
    riskPerOperation: 0.01,
    compounding: true,
  };
  approx(dailyCalendarReturnPct(compound.daily.series[0], compoundContext), 1);
  approx(dailyCalendarReturnPct(compound.daily.series[1], compoundContext), 1);

  // Dos +1R en el mismo día: el segundo arriesga sobre 1010 USD → 20,10 $ = 2,01 %.
  const intraday = analyticsFor(
    [trade("2026-12-01", 1), trade("2026-12-01", 1)],
    { interes_compuesto: true },
  );
  approx(intraday.daily.series[0].startEquityUsd, 1000);
  approx(intraday.daily.series[0].dailyPnlUsd, 20.1);
  approx(dailyCalendarReturnPct(intraday.daily.series[0], compoundContext), 2.01);
});

test("Calendario: consolidado semanal suma solo días hábiles del mes y conserva el fin de semana en el total mensual", () => {
  const trades = [
    trade("2026-12-01", 0.5),
    trade("2026-12-02", -0.25),
    trade("2026-12-04", 0.75),
    trade("2026-12-05", 5), // sábado (registro histórico aislado)
    trade("2026-12-06", -2), // domingo
    trade("2026-12-07", 1),
    trade("2026-12-08", -1),
  ];
  const analytics = analyticsFor(trades);
  const series = analytics.daily.series;
  const context = {
    referenceCapital: 1000,
    riskPerOperation: 0.01,
    compounding: false,
  };
  const weeks = buildOperationalMonthWeeks("2026-12");
  const summaries = weeks.map((week) => summarizeCalendarWeek(week, series, context));
  assert.equal(summaries.length, weeks.length);

  const first = summaries[0]; // 1–4 dic; excluye sábado 5 y domingo 6
  assert.equal(first.businessDays, 4);
  assert.equal(first.tradingDays, 3);
  assert.equal(first.trades, 3);
  approx(first.totalR, 1);
  approx(first.totalUsd, 10);
  approx(first.returnPct, 1);
  assert.equal(first.sign, "positive");

  const second = summaries[1]; // 7–11 dic: +1R −1R = 0R con 2 operaciones
  assert.equal(second.trades, 2);
  approx(second.totalR, 0);
  approx(second.totalUsd, 0);
  approx(second.returnPct, 0);
  assert.equal(second.sign, "flat");

  const emptyWeek = summaries[2];
  assert.equal(emptyWeek.trades, 0);
  assert.equal(emptyWeek.totalR, 0);
  assert.equal(emptyWeek.returnPct, 0);
  assert.equal(emptyWeek.sign, "flat");

  // Aunque se pase una fila de 7 días, el consolidado ignora sábado y domingo.
  const fullWeek = chunkIntoWeeks(buildMonthCells("2026-12"))[0];
  const robust = summarizeCalendarWeek(fullWeek, series, context);
  approx(robust.totalR, 1);
  assert.equal(robust.trades, 3);

  // El encabezado mensual sí conserva los registros de fin de semana.
  const december = summarizeCalendarMonth(series, "2026-12");
  assert.equal(december.weekendTradingDays, 2);
  assert.equal(december.weekendTrades, 2);
  approx(december.weekendTotalR, 3);
  approx(december.weekendTotalUsd, 30);
  assert.equal(december.trades, 7);
  approx(december.totalR, 4);
  const weeklyTotalR = summaries.reduce((sum, week) => sum + week.totalR, 0);
  approx(weeklyTotalR, 1);
  approx(december.totalR - december.weekendTotalR, weeklyTotalR);
});

test("Calendario: rendimiento semanal con interés compuesto usa el equity de inicio de semana", () => {
  const analytics = analyticsFor(
    [trade("2026-12-01", 1), trade("2026-12-02", 1)],
    { interes_compuesto: true },
  );
  const context = {
    referenceCapital: 1000,
    riskPerOperation: 0.01,
    compounding: true,
  };
  const weeks = buildOperationalMonthWeeks("2026-12");
  const first = summarizeCalendarWeek(weeks[0], analytics.daily.series, context);

  // 1000 → 1010 → 1020,10: la semana rinde 20,10 / 1000 = 2,01 %.
  approx(first.totalR, 2);
  approx(first.totalUsd, 20.1);
  approx(first.returnPct, 2.01);
  assert.equal(first.sign, "positive");
});

/* -------------------------------------------------------------------------- */
/*  Cuentas demo                                                              */
/* -------------------------------------------------------------------------- */

test("Demo: se reconoce la cuenta por bandera o por nombre histórico", () => {
  assert.equal(isDemoPortfolio({ es_demo: true, nombre: "Cualquier nombre" }), true);
  assert.equal(isDemoPortfolio({ es_demo: false, nombre: "Demo Algorítmica (Prueba)" }), true);
  assert.equal(isDemoPortfolio({ es_demo: false, nombre: "Cuenta Principal" }), false);
});
