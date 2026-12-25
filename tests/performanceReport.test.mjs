import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPerformanceReport,
  buildPerformanceReportFilename,
  formatReportMoney,
  formatReportPercent,
  formatReportR,
  hasTradesInReportPeriod,
  latestReportAnchor,
  normalizeReportAnchor,
  reportPeriodLabel,
  reportPeriodRange,
  resolveCurrentOrLatestReportAnchor,
  shiftReportAnchor,
} from "../src/lib/performanceReport.ts";
import {
  chooseReportExportPixelRatio,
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

/* -------------------------------------------------------------------------- */
/*  Estado temporal y saneamiento                                             */
/* -------------------------------------------------------------------------- */

test("estado de jornada: futuro, en curso y cerrado según la fecha Bogotá", () => {
  const future = build([], { anchorDate: "2026-12-26", now: NOW });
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
  assert.equal(REPORT_INFOGRAPHIC_WIDTH, 400);
  assert.equal(chooseReportExportPixelRatio(720), 3);
  assert.equal(chooseReportExportPixelRatio(904), 3);
  // 904 × 3 = 2712 px de alto para un día con 5 operaciones.
  assert.equal(400 * chooseReportExportPixelRatio(904), 1200);
  // 5400 × 3 supera 16 000 px; se usa 2× (10 800 px de alto).
  assert.equal(chooseReportExportPixelRatio(5400), 2);
  // Listas extraordinariamente largas: nunca se pide un canvas fuera del límite.
  const extremeHeight = 12_000;
  const extremeRatio = chooseReportExportPixelRatio(extremeHeight);
  assert.equal(extremeRatio, 1);
  assert.ok(extremeHeight * extremeRatio <= 16_000);
});
