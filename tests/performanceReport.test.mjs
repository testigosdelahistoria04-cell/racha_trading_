import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPerformanceReport,
  buildPerformanceReportFilename,
  calculateReportReturnPct,
  formatReportMoney,
  formatReportPercent,
  formatReportR,
  formatReportRWithReturnPct,
  formatReportRatio,
  formatReportSignedPercent,
  hasTradesInReportPeriod,
  isReportWeekend,
  latestReportAnchor,
  normalizeReportAnchor,
  reportPeriodLabel,
  reportPeriodRange,
  resolveCurrentOrLatestReportAnchor,
  shiftReportAnchor,
  snapDailyReportAnchor,
} from "../src/lib/performanceReport.ts";
import {
  chooseReportExportPixelRatio,
  computeReportInfographicLayout,
  formatCompactReportAssetLabel,
  formatCompactReportSession,
  REPORT_INFOGRAPHIC_MONTHLY_HEIGHT,
  REPORT_INFOGRAPHIC_MONTHLY_WIDTH,
  REPORT_INFOGRAPHIC_MIN_HEIGHT,
  REPORT_INFOGRAPHIC_WIDTH,
} from "../src/lib/reportInfographicCanvas.ts";

/* -------------------------------------------------------------------------- */
/*  Fixtures                                                                  */
/* -------------------------------------------------------------------------- */

const NOW = "2026-12-25T15:00:00.000Z"; // 25 dic 2026, 10:00 en Bogotá

const portfolio = {
  nombre: "Cuenta Principal",
  capital_base: 1000,
  riesgo_por_operacion: 0.01,
  interes_compuesto: false,
  moneda: "USD",
};

let sequence = 0;
function trade(
  date,
  resultR,
  {
    symbol = "XAUUSD",
    session = "Noche",
    order = 1,
    systemAssetId = order,
    createdAt,
  } = {},
) {
  sequence += 1;
  return {
    id: `report-trade-${String(sequence).padStart(4, "0")}`,
    system_asset_id: systemAssetId,
    fecha_operativa: date,
    resultado_r: resultR,
    created_at: createdAt ?? `${date}T12:00:${String(sequence % 60).padStart(2, "0")}.000Z`,
    sesion: session,
    asset: { simbolo: symbol, orden_intradia: order },
  };
}

function build(trades, { period = "daily", anchorDate = "2026-12-23", now = NOW, overrides = {} } = {}) {
  return buildPerformanceReport({
    trades,
    portfolio: { ...portfolio, ...overrides },
    period,
    anchorDate,
    now,
  });
}

function approx(actual, expected, epsilon = 1e-9, message = "") {
  assert.equal(typeof actual, "number");
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `${message ? `${message}: ` : ""}${actual} no es ≈ ${expected}`,
  );
}

/* -------------------------------------------------------------------------- */
/*  Calendario y navegación                                                   */
/* -------------------------------------------------------------------------- */

test("rangos exactos: diario, semanal de lunes a domingo y mensual", () => {
  assert.deepEqual(reportPeriodRange("daily", "2026-12-23"), {
    period: "daily",
    anchorDate: "2026-12-23",
    startDate: "2026-12-23",
    endDate: "2026-12-23",
  });

  // El viernes 25 pertenece a la semana del lunes 21 al domingo 27.
  assert.deepEqual(reportPeriodRange("weekly", "2026-12-25"), {
    period: "weekly",
    anchorDate: "2026-12-21",
    startDate: "2026-12-21",
    endDate: "2026-12-27",
  });

  const domingo = reportPeriodRange("weekly", "2026-12-27");
  assert.equal(domingo.startDate, "2026-12-21");
  assert.equal(domingo.endDate, "2026-12-27");

  const cruzaAnio = reportPeriodRange("weekly", "2026-12-30");
  assert.equal(cruzaAnio.startDate, "2026-12-28");
  assert.equal(cruzaAnio.endDate, "2027-01-03");

  assert.deepEqual(reportPeriodRange("monthly", "2026-02-15"), {
    period: "monthly",
    anchorDate: "2026-02-01",
    startDate: "2026-02-01",
    endDate: "2026-02-28",
  });

  assert.equal(reportPeriodRange("monthly", "2028-02-10").endDate, "2028-02-29");
  assert.equal(normalizeReportAnchor("weekly", "2026-12-27"), "2026-12-21");
  assert.equal(normalizeReportAnchor("monthly", "2026-12-30"), "2026-12-01");
});

test("etiquetas de fecha en español con la redacción exacta del informe", () => {
  assert.equal(reportPeriodLabel("daily", "2026-12-23"), "Miércoles, 23 de diciembre de 2026");
  assert.equal(reportPeriodLabel("weekly", "2026-12-25"), "21–27 de diciembre de 2026");
  assert.equal(
    reportPeriodLabel("weekly", "2026-12-01"),
    "30 de noviembre – 6 de diciembre de 2026",
  );
  assert.equal(
    reportPeriodLabel("weekly", "2026-12-30"),
    "28 de diciembre de 2026 – 3 de enero de 2027",
  );
  assert.equal(reportPeriodLabel("monthly", "2026-12-23"), "Diciembre de 2026");
});

test("navegación anterior/siguiente cruza meses y años sin depender de la zona local", () => {
  assert.equal(shiftReportAnchor("daily", "2026-12-31", 1), "2027-01-01");
  assert.equal(shiftReportAnchor("daily", "2027-01-01", -1), "2026-12-31");
  assert.equal(shiftReportAnchor("weekly", "2026-12-25", 1), "2026-12-28");
  assert.equal(shiftReportAnchor("weekly", "2026-12-25", -1), "2026-12-14");
  assert.equal(shiftReportAnchor("monthly", "2026-01-15", -1), "2025-12-01");
  assert.equal(shiftReportAnchor("monthly", "2026-01-15", 1), "2026-02-01");
  assert.equal(shiftReportAnchor("monthly", "2026-12-31", 1), "2027-01-01");
});

test("diario omite sábados y domingos: viernes ↔ lunes y ajuste al viernes anterior", () => {
  // 8 ene 2027 es viernes; 11 ene es lunes.
  assert.equal(shiftReportAnchor("daily", "2027-01-08", 1), "2027-01-11");
  assert.equal(shiftReportAnchor("daily", "2027-01-11", -1), "2027-01-08");
  assert.equal(shiftReportAnchor("daily", "2027-01-08", 2), "2027-01-12");
  assert.equal(shiftReportAnchor("daily", "2027-01-12", -2), "2027-01-08");
  // Si el ancla entra en fin de semana, primero se normaliza al viernes.
  assert.equal(shiftReportAnchor("daily", "2027-01-09", 1), "2027-01-11");
  assert.equal(shiftReportAnchor("daily", "2027-01-10", -1), "2027-01-07");

  assert.equal(isReportWeekend("2027-01-08"), false);
  assert.equal(isReportWeekend("2027-01-09"), true);
  assert.equal(isReportWeekend("2027-01-10"), true);
  assert.equal(isReportWeekend("2027-01-11"), false);

  assert.equal(snapDailyReportAnchor("2027-01-09"), "2027-01-08");
  assert.equal(snapDailyReportAnchor("2027-01-10"), "2027-01-08");
  assert.equal(snapDailyReportAnchor("2027-01-08"), "2027-01-08");
  assert.equal(normalizeReportAnchor("daily", "2027-01-10"), "2027-01-08");
  assert.equal(reportPeriodLabel("daily", "2027-01-10"), "Viernes, 8 de enero de 2027");

  // Un informe diario pedido con sábado o domingo se construye para el viernes.
  const weekend = build([], { anchorDate: "2026-12-26", now: NOW });
  assert.equal(weekend.anchorDate, "2026-12-25");
  assert.equal(weekend.startDate, "2026-12-25");
  assert.equal(weekend.periodLabel, "Viernes, 25 de diciembre de 2026");
  assert.equal(weekend.status, "current");

  // Semanal y mensual conservan su normalización de siempre.
  assert.equal(normalizeReportAnchor("weekly", "2027-01-10"), "2027-01-04");
  assert.equal(normalizeReportAnchor("monthly", "2027-01-10"), "2027-01-01");
});

test("«Último con datos» y el ancla actual nunca caen en fin de semana", () => {
  const fridayAndSaturday = [trade("2026-12-25", 1), trade("2026-12-26", -0.5)];
  assert.equal(latestReportAnchor(fridayAndSaturday, "daily"), "2026-12-25");
  assert.equal(isReportWeekend(latestReportAnchor(fridayAndSaturday, "daily")), false);

  // Solo actividad en sábado: se usa el viernes anterior como ancla válida.
  const onlySaturday = [trade("2026-12-26", 1)];
  assert.equal(latestReportAnchor(onlySaturday, "daily"), "2026-12-25");

  // Sábado 26: el período actual es el viernes 25. Sin datos ese viernes, el
  // botón central debe ir al último día hábil con actividad (jueves 24).
  const history = [trade("2026-12-24", 1)];
  const currentOrLatest = resolveCurrentOrLatestReportAnchor(
    "daily",
    history,
    "2026-12-26T15:00:00.000Z",
  );
  assert.equal(currentOrLatest, "2026-12-24");
  assert.equal(isReportWeekend(currentOrLatest), false);
  assert.equal(
    resolveCurrentOrLatestReportAnchor("daily", [trade("2026-12-25", 1)], "2026-12-26T15:00:00.000Z"),
    "2026-12-25",
  );
});

test("fechas o períodos inválidos fallan de forma explícita", () => {
  assert.throws(() => reportPeriodRange("weekly", "2026-02-30"), RangeError);
  assert.throws(() => reportPeriodRange("monthly", "23-12-2026"), RangeError);
  assert.throws(() => reportPeriodRange("quarterly", "2026-12-23"), RangeError);
});

test("actual / último con datos elige el período con actividad", () => {
  const history = [
    trade("2026-12-15", 1),
    trade("2026-12-23", -0.5),
  ];

  assert.equal(hasTradesInReportPeriod(history, "daily", "2026-12-25"), false);
  assert.equal(hasTradesInReportPeriod(history, "daily", "2026-12-23"), true);
  assert.equal(hasTradesInReportPeriod(history, "weekly", "2026-12-25"), true);

  assert.equal(latestReportAnchor(history, "daily"), "2026-12-23");
  assert.equal(latestReportAnchor(history, "weekly"), "2026-12-21");
  assert.equal(latestReportAnchor(history, "monthly"), "2026-12-01");
  assert.equal(latestReportAnchor([], "daily"), null);

  // 25 dic está vacío: el botón central debe llevar al último día con datos.
  assert.equal(resolveCurrentOrLatestReportAnchor("daily", history, NOW), "2026-12-23");
  assert.equal(resolveCurrentOrLatestReportAnchor("weekly", history, NOW), "2026-12-21");
  assert.equal(resolveCurrentOrLatestReportAnchor("monthly", history, NOW), "2026-12-01");

  // Si el período actual sí tiene datos, prevalece el actual.
  const withToday = [...history, trade("2026-12-25", 0.25)];
  assert.equal(resolveCurrentOrLatestReportAnchor("daily", withToday, NOW), "2026-12-25");

  // La fecha de hoy es la de Bogotá: 04:30 UTC del 25 aún es 24 en Colombia.
  assert.equal(resolveCurrentOrLatestReportAnchor("daily", history, "2026-12-25T04:30:00.000Z"), "2026-12-23");
  assert.equal(
    resolveCurrentOrLatestReportAnchor("daily", [trade("2026-12-24", 1)], "2026-12-25T04:30:00.000Z"),
    "2026-12-24",
  );
});

/* -------------------------------------------------------------------------- */
/*  Agregación diaria                                                         */
/* -------------------------------------------------------------------------- */

test("informe diario: detalle por operación, KPIs, win rate y resultado en USD", () => {
  const trades = [
    trade("2026-12-22", 5, { createdAt: "2026-12-22T12:00:00.000Z" }), // fuera de la fecha
    trade("2026-12-23", 0.5, { session: "Noche", order: 1, createdAt: "2026-12-23T14:00:00.000Z" }),
    trade("2026-12-23", 2, { symbol: "UK100", session: "Día", order: 2, createdAt: "2026-12-23T12:00:00.000Z" }),
    trade("2026-12-23", -0.25, { session: "Noche", order: 1, createdAt: "2026-12-23T15:00:00.000Z" }),
  ];
  const report = build(trades);

  assert.equal(report.reportLabel, "INFORME DIARIO");
  assert.equal(report.title, "Tu jornada, en una mirada.");
  assert.equal(report.periodLabel, "Miércoles, 23 de diciembre de 2026");
  assert.equal(report.startDate, "2026-12-23");
  assert.equal(report.endDate, "2026-12-23");
  assert.equal(report.accountName, "Cuenta Principal");
  assert.equal(report.hasActivity, true);
  assert.equal(report.breakdownLabel, "Por operación");
  assert.equal(report.status, "closed");
  assert.equal(report.statusLabel, "Jornada cerrada");
  assert.equal(report.sign, "positive");
  assert.deepEqual(report.operatedAssets, ["UK100", "XAUUSD"]);

  const summary = report.summary;
  assert.equal(summary.totalTrades, 3);
  assert.equal(summary.wins, 2);
  assert.equal(summary.losses, 1);
  assert.equal(summary.breakEven, 0);
  approx(summary.totalR, 2.25);
  approx(summary.totalUsd, 22.5);
  approx(summary.grossProfitR, 2.5);
  approx(summary.grossLossR, 0.25);
  approx(summary.grossProfitUsd, 25);
  approx(summary.grossLossUsd, 2.5);
  approx(summary.winRatePct, 200 / 3);
  assert.equal(summary.winRateLabel, "66,7%");
  assert.equal(summary.proportionLabel, "2 / 3 trades");

  // Orden canónico: mismo día, orden intradía 1 antes que 2.
  assert.equal(report.breakdown.length, 3);
  assert.equal(report.breakdown[0].label, "XAUUSD · Noche");
  assert.equal(report.breakdown[0].detailLabel, "Operación Ganadora");
  approx(report.breakdown[0].resultR, 0.5);
  approx(report.breakdown[0].resultUsd, 5);
  assert.equal(report.breakdown[0].sign, "positive");
  assert.equal(report.breakdown[0].trades, 1);

  assert.equal(report.breakdown[1].label, "XAUUSD · Noche");
  assert.equal(report.breakdown[1].detailLabel, "Operación Perdedora");
  approx(report.breakdown[1].resultR, -0.25);
  approx(report.breakdown[1].resultUsd, -2.5);
  assert.equal(report.breakdown[1].sign, "negative");

  assert.equal(report.breakdown[2].label, "UK100 · Día");
  assert.equal(report.breakdown[2].detailLabel, "Operación Ganadora");
  approx(report.breakdown[2].resultR, 2);
  approx(report.breakdown[2].resultUsd, 20);
});

test("break even se cuenta como operación no ganada y se pinta en ámbar", () => {
  const report = build([trade("2026-12-23", 0), trade("2026-12-23", 1)]);
  assert.equal(report.summary.breakEven, 1);
  assert.equal(report.summary.wins, 1);
  assert.equal(report.summary.losses, 0);
  assert.equal(report.summary.winRateLabel, "50%");
  assert.equal(report.breakdown[0].detailLabel, "Break Even");
  assert.equal(report.breakdown[0].sign, "flat");
  assert.equal(report.breakdown[0].winRatePct, null);
  assert.equal(formatReportR(report.breakdown[0].resultR), "0,00 R");
});

test("el signo global sigue al R neto y contempla resultado negativo y cero", () => {
  const negative = build([trade("2026-12-23", -1), trade("2026-12-23", 0.25)]);
  assert.equal(negative.sign, "negative");
  approx(negative.summary.totalR, -0.75);
  approx(negative.summary.totalUsd, -7.5);

  const flat = build([trade("2026-12-23", 1), trade("2026-12-23", -1)]);
  assert.equal(flat.sign, "flat");
  approx(flat.summary.totalR, 0);
  assert.equal(flat.summary.winRateLabel, "50%");
});

test("con interés compuesto el USD de cada trade parte del equity real previo", () => {
  const compounding = { interes_compuesto: true, riesgo_por_operacion: 0.1 };
  const trades = [
    trade("2026-12-22", 1), // equity 1000 → 1100
    trade("2026-12-23", -0.5), // riesgo 110 → −55; equity 1045
  ];

  const dayOne = build([trades[0]], { anchorDate: "2026-12-22", overrides: compounding });
  approx(dayOne.summary.totalUsd, 100);
  approx(dayOne.summary.grossProfitUsd, 100);

  const dayTwo = build(trades, { anchorDate: "2026-12-23", overrides: compounding });
  approx(dayTwo.summary.totalR, -0.5);
  approx(dayTwo.summary.totalUsd, -55);
  approx(dayTwo.summary.grossLossUsd, 55);
  assert.equal(dayTwo.breakdown[0].detailLabel, "Operación Perdedora");

  const wholeWeek = build(trades, { period: "weekly", anchorDate: "2026-12-25", overrides: compounding });
  approx(wholeWeek.summary.totalR, 0.5);
  approx(wholeWeek.summary.totalUsd, 45);
  approx(wholeWeek.summary.grossProfitUsd, 100);
  approx(wholeWeek.summary.grossLossUsd, 55);
});

test("returnPct interés simple: PnL en dinero sobre el capital base, con ganancias y pérdidas", () => {
  const profit = build(
    [
      trade("2026-12-23", 1),
      trade("2026-12-23", -0.25),
      trade("2026-12-23", 0.5),
    ],
    { anchorDate: "2026-12-23" },
  );
  approx(profit.summary.totalR, 1.25);
  approx(profit.summary.totalUsd, 12.5);
  approx(profit.returnPct, 1.25);
  approx(profit.summary.returnPct, profit.returnPct);
  assert.equal(
    formatReportRWithReturnPct(profit.summary.totalR, profit.returnPct),
    "+1,25 R (+1,25%)",
  );

  const loss = build([trade("2026-12-23", -1)], { anchorDate: "2026-12-23" });
  approx(loss.summary.totalUsd, -10);
  approx(loss.returnPct, -1);
  assert.equal(
    formatReportRWithReturnPct(loss.summary.totalR, loss.returnPct),
    "−1,00 R (−1,00%)",
  );

  // Con interés simple la referencia sigue siendo el capital base aunque el
  // equity ya arrastre ganancias de períodos anteriores.
  const withPriorProfit = build(
    [trade("2026-11-30", 10), trade("2026-12-23", 1)],
    { anchorDate: "2026-12-23" },
  );
  approx(withPriorProfit.summary.totalUsd, 10);
  approx(withPriorProfit.returnPct, 1);

  const zero = build([trade("2026-12-23", 1), trade("2026-12-23", -1)], {
    anchorDate: "2026-12-23",
  });
  approx(zero.returnPct, 0);
  assert.equal(formatReportRWithReturnPct(0, 0), "0,00 R (0,00%)");
});

test("returnPct con interés compuesto usa el balance al inicio del período", () => {
  const overrides = { interes_compuesto: true, riesgo_por_operacion: 0.1 };
  // Noviembre deja el equity en 1.100; la operación de diciembre arriesga
  // 1.100 × 10 % = 110 $, no 100 $ como ocurriría con riesgo fijo.
  const profit = build([trade("2026-11-30", 1), trade("2026-12-23", 1)], {
    anchorDate: "2026-12-23",
    overrides,
  });
  approx(profit.summary.totalUsd, 110);
  approx(profit.returnPct, 10);
  assert.equal(formatReportRWithReturnPct(profit.summary.totalR, profit.returnPct), "+1,00 R (+10,00%)");

  const loss = build([trade("2026-11-30", 1), trade("2026-12-23", -0.5)], {
    anchorDate: "2026-12-23",
    overrides,
  });
  approx(loss.summary.totalUsd, -55);
  approx(loss.returnPct, -5);
});

test("returnPct sin capital de referencia usa resultadoR × riesgoPorOperacion%", () => {
  const report = build([trade("2026-12-23", 1.5)], {
    anchorDate: "2026-12-23",
    overrides: { capital_base: 0, riesgo_por_operacion: 0.02 },
  });
  approx(report.summary.totalUsd, 0);
  approx(report.returnPct, 3);
  approx(
    calculateReportReturnPct({
      totalR: 1.5,
      totalUsd: 0,
      referenceCapital: 0,
      riskPerOperation: 0.02,
    }),
    3,
  );
  approx(
    calculateReportReturnPct({
      totalR: -0.5,
      totalUsd: 0,
      referenceCapital: 0,
      riskPerOperation: 0.01,
    }),
    -0.5,
  );
});

test("el equity tiene en cuenta trades anteriores fuera de la ventana y el riesgo fijo no cambia", () => {
  const compounding = { interes_compuesto: true, riesgo_por_operacion: 0.1 };
  const trades = [trade("2026-12-01", 1), trade("2026-12-22", 1)];
  const day = build(trades, { anchorDate: "2026-12-22", overrides: compounding });
  approx(day.summary.totalUsd, 110); // equity 1100 antes del trade

  const fixed = build(trades, { anchorDate: "2026-12-22" });
  approx(fixed.summary.totalUsd, 10); // 1R = 1000 × 1% siempre
});

test("un período sin operaciones devuelve un informe válido y vacío", () => {
  const report = build([trade("2026-12-22", 2)], { anchorDate: "2026-12-24" });
  assert.equal(report.hasActivity, false);
  assert.deepEqual(report.operatedAssets, []);
  assert.deepEqual(report.breakdown, []);
  assert.equal(report.summary.totalTrades, 0);
  assert.equal(report.summary.totalR, 0);
  assert.equal(report.summary.totalUsd, 0);
  assert.equal(report.summary.winRatePct, null);
  assert.equal(report.summary.winRateLabel, "—");
  assert.equal(report.summary.proportionLabel, "0 / 0 trades");
  assert.equal(report.sign, "flat");
  assert.equal(report.statusLabel, "Jornada cerrada");
  assert.equal(report.accountName, "Cuenta Principal");
});

/* -------------------------------------------------------------------------- */
/*  Agrupación semanal y mensual                                              */
/* -------------------------------------------------------------------------- */

function groupedFixture() {
  return [
    trade("2026-12-20", 5, { session: "Noche", order: 1 }), // domingo de la semana anterior
    trade("2026-12-21", 2, { session: "Noche", order: 1, systemAssetId: 1 }),
    trade("2026-12-22", -1, { session: "Noche", order: 1, systemAssetId: 1 }),
    trade("2026-12-23", 1, { session: "Día", order: 2, systemAssetId: 2 }),
    trade("2026-12-24", 0.5, { symbol: "UK100", session: "Día", order: 3, systemAssetId: 3 }),
    trade("2026-12-25", 0, { symbol: "UK100", session: "Día", order: 3, systemAssetId: 3 }),
    // Misma combinación activo/sesión en otra configuración: se agrupa igual.
    trade("2026-12-23", 1, { session: "Noche", order: 1, systemAssetId: 99 }),
  ];
}

test("informe semanal agrupa por activo + sesión, cuenta trades y calcula win rate", () => {
  const report = build(groupedFixture(), { period: "weekly", anchorDate: "2026-12-25" });
  assert.equal(report.reportLabel, "INFORME SEMANAL");
  assert.equal(report.periodLabel, "21–27 de diciembre de 2026");
  assert.equal(report.startDate, "2026-12-21");
  assert.equal(report.endDate, "2026-12-27");
  assert.equal(report.breakdownLabel, "Por activo y sesión");
  assert.equal(report.status, "current");
  assert.equal(report.statusLabel, "Semana en curso");
  assert.deepEqual(report.operatedAssets, ["UK100", "XAUUSD"]);

  // 5 trades de la ventana + 1 del 23 con otra config. = 6; el del 20 queda fuera.
  const summary = report.summary;
  assert.equal(summary.totalTrades, 6);
  assert.equal(summary.wins, 4);
  assert.equal(summary.losses, 1);
  assert.equal(summary.breakEven, 1);
  approx(summary.totalR, 3.5);
  approx(summary.totalUsd, 35);
  approx(summary.grossProfitR, 4.5);
  approx(summary.grossLossR, 1);
  approx(summary.winRatePct, 400 / 6);
  assert.equal(summary.winRateLabel, "66,7%");
  assert.equal(summary.proportionLabel, "4 / 6 trades");

  assert.equal(report.breakdown.length, 3);
  // XAUUSD Noche empata a 2R con XAUUSD Día, pero tiene más trades y va primero.
  assert.deepEqual(
    report.breakdown.map((row) => row.label),
    ["XAUUSD · Noche", "XAUUSD · Día", "UK100 · Día"],
  );

  const xauNoche = report.breakdown[0];
  assert.equal(xauNoche.trades, 3);
  assert.equal(xauNoche.wins, 2);
  assert.equal(xauNoche.losses, 1);
  approx(xauNoche.resultR, 2);
  approx(xauNoche.resultUsd, 20);
  approx(xauNoche.winRatePct, 200 / 3);
  assert.equal(xauNoche.detailLabel, "3 trades · Win rate 66,7%");
  assert.equal(xauNoche.sign, "positive");

  const xauDia = report.breakdown[1];
  assert.equal(xauDia.trades, 1);
  assert.equal(xauDia.detailLabel, "1 trade · Win rate 100%");
  approx(xauDia.resultR, 1);

  const ukDia = report.breakdown[2];
  assert.equal(ukDia.trades, 2);
  assert.equal(ukDia.wins, 1);
  assert.equal(ukDia.breakEven, 1);
  approx(ukDia.resultR, 0.5);
  assert.equal(ukDia.detailLabel, "2 trades · Win rate 50%");
});

test("informe mensual incluye todos los trades del mes y separa activo/sesión", () => {
  const report = build(groupedFixture(), { period: "monthly", anchorDate: "2026-12-15" });
  assert.equal(report.reportLabel, "INFORME MENSUAL");
  assert.equal(report.periodLabel, "Diciembre de 2026");
  assert.equal(report.startDate, "2026-12-01");
  assert.equal(report.endDate, "2026-12-31");
  assert.equal(report.status, "current");
  assert.equal(report.statusLabel, "Mes en curso");
  assert.equal(report.summary.totalTrades, 7);
  assert.equal(report.summary.wins, 5);
  approx(report.summary.totalR, 8.5);
  approx(report.summary.totalUsd, 85);
  assert.equal(report.summary.winRateLabel, "71,4%");
  assert.equal(report.breakdown.length, 3);

  assert.equal(report.breakdown[0].label, "XAUUSD · Noche");
  assert.equal(report.breakdown[0].trades, 4);
  approx(report.breakdown[0].resultR, 7);

  const ukDia = report.breakdown.find((row) => row.label === "UK100 · Día");
  assert.ok(ukDia);
  assert.equal(ukDia.trades, 2);
  approx(ukDia.resultR, 0.5);
});

test("informe mensual enriquecido: equity diaria, semanas, extremos, racha y drawdown", () => {
  const report = build(groupedFixture(), { period: "monthly", anchorDate: "2026-12-15" });
  const monthly = report.monthly;
  assert.ok(monthly);
  assert.equal(monthly.monthName, "Diciembre");
  assert.equal(monthly.year, 2026);

  // Curva diaria continua: 31 días de diciembre, con Mes 1 en $1.000.
  assert.equal(monthly.equity.length, 31);
  approx(monthly.initialEquityUsd, 1000);
  approx(monthly.finalEquityUsd, 1085);
  approx(monthly.equity[0].equityUsd, 1000);
  approx(monthly.equity[30].equityUsd, 1085);
  approx(monthly.equity[30].cumulativeR, 8.5);
  approx(monthly.netReturnPct, 8.5);
  // 22 dic: −1R y −$10; días posteriores sin trades mantienen el equity.
  assert.equal(monthly.equity[21].date, "2026-12-22");
  assert.equal(monthly.equity[21].trades, 1);
  approx(monthly.equity[21].dailyR, -1);
  approx(monthly.equity[21].dailyUsd, -10);
  approx(monthly.equity[21].equityUsd, 1060);

  // Cinco semanas fijas: 1–7, 8–14, 15–21, 22–28 y 29–31.
  assert.deepEqual(
    monthly.weeks.map((week) => week.label),
    ["Semana 1", "Semana 2", "Semana 3", "Semana 4", "Semana 5"],
  );
  assert.equal(monthly.weeks[0].rangeLabel, "1–7 dic");
  assert.equal(monthly.weeks[4].rangeLabel, "29–31 dic");
  assert.equal(monthly.weeks[2].trades, 2);
  approx(monthly.weeks[2].resultR, 7);
  approx(monthly.weeks[2].resultUsd, 70);
  assert.equal(monthly.weeks[3].trades, 5);
  approx(monthly.weeks[3].resultR, 1.5);
  approx(monthly.weeks[3].resultUsd, 15);
  approx(monthly.weeks[2].returnPct, 7);
  approx(monthly.weeks[3].returnPct, 1.5);
  assert.equal(monthly.weeks[0].trades, 0);
  assert.equal(monthly.weeks[4].trades, 0);
  assert.equal(monthly.weeks[0].returnPct, 0);
  assert.equal(monthly.weeks[4].returnPct, 0);
  approx(report.returnPct, 8.5);
  approx(report.summary.returnPct, 8.5);
  assert.equal(
    monthly.weeks.reduce((sum, week) => sum + week.trades, 0),
    report.summary.totalTrades,
  );
  approx(
    monthly.weeks.reduce((sum, week) => sum + week.resultR, 0),
    report.summary.totalR,
  );

  // Extremos y racha.
  assert.equal(monthly.bestDay?.date, "2026-12-20");
  approx(monthly.bestDay?.resultR, 5);
  approx(monthly.bestDay?.resultUsd, 50);
  assert.equal(monthly.worstDay?.date, "2026-12-22");
  approx(monthly.worstDay?.resultR, -1);
  assert.deepEqual(monthly.bestWinStreak, {
    length: 3,
    startDate: "2026-12-23",
    endDate: "2026-12-24",
    resultR: 2.5,
  });
  approx(monthly.profitFactor, 9.5);
  assert.equal(monthly.winningDays, 4);
  assert.equal(monthly.losingDays, 1);
  assert.equal(monthly.flatDays, 1);
  assert.equal(monthly.tradingDays, 6);
  approx(monthly.maxDrawdownUsd, 10);
  approx(monthly.maxDrawdownPct, (10 / 1070) * 100);

  // Solo el informe mensual trae esta analítica.
  assert.equal(build(groupedFixture(), { period: "weekly", anchorDate: "2026-12-25" }).monthly, null);
  assert.equal(build(groupedFixture(), { period: "daily", anchorDate: "2026-12-23" }).monthly, null);
});

test("informe mensual vacío: curva plana, cinco semanas y extremos nulos", () => {
  const report = build([], { period: "monthly", anchorDate: "2026-02-10", now: NOW });
  const monthly = report.monthly;
  assert.ok(monthly);
  assert.equal(monthly.equity.length, 28);
  assert.equal(monthly.weeks.length, 5);
  assert.equal(monthly.weeks[4].startDate, null);
  assert.equal(monthly.weeks[4].rangeLabel, "—");
  assert.equal(monthly.bestDay, null);
  assert.equal(monthly.worstDay, null);
  assert.equal(monthly.bestWinStreak, null);
  assert.equal(monthly.profitFactor, null);
  assert.equal(monthly.maxDrawdownPct, null);
  assert.equal(monthly.netReturnPct, null);
  assert.equal(monthly.weeks[0].returnPct, 0);
  assert.equal(report.returnPct, 0);
  assert.equal(monthly.tradingDays, 0);
  assert.ok(monthly.equity.every((point) => point.equityUsd === 1000 && point.trades === 0));
});

test("returnPct mensual compuesto usa el equity al inicio del mes y de cada semana", () => {
  const report = build(
    [
      trade("2026-11-30", 1),
      trade("2026-12-01", 1),
      trade("2026-12-08", -0.5),
    ],
    {
      period: "monthly",
      anchorDate: "2026-12-15",
      overrides: { interes_compuesto: true, riesgo_por_operacion: 0.1 },
    },
  );
  const monthly = report.monthly;
  assert.ok(monthly);
  // Noviembre: 1.000 → 1.100. Dic 1: +1R sobre 1.100 = +110 → 1.210.
  // Dic 8: −0,5R sobre 1.210 = −60,5 → 1.149,5.
  approx(monthly.initialEquityUsd, 1100);
  approx(monthly.finalEquityUsd, 1149.5);
  approx(report.summary.totalUsd, 49.5);
  approx(report.returnPct, (49.5 / 1100) * 100);
  approx(monthly.weeks[0].resultUsd, 110);
  approx(monthly.weeks[0].returnPct, 10);
  approx(monthly.weeks[1].resultUsd, -60.5);
  approx(monthly.weeks[1].returnPct, -5);
  assert.equal(monthly.weeks[2].returnPct, 0);
});

/* -------------------------------------------------------------------------- */
/*  Estado temporal y saneamiento                                             */
/* -------------------------------------------------------------------------- */

test("estado de jornada: futuro, en curso y cerrado según la fecha Bogotá", () => {
  // 28 dic 2026 es lunes: el siguiente día hábil después del viernes 25.
  const future = build([], { anchorDate: "2026-12-28", now: NOW });
  assert.equal(future.status, "future");
  assert.equal(future.statusLabel, "Jornada futura");

  const current = build([], { anchorDate: "2026-12-25", now: NOW });
  assert.equal(current.status, "current");
  assert.equal(current.statusLabel, "Jornada en curso");

  // 25 dic 04:30 UTC = 24 dic 23:30 en Bogotá: el 25 todavía es futuro.
  const beforeMidnightBogota = build([], {
    anchorDate: "2026-12-25",
    now: "2026-12-25T04:30:00.000Z",
  });
  assert.equal(beforeMidnightBogota.todayBogota, "2026-12-24");
  assert.equal(beforeMidnightBogota.statusLabel, "Jornada futura");

  const monthlyFuture = build([], {
    period: "monthly",
    anchorDate: "2027-01-10",
    now: NOW,
  });
  assert.equal(monthlyFuture.statusLabel, "Mes futuro");
});

test("ignora operaciones con fecha o resultado inválidos y normaliza campos vacíos", () => {
  const report = build(
    [
      { ...trade("2026-12-23", 1), fecha_operativa: "2026-02-30" },
      trade("2026-12-23", Number.NaN),
      trade("2026-12-23", 1, { symbol: "   ", session: "   " }),
    ],
    { overrides: { nombre: "   ", moneda: " usd " } },
  );
  assert.equal(report.summary.totalTrades, 1);
  assert.equal(report.breakdown[0].label, "Activo · Única");
  assert.equal(report.accountName, "Cuenta");
  assert.equal(report.currency, "USD");
  approx(report.summary.totalR, 1);
});

/* -------------------------------------------------------------------------- */
/*  Formato y nombre de archivo                                               */
/* -------------------------------------------------------------------------- */

test("formato de R, dinero y porcentaje sigue la convención es-CO de Racha", () => {
  assert.equal(formatReportR(0.5), "+0,50 R");
  assert.equal(formatReportR(-1.25), "−1,25 R");
  assert.equal(formatReportR(0), "0,00 R");
  assert.equal(formatReportR(-0.0001), "0,00 R");
  assert.equal(formatReportR(12.345), "+12,35 R");

  assert.equal(formatReportMoney(100, "USD"), "+$100,00");
  assert.equal(formatReportMoney(-100, "USD"), "−$100,00");
  assert.equal(formatReportMoney(0, "USD"), "$0,00");
  assert.equal(formatReportMoney(-55.5, "EUR"), "−€55,50");
  assert.equal(formatReportMoney(1234.5, "USD"), "+$1.234,50");

  assert.equal(formatReportPercent(66.666), "66,7%");
  assert.equal(formatReportPercent(100), "100%");
  assert.equal(formatReportPercent(0), "0%");
  assert.equal(formatReportPercent(null), "—");
  assert.equal(formatReportPercent(Number.NaN), "—");

  assert.equal(formatReportRatio(1.5), "1,50");
  assert.equal(formatReportRatio(null), "—");
  assert.equal(formatReportSignedPercent(8.5), "+8,50%");
  assert.equal(formatReportSignedPercent(-1.2), "−1,20%");
  assert.equal(formatReportSignedPercent(0), "0,00%");
  assert.equal(formatReportSignedPercent(null), "—");

  assert.equal(buildPerformanceReportFilename("daily", "2026-12-23"), "racha-informe-diario-2026-12-23.png");
  assert.equal(
    buildPerformanceReportFilename("weekly", "2026-12-27"),
    "racha-informe-semanal-2026-12-21_a_2026-12-27.png",
  );
  assert.equal(
    buildPerformanceReportFilename("monthly", "2026-12-23"),
    "racha-informe-mensual-2026-12.png",
  );
});

test("exportación PNG: 3× normal, 2× en informes muy altos y límite de canvas", () => {
  // Lienzo base algo más ancho (450 lógicos → 1350 px a 3×) para dar aire.
  assert.ok(REPORT_INFOGRAPHIC_WIDTH >= 440 && REPORT_INFOGRAPHIC_WIDTH <= 460);
  assert.equal(REPORT_INFOGRAPHIC_WIDTH, 450);
  assert.equal(chooseReportExportPixelRatio(720), 3);
  assert.equal(chooseReportExportPixelRatio(904), 3);
  // 904 × 3 = 2712 px de alto para un día con 5 operaciones.
  assert.equal(REPORT_INFOGRAPHIC_WIDTH * chooseReportExportPixelRatio(904), 1350);
  // 5400 × 3 supera 16 000 px; se usa 2× (10 800 px de alto).
  assert.equal(chooseReportExportPixelRatio(5400), 2);
  // Listas extraordinariamente largas: nunca se pide un canvas fuera del límite.
  const extremeHeight = 12_000;
  const extremeRatio = chooseReportExportPixelRatio(extremeHeight);
  assert.equal(extremeRatio, 1);
  assert.ok(extremeHeight * extremeRatio <= 16_000);
});

/** Contexto mínimo para medir textos sin un canvas real (solo usa measureText). */
function makeMeasureContext() {
  return {
    font: "10px sans-serif",
    fillStyle: "#000",
    letterSpacing: "0px",
    textAlign: "left",
    textBaseline: "top",
    measureText(text) {
      const match = /(\d+(?:\.\d+)?)px/.exec(this.font);
      const size = match ? Number(match[1]) : 10;
      const mono = /JetBrains|Mono/.test(this.font);
      const bold = Number(this.font.split(" ")[0]) >= 650;
      let width = 0;
      for (const character of String(text)) {
        width += (mono ? 0.61 : 0.55) * size * (character === " " ? 0.55 : 1);
      }
      if (bold) width *= 1.03;
      if (this.letterSpacing !== "0px") {
        width += Number.parseFloat(this.letterSpacing) * String(text).length;
      }
      return { width };
    },
  };
}

test("infografía diaria/semanal holgada: 450 px lógicos (1350 px a 3×) y aire entre secciones", () => {
  const ctx = makeMeasureContext();
  const cop = { enabled: true, trm: 3850 };
  const dailyTrades = [
    trade("2026-12-23", 0.5, { session: "Noche" }),
    trade("2026-12-23", 2, { symbol: "UK100", session: "Día" }),
    trade("2026-12-23", -0.25, { session: "Noche" }),
  ];
  for (const displayMode of ["R", "USD", "BOTH"]) {
    const layout = computeReportInfographicLayout(
      ctx,
      build(dailyTrades, { anchorDate: "2026-12-23" }),
      { displayMode, cop },
    );
    assert.equal(layout.kind, "portrait");
    assert.equal(layout.width, 450);
    assert.ok(
      layout.height >= REPORT_INFOGRAPHIC_MIN_HEIGHT && layout.height <= 660,
      `alto diario ${displayMode}: ${layout.height}`,
    );
    assert.equal(layout.rows.length, 3);
    // Rejilla de dos columnas: las dos primeras filas comparten altura y no se solapan.
    assert.equal(layout.rows[0].y, layout.rows[1].y);
    assert.ok(layout.rows[0].x + layout.rows[0].width < layout.rows[1].x);
    assert.ok(layout.rows[2].y > layout.rows[0].y);
    for (const row of layout.rows) {
      assert.ok(row.x + row.width <= layout.width);
      assert.ok(row.y + row.height <= layout.height);
    }
    assert.ok(layout.width * 3 >= 1320 && layout.width * 3 <= 1380);
    assert.ok(layout.height * 3 >= 1680 && layout.height * 3 <= 1980);

    // Separación limpia de 20–26 px lógicos entre las secciones principales.
    const headerBottom = layout.dateY + layout.dateLines.length * layout.dateLineHeight;
    const sectionGaps = [
      layout.heroTop - headerBottom,
      layout.kpiTop - (layout.heroTop + layout.heroHeight),
      layout.sectionTitleY - (layout.kpiTop + layout.kpiHeight),
      layout.footerTop - (layout.rows.at(-1).y + layout.rows.at(-1).height),
    ];
    for (const gap of sectionGaps) {
      assert.ok(gap >= 20 && gap <= 26, `separación entre secciones ${displayMode}: ${gap}`);
    }

    // Filas de operaciones más altas y con mayor separación entre sí.
    const [firstRow, , secondGridRow] = layout.rows;
    assert.ok(firstRow.height >= 42);
    assert.ok(secondGridRow.y - (firstRow.y + firstRow.height) >= 9);
    assert.ok(layout.rows[1].x - (layout.rows[0].x + layout.rows[0].width) >= 9);

    // Las 4 tarjetas KPI y el pie también ganaron altura y padding interior.
    assert.ok(layout.kpiHeight >= 60);
    assert.ok(layout.kpiGap >= 8);
  }

  const weekly = computeReportInfographicLayout(
    ctx,
    build(groupedFixture(), { period: "weekly", anchorDate: "2026-12-25" }),
    { displayMode: "BOTH", cop },
  );
  assert.equal(weekly.kind, "portrait");
  assert.equal(weekly.width, 450);
  assert.ok(weekly.height >= REPORT_INFOGRAPHIC_MIN_HEIGHT && weekly.height <= 660, `alto semanal: ${weekly.height}`);
  assert.equal(weekly.rows.length, 3);
});

test("infografía mensual panorámica 1600×900 con las tres columnas y todos los bloques", () => {
  const ctx = makeMeasureContext();
  const cop = { enabled: true, trm: 3850 };
  const report = build(groupedFixture(), { period: "monthly", anchorDate: "2026-12-15" });
  const layout = computeReportInfographicLayout(ctx, report, { displayMode: "R", cop });
  assert.equal(layout.kind, "monthly");
  assert.equal(layout.width, REPORT_INFOGRAPHIC_MONTHLY_WIDTH);
  assert.equal(layout.height, REPORT_INFOGRAPHIC_MONTHLY_HEIGHT);
  assert.equal(layout.width, 1600);
  assert.equal(layout.height, 900);
  assert.equal(layout.scene.chart?.points.length, 31);
  assert.equal(layout.scene.chart?.hasActivity, true);

  const text = layout.scene.texts.map((item) => item.text).join("\n");
  for (const expected of [
    "Diciembre 2026",
    "PNL NETO DEL MES",
    "+8,50 R",
    "+$85,00",
    "PROFIT FACTOR",
    "MAX DRAWDOWN DEL MES",
    "DÍAS OPERATIVOS",
    "EQUITY ACUMULADA",
    "DESGLOSE SEMANAL",
    "Semana 1",
    "Semana 5",
    "RENDIMIENTO POR ACTIVO / SESIÓN",
    "MEJOR DÍA",
    "PEOR DÍA",
    "MEJOR RACHA GANADORA",
  ]) {
    assert.ok(text.includes(expected), `falta el bloque «${expected}»`);
  }
  assert.ok(text.includes("≈ $327.250 COP"), "debe incluir el equivalente COP con TRM");
  assert.ok(text.includes("(+8,50%)"), "el PnL principal del mes debe llevar su porcentaje");
  assert.ok(text.includes("(+7,00%)"), "la Semana 3 debe mostrar su returnPct");
  assert.ok(text.includes("(+1,50%)"), "la Semana 4 debe mostrar su returnPct");

  // Todo el contenido queda dentro de la lámina de 1600×900.
  for (const panel of layout.scene.panels) {
    assert.ok(panel.x >= 0 && panel.y >= 0, "panel fuera del lienzo");
    assert.ok(panel.x + panel.width <= layout.width + 0.01);
    assert.ok(panel.y + panel.height <= layout.height + 0.01);
  }
  for (const item of layout.scene.texts) {
    assert.ok(item.x >= 0 && item.x <= layout.width + 0.01);
    assert.ok(item.y >= 0 && item.y + item.size <= layout.height + 0.01);
  }

  // Los 3 grupos del fixture aparecen en la columna derecha (no se recorta la lista).
  assert.equal(report.breakdown.length, 3);
  for (const row of report.breakdown) {
    assert.ok(text.includes(row.label), `falta el grupo ${row.label}`);
    assert.ok(text.includes(formatReportR(row.resultR)));
    assert.ok(text.includes(formatReportMoney(row.resultUsd, report.currency)));
  }

  // Modo día: misma geometría y paleta clara, sin errores.
  const light = computeReportInfographicLayout(ctx, report, {
    displayMode: "R",
    cop,
    theme: "light",
  });
  assert.equal(light.kind, "monthly");
  assert.equal(light.theme, "light");
  assert.equal(light.width, 1600);
  assert.equal(light.height, 900);
  assert.equal(light.scene.texts.length, layout.scene.texts.length);
});

test("el Hero diario/semanal añade returnPct junto al PnL sin desalinear el programa", () => {
  const ctx = makeMeasureContext();
  const cop = { enabled: true, trm: 3850 };
  const trades = [
    trade("2026-12-23", 0.5, { session: "Noche" }),
    trade("2026-12-23", 2, { symbol: "UK100", session: "Día" }),
    trade("2026-12-23", -0.25, { session: "Noche" }),
  ];
  for (const displayMode of ["R", "USD", "BOTH"]) {
    const report = build(trades, { anchorDate: "2026-12-23" });
    const layout = computeReportInfographicLayout(ctx, report, { displayMode, cop });
    assert.equal(layout.kind, "portrait");
    assert.equal(layout.heroReturnPctText, `(${formatReportSignedPercent(report.returnPct)})`);
    assert.ok(layout.heroReturnPctX >= layout.heroLeftX);
    assert.ok(layout.heroReturnPctX + 24 <= layout.heroLeftX + layout.heroLeftWidth);
    assert.ok(layout.heroReturnPctY >= layout.heroTop);
    assert.ok(
      layout.heroReturnPctY + layout.heroReturnPctSize <= layout.heroTop + layout.heroHeight,
    );
  }

  // Con Axi Select el porcentaje se acomoda dentro del Hero y la tarjeta
  // conserva su tamaño y su posición centrada.
  const axiReport = build(trades, {
    anchorDate: "2026-12-23",
    overrides: {
      es_axi_select: true,
      axi_fase: "Seed",
      axi_multiplicador: 25,
      axi_profit_share: 0.5,
    },
  });
  const axiLayout = computeReportInfographicLayout(ctx, axiReport, {
    displayMode: "BOTH",
    cop,
  });
  assert.equal(axiLayout.kind, "portrait");
  assert.ok(axiLayout.program);
  assert.ok(axiLayout.height <= 660, `alto Axi BOTH: ${axiLayout.height}`);
  assert.ok(axiLayout.heroReturnPctX + 20 <= axiLayout.program.x);
  assert.ok(
    axiLayout.heroReturnPctY + axiLayout.heroReturnPctSize <=
      axiLayout.heroTop + axiLayout.heroHeight,
  );
});

test("sesiones compactas del desglose: Asia, NY, Londres y Única omitida", () => {
  assert.equal(formatCompactReportSession("Noche (Asia)"), "Asia");
  assert.equal(formatCompactReportSession("Día (Europa/NY)"), "NY");
  assert.equal(formatCompactReportSession("Día (Londres)"), "Londres");
  assert.equal(formatCompactReportSession("Londres"), "Londres");
  assert.equal(formatCompactReportSession("Noche"), "Noche");
  assert.equal(formatCompactReportSession("Única"), "");
  assert.equal(formatCompactReportSession("   "), "");
  assert.equal(formatCompactReportSession(null), "");

  assert.equal(formatCompactReportAssetLabel("XAUUSD", "Noche (Asia)"), "XAUUSD · Asia");
  assert.equal(formatCompactReportAssetLabel("BTCUSD", "Día (Europa/NY)"), "BTCUSD · NY");
  assert.equal(formatCompactReportAssetLabel("BTCUSD", "Londres"), "BTCUSD · Londres");
  assert.equal(formatCompactReportAssetLabel("XAUUSD", "Única"), "XAUUSD");
  assert.equal(formatCompactReportAssetLabel("XAUUSD", null), "XAUUSD");
});

test("desglose diario/semanal usa etiquetas compactas completas y sin puntos suspensivos", () => {
  const ctx = makeMeasureContext();
  const trades = [
    trade("2026-12-23", 0.5, { symbol: "XAUUSD", session: "Noche (Asia)" }),
    trade("2026-12-23", 2, { symbol: "BTCUSD", session: "Día (Europa/NY)" }),
    trade("2026-12-23", -0.25, { symbol: "BTCUSD", session: "Londres" }),
    trade("2026-12-23", 0.75, { symbol: "ETHUSD", session: "Única" }),
  ];
  const report = build(trades, { anchorDate: "2026-12-23" });
  const layout = computeReportInfographicLayout(ctx, report, {
    displayMode: "BOTH",
    cop: { enabled: true, trm: 3850 },
  });
  assert.equal(layout.kind, "portrait");
  assert.deepEqual(
    layout.rows.map((row) => row.labelText),
    ["XAUUSD · Asia", "BTCUSD · NY", "BTCUSD · Londres", "ETHUSD"],
  );
  for (const entry of layout.rows) {
    assert.ok(!entry.labelText.includes("…"), `no debe truncar «${entry.labelText}»`);
    assert.ok(!entry.labelText.includes(" ("));
  }

  const weekly = computeReportInfographicLayout(
    ctx,
    build(trades, { period: "weekly", anchorDate: "2026-12-23" }),
    { displayMode: "BOTH", cop: { enabled: true, trm: 3850 } },
  );
  assert.equal(weekly.kind, "portrait");
  assert.deepEqual(
    [...new Set(weekly.rows.map((row) => row.labelText))].sort(),
    ["BTCUSD · Londres", "BTCUSD · NY", "ETHUSD", "XAUUSD · Asia"],
  );
});

test("subtarjeta Axi Select diaria: etiquetas de una línea, valores mayores y COP bajo el neto", () => {
  const ctx = makeMeasureContext();
  const report = build(
    [
      trade("2026-12-23", 0.5, { session: "Noche" }),
      trade("2026-12-23", 1.25, { symbol: "UK100", session: "Día", order: 2 }),
    ],
    {
      anchorDate: "2026-12-23",
      overrides: {
        es_axi_select: true,
        axi_fase: "Seed",
        axi_multiplicador: 25,
        axi_profit_share: 0.5,
      },
    },
  );
  assert.ok(report.axiSelect);
  const layout = computeReportInfographicLayout(ctx, report, {
    displayMode: "BOTH",
    cop: { enabled: true, trm: 3850 },
  });
  assert.equal(layout.kind, "portrait");
  assert.ok(layout.program);
  const program = layout.program;

  // Más ancha que la versión anterior (188 px lógicos) y con 4 celdas simétricas.
  assert.ok(program.width >= 205, `ancho subtarjeta: ${program.width}`);
  assert.equal(program.cells.length, 4);
  assert.equal(program.cells[0].width, program.cells[1].width);
  assert.equal(program.cells[0].y, program.cells[1].y);
  assert.equal(program.cells[2].y, program.cells[3].y);
  assert.ok(program.cells[2].y > program.cells[0].y);

  assert.deepEqual(
    program.cells.map((cell) => cell.labelLines),
    [
      ["PNL CUENTA BASE"],
      ["CAPITAL ASIGNADO"],
      ["PNL ASIGNACIÓN (25x)"],
      ["NETO RETIRABLE (50%)"],
    ],
  );
  assert.ok(program.cells.every((cell) => cell.labelLines.length === 1));

  assert.equal(program.cells[0].value, formatReportMoney(report.axiSelect.basePnlUsd, "USD"));
  assert.equal(program.cells[1].value, "$25.000,00");
  assert.equal(program.cells[2].value, formatReportMoney(report.axiSelect.pnlAsignacion, "USD"));
  assert.equal(
    program.cells[3].value,
    formatReportMoney(report.axiSelect.gananciaNetaRetirable, "USD"),
  );
  assert.match(program.cells[3].copValue ?? "", /^≈ \$[\d.]+ COP$/);
  assert.ok(program.cells[3].copY > program.cells[3].valueY);

  // Las etiquetas entran completas en su celda y los valores tienen más presencia.
  for (const cell of program.cells) {
    assert.ok(cell.labelSize >= 6, `etiqueta demasiado pequeña: ${cell.labelSize}`);
    assert.ok(cell.valueSize >= 11, `valor demasiado pequeño: ${cell.valueSize}`);
  }
  assert.ok(program.cells[3].valueSize > program.cells[0].valueSize);
  assert.ok(program.cells[3].copSize >= 9);
  assert.ok(program.cells[2].y > program.cells[0].y + 7, "debe haber aire entre filas");
});

test("subtarjeta Prop Firm diaria: diseño corto simétrico con objetivo/split y estado de fase", () => {
  const ctx = makeMeasureContext();
  const report = build(
    [
      trade("2026-12-23", 0.5, { session: "Noche" }),
      trade("2026-12-23", 1.25, { symbol: "UK100", session: "Día", order: 2 }),
    ],
    {
      anchorDate: "2026-12-23",
      overrides: {
        es_prop_firm: true,
        prop_fases: 2,
        prop_fase_actual: 3,
        prop_objetivo_f1_pct: 8,
        prop_objetivo_f2_pct: 5,
        prop_dias_minimos: 5,
        prop_dd_diario_pct: 5,
        prop_dd_total_pct: 10,
        prop_dd_tipo: "static",
        prop_profit_split: 0.8,
        prop_frecuencia_pago: "monthly",
        prop_fee_monto: 0,
        prop_riesgo_evaluacion_pct: 1,
        prop_riesgo_fondeada_pct: 1,
        prop_fecha_inicio_etapa: "2026-12-01",
        fecha_inicio: "2026-11-01",
      },
    },
  );
  assert.ok(report.propFirm);
  assert.equal(report.propFirm.stageLabel, "Fondeada");
  assert.equal(report.propFirm.objectivePct, null);
  const layout = computeReportInfographicLayout(ctx, report, {
    displayMode: "BOTH",
    cop: { enabled: true, trm: 3850 },
  });
  assert.equal(layout.kind, "portrait");
  assert.ok(layout.program);
  const program = layout.program;
  assert.equal(program.width, 220);
  assert.deepEqual(
    program.cells.map((cell) => cell.labelLines),
    [["PNL DEL PERÍODO"], ["OBJETIVO / SPLIT"], ["ESTADO FASE"], ["NETO RETIRABLE"]],
  );
  assert.ok(program.cells.every((cell) => cell.labelLines.length === 1));
  assert.equal(program.cells[1].value, "— / 80%");
  assert.equal(program.cells[2].value, "Fondeada");
  assert.equal(
    program.cells[3].value,
    formatReportMoney(report.propFirm.netWithdrawableUsd, "USD"),
  );
  assert.match(program.cells[3].copValue ?? "", /^≈ \$[\d.]+ COP$/);
  assert.ok(program.cells[3].valueSize > program.cells[0].valueSize);
});
