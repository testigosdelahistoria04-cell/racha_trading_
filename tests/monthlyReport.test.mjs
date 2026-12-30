import test from "node:test";
import assert from "node:assert/strict";
import { calculateTradingAnalytics } from "../src/lib/tradingAnalytics.ts";
import {
  buildMonthlyReportPdfFileName,
  buildMonthlyReport,
  formatGeneratedAtBogota,
} from "../src/lib/monthlyReport.ts";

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

const ASSETS = [XAUUSD, UK100];

let sequence = 0;
function trade(symbol, fecha, resultadoR, overrides = {}) {
  sequence += 1;
  const asset = symbol === "UK100" ? UK100 : XAUUSD;
  return {
    id: `report-trade-${String(sequence).padStart(4, "0")}`,
    system_id: asset.system_id,
    asset_id: asset.id,
    fecha_operativa: fecha,
    resultado_r: resultadoR,
    rr_planificado: asset.rr_objetivo,
    created_at: `${fecha}T12:00:${String(sequence % 60).padStart(2, "0")}.000Z`,
    asset: { id: asset.id, simbolo: asset.simbolo, orden_intradia: asset.orden_intradia },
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
    max_total_dd_pct: 10,
    tipo_dd_total: "estatico",
    ...overrides,
  };
}

const NOW = "2026-12-25T15:32:00.000Z";

function build(trades, { overrides = {}, monthKey = "2026-12", now = NOW } = {}) {
  const pf = portfolio(overrides);
  const analytics = calculateTradingAnalytics({
    trades,
    portfolio: pf,
    assets: ASSETS,
    now,
  });
  const report = buildMonthlyReport({
    analytics,
    trades,
    portfolio: pf,
    monthKey,
    now,
  });
  return { analytics, pf, report };
}

function approx(actual, expected, epsilon = 1e-9, message = "") {
  assert.equal(typeof actual, "number", `Se esperaba un número. ${message}`);
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `${message ? message + ": " : ""}${actual} no es ≈ ${expected} (dif ${Math.abs(actual - expected)})`,
  );
}

function cellFor(report, date) {
  return report.weeks.flat().find((cell) => cell?.date === date) ?? null;
}

function decemberFixture() {
  return [
    trade("XAUUSD", "2026-11-30", 1),
    trade("XAUUSD", "2026-12-01", 2),
    trade("UK100", "2026-12-01", -1),
    trade("XAUUSD", "2026-12-02", -2),
    trade("UK100", "2026-12-03", 0.5),
    trade("XAUUSD", "2026-12-04", 0),
    trade("XAUUSD", "2027-01-05", 1),
  ];
}

/* -------------------------------------------------------------------------- */
/*  Resumen del mes                                                           */
/* -------------------------------------------------------------------------- */

test("Reporte mensual: resumen, calendario y activos concilian con el motor", () => {
  const { analytics, report } = build(decemberFixture());

  assert.equal(report.accountName, "Cuenta Principal");
  assert.equal(report.monthKey, "2026-12");
  assert.equal(report.monthLabel, "Diciembre 2026");
  assert.equal(report.currency, "USD");
  assert.equal(report.capitalBase, 1000);
  assert.equal(report.riskPerOperation, 0.01);
  assert.equal(report.compounding, false);
  assert.equal(report.drawdownLimitPct, 10);
  assert.equal(report.drawdownType, "estatico");
  assert.equal(report.hasActivity, true);

  const { summary } = report;
  assert.equal(summary.tradingDays, 4);
  assert.equal(summary.trades, 5);
  approx(summary.totalR, -0.5);
  approx(summary.totalUsd, -5);
  assert.equal(summary.wins, 2);
  assert.equal(summary.losses, 2);
  assert.equal(summary.breakEven, 1);
  approx(summary.winRatePct, 40);
  approx(summary.expectancyR, -0.1);
  approx(summary.grossProfitR, 2.5);
  approx(summary.grossLossR, 3);
  approx(summary.profitFactor, 2.5 / 3);
  assert.equal(summary.positiveDays, 2);
  assert.equal(summary.negativeDays, 1);
  assert.equal(summary.flatDays, 1);
  approx(summary.initialEquityUsd, 1010);
  approx(summary.finalEquityUsd, 1005);
  approx(summary.netReturnPct, (-5 / 1010) * 100);
  // returnPct usa la regla de /informes: con interés simple, capital base.
  approx(summary.returnPct, -0.5);

  // El R y el $ del mes coinciden con el desglose mensual de /analitica.
  const bucket = analytics.breakdowns.byMonth.find((item) => item.key === "2026-12");
  assert.ok(bucket);
  approx(bucket.totalR, summary.totalR);
  approx(bucket.totalUsd, summary.totalUsd);
  assert.equal(bucket.trades, summary.trades);
  assert.equal(bucket.days, summary.tradingDays);
  assert.equal(bucket.positiveDays, summary.positiveDays);
  assert.equal(bucket.negativeDays, summary.negativeDays);
  assert.equal(bucket.flatDays, summary.flatDays);

  // Días: solo fechas con operaciones y en orden ascendente.
  assert.deepEqual(
    report.days.map((day) => day.date),
    ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"],
  );
  assert.deepEqual(
    report.days.map((day) => day.sign),
    ["positive", "negative", "positive", "flat"],
  );
  approx(report.days[0].dailyR, 1);
  approx(report.days[0].dailyPnlUsd, 10);
  approx(report.days[2].dailyR, 0.5);
  approx(report.days[3].dailyR, 0);
  approx(
    report.days.reduce((sum, day) => sum + day.dailyR, 0),
    summary.totalR,
  );
  approx(
    report.days.reduce((sum, day) => sum + day.dailyPnlUsd, 0),
    summary.totalUsd,
  );
});

test("Reporte mensual: calendario de lunes a domingo con resultados por día", () => {
  const { report } = build(decemberFixture());

  // Diciembre 2026 empieza martes: 1 hueco inicial y 35 celdas (5 semanas).
  assert.equal(report.weeks.length, 5);
  assert.ok(report.weeks.every((week) => week.length === 7));
  assert.equal(report.weeks[0][0], null);
  assert.equal(report.weeks[0][1]?.date, "2026-12-01");
  assert.equal(report.weeks[4][3]?.date, "2026-12-31");
  assert.equal(report.weeks[4][4], null);

  const cells = report.weeks.flat().filter(Boolean);
  assert.equal(cells.length, 31);
  assert.ok(cells.every((cell) => cell.date.startsWith("2026-12-")));
  assert.equal(new Set(cells.map((cell) => cell.date)).size, 31);

  const first = cellFor(report, "2026-12-01");
  assert.ok(first.dayResult);
  assert.equal(first.day, 1);
  assert.equal(first.dayResult.trades, 2);
  approx(first.dayResult.dailyR, 1);
  approx(first.dayResult.dailyPnlUsd, 10);
  assert.equal(first.dayResult.sign, "positive");

  const flat = cellFor(report, "2026-12-04");
  assert.ok(flat.dayResult);
  assert.equal(flat.dayResult.sign, "flat");
  assert.equal(flat.dayResult.trades, 1);

  // Un día sin operaciones conserva su número y no inventa resultado.
  const noTrades = cellFor(report, "2026-12-05");
  assert.equal(noTrades.day, 5);
  assert.equal(noTrades.dayResult, null);

  // Un día del mes anterior no aparece dentro de la cuadrícula de diciembre.
  assert.equal(cellFor(report, "2026-11-30"), null);
});

test("Reporte mensual: desglose por activo suma trades, R y $ del mes", () => {
  const { report } = build(decemberFixture());

  assert.equal(report.assets.length, 2);
  assert.deepEqual(
    report.assets.map((asset) => asset.simbolo),
    ["XAUUSD", "UK100"],
  );

  const xau = report.assets.find((asset) => asset.simbolo === "XAUUSD");
  assert.ok(xau);
  assert.equal(xau.trades, 3);
  assert.equal(xau.wins, 1);
  assert.equal(xau.losses, 1);
  assert.equal(xau.breakEven, 1);
  approx(xau.winRatePct, 100 / 3);
  approx(xau.totalR, 0);
  approx(xau.totalUsd, 0);
  approx(xau.expectancyR, 0);

  const uk = report.assets.find((asset) => asset.simbolo === "UK100");
  assert.ok(uk);
  assert.equal(uk.trades, 2);
  assert.equal(uk.wins, 1);
  assert.equal(uk.losses, 1);
  assert.equal(uk.breakEven, 0);
  approx(uk.winRatePct, 50);
  approx(uk.totalR, -0.5);
  approx(uk.totalUsd, -5);
  approx(uk.expectancyR, -0.25);

  approx(
    report.assets.reduce((sum, asset) => sum + asset.trades, 0),
    report.summary.trades,
  );
  approx(
    report.assets.reduce((sum, asset) => sum + asset.totalR, 0),
    report.summary.totalR,
  );
  approx(
    report.assets.reduce((sum, asset) => sum + asset.totalUsd, 0),
    report.summary.totalUsd,
  );
});

/* -------------------------------------------------------------------------- */
/*  Drawdown máximo del mes                                                   */
/* -------------------------------------------------------------------------- */

test("Reporte mensual: drawdown máximo desde el pico del mes, en % y $", () => {
  const { report } = build([
    trade("XAUUSD", "2026-12-01", 2),
    trade("XAUUSD", "2026-12-02", -3),
    trade("XAUUSD", "2026-12-03", 1),
  ]);

  // Equity: 1000 → 1020 (pico) → 990 → 1000. Caída máxima = 30 $ desde 1020.
  approx(report.summary.maxDrawdownUsd, 30);
  approx(report.summary.maxDrawdownPct, (30 / 1020) * 100);
  approx(report.summary.initialEquityUsd, 1000);
  approx(report.summary.finalEquityUsd, 1000);
  approx(report.summary.netReturnPct, 0);
  approx(report.summary.returnPct, 0);
});

test("Reporte mensual: el drawdown del mes no arrastra picos de meses anteriores", () => {
  const { report } = build([
    trade("XAUUSD", "2026-11-10", 10),
    trade("XAUUSD", "2026-12-01", 1),
    trade("XAUUSD", "2026-12-02", -1),
  ]);

  // Noviembre deja equity 1100. Diciembre sube a 1110 y cae a 1100: la caída
  // del mes es 10 $ (0,90 % de 1110), no la distancia contra el capital base.
  approx(report.summary.initialEquityUsd, 1100);
  approx(report.summary.finalEquityUsd, 1100);
  approx(report.summary.maxDrawdownUsd, 10);
  approx(report.summary.maxDrawdownPct, (10 / 1110) * 100);
  approx(report.summary.totalUsd, 0);
});

/* -------------------------------------------------------------------------- */
/*  Interés compuesto y atribución por activo                                 */
/* -------------------------------------------------------------------------- */

test("Reporte mensual: interés compuesto reparte el PnL en $ por activo", () => {
  const { analytics, report } = build(
    [
      trade("XAUUSD", "2026-12-01", 1),
      trade("UK100", "2026-12-02", 1),
    ],
    { overrides: { interes_compuesto: true, max_total_dd_pct: null } },
  );

  // 1R = 1 % del equity: 10 $ el día 1; 1 % de 1010 $ = 10,10 $ el día 2.
  approx(report.summary.totalR, 2);
  approx(report.summary.totalUsd, 20.1);
  approx(report.summary.finalEquityUsd, 1020.1);
  approx(report.summary.initialEquityUsd, 1000);
  approx(report.summary.netReturnPct, 2.01);
  approx(report.summary.returnPct, 2.01);
  approx(analytics.daily.netProfitUsd, 20.1);
  assert.equal(report.compounding, true);
  assert.equal(report.drawdownLimitPct, null);

  const xau = report.assets.find((asset) => asset.simbolo === "XAUUSD");
  const uk = report.assets.find((asset) => asset.simbolo === "UK100");
  assert.ok(xau && uk);
  approx(xau.totalUsd, 10);
  approx(uk.totalUsd, 10.1);
  approx(xau.totalUsd + uk.totalUsd, report.summary.totalUsd);
  approx(report.summary.maxDrawdownUsd, 0);
  approx(report.summary.maxDrawdownPct, 0);
});

test("Reporte mensual: returnPct compuesto usa el equity con el que abre el mes", () => {
  const { report } = build(
    [
      trade("XAUUSD", "2026-11-30", -1),
      trade("XAUUSD", "2026-12-01", 1),
    ],
    { overrides: { interes_compuesto: true, riesgo_por_operacion: 0.1, max_total_dd_pct: null } },
  );
  // Noviembre deja el equity en 900. Diciembre arriesga 900 × 10 % = 90 $.
  approx(report.summary.initialEquityUsd, 900);
  approx(report.summary.totalUsd, 90);
  approx(report.summary.returnPct, 10);
});

/* -------------------------------------------------------------------------- */
/*  Fecha de generación en Bogotá                                             */
/* -------------------------------------------------------------------------- */

test("Reporte mensual: fecha de generación en Bogotá, incluso cruzando medianoche UTC", () => {
  const { report } = build(decemberFixture());

  assert.equal(report.generatedAtBogota.timeZone, "America/Bogota");
  assert.equal(report.generatedAtBogota.date, "2026-12-25");
  assert.equal(report.generatedAtBogota.time, "10:32:00");
  assert.equal(report.generatedAtBogota.hour, 10);
  assert.equal(report.generatedAtBogota.minute, 32);
  assert.equal(
    report.generatedLabel,
    "25 de diciembre de 2026 · 10:32 (Bogotá, UTC−5)",
  );
  assert.equal(report.generatedLabel, formatGeneratedAtBogota(report.generatedAtBogota));

  // 02:30 UTC del 26 son las 21:30 del 25 en Bogotá (UTC−5).
  const late = build(decemberFixture(), {
    now: "2026-12-26T02:30:00.000Z",
  }).report;
  assert.equal(late.generatedAtBogota.date, "2026-12-25");
  assert.equal(late.generatedAtBogota.hour, 21);
  assert.equal(late.generatedAtBogota.minute, 30);
  assert.equal(
    late.generatedLabel,
    "25 de diciembre de 2026 · 21:30 (Bogotá, UTC−5)",
  );

  // Cambio de año en Bogotá: 2027-01-01 03:00 UTC son las 22:00 del 31 dic.
  const newYear = build(decemberFixture(), {
    now: "2027-01-01T03:00:00.000Z",
  }).report;
  assert.equal(newYear.generatedAtBogota.date, "2026-12-31");
  assert.equal(newYear.generatedAtBogota.year, 2026);
  assert.equal(newYear.generatedAtBogota.month, 12);
  assert.equal(newYear.generatedLabel, "31 de diciembre de 2026 · 22:00 (Bogotá, UTC−5)");
});

/* -------------------------------------------------------------------------- */
/*  Mes vacío, filtros y validación                                           */
/* -------------------------------------------------------------------------- */

test("Reporte mensual: un mes sin operaciones es un reporte válido en ceros", () => {
  const trades = [trade("XAUUSD", "2026-11-10", 2)];
  const empty = build(trades, { monthKey: "2026-12" }).report;

  assert.equal(empty.hasActivity, false);
  assert.equal(empty.monthLabel, "Diciembre 2026");
  assert.equal(empty.summary.tradingDays, 0);
  assert.equal(empty.summary.trades, 0);
  assert.equal(empty.summary.totalR, 0);
  assert.equal(empty.summary.totalUsd, 0);
  assert.equal(empty.summary.winRatePct, null);
  assert.equal(empty.summary.expectancyR, null);
  assert.equal(empty.summary.profitFactor, null);
  assert.equal(empty.summary.maxDrawdownPct, null);
  assert.equal(empty.summary.maxDrawdownUsd, 0);
  assert.equal(empty.summary.positiveDays, 0);
  assert.equal(empty.summary.negativeDays, 0);
  assert.equal(empty.summary.flatDays, 0);
  assert.equal(empty.summary.netReturnPct, null);
  // Sin operaciones en diciembre, el equity de entrada es el de cierre.
  approx(empty.summary.initialEquityUsd, 1020);
  approx(empty.summary.finalEquityUsd, 1020);

  assert.deepEqual(empty.days, []);
  assert.deepEqual(empty.assets, []);
  assert.equal(empty.weeks.length, 5);
  const cells = empty.weeks.flat().filter(Boolean);
  assert.equal(cells.length, 31);
  assert.ok(cells.every((cell) => cell.dayResult === null));

  // Un mes anterior al inicio de la cuenta también devuelve ceros y el capital base.
  const before = build(trades, { monthKey: "2026-10", now: "2026-12-25T15:32:00.000Z" }).report;
  assert.equal(before.hasActivity, false);
  approx(before.summary.initialEquityUsd, 1000);
  approx(before.summary.finalEquityUsd, 1000);
  assert.equal(before.weeks.length, 5);
});

test("Reporte mensual: ignora pares inactivos aunque se cuelen en las operaciones", () => {
  const clean = build(decemberFixture()).report;
  const dirtyTrades = [
    ...decemberFixture(),
    trade("XAUUSD", "2026-12-07", 50, {
      asset_id: 999,
      system_id: "sys-inactivo",
      asset: { id: 999, simbolo: "NOEXISTE", orden_intradia: 9 },
    }),
    trade("XAUUSD", "no-es-fecha", 25),
  ];
  const dirty = build(dirtyTrades).report;

  assert.equal(dirty.summary.trades, clean.summary.trades);
  approx(dirty.summary.totalR, clean.summary.totalR);
  approx(dirty.summary.totalUsd, clean.summary.totalUsd);
  assert.deepEqual(
    dirty.assets.map((asset) => asset.simbolo),
    clean.assets.map((asset) => asset.simbolo),
  );
  assert.equal(cellFor(dirty, "2026-12-07")?.dayResult, null);
});

test("Reporte mensual: nombre vacío cae a «Cuenta» y mes inválido lanza error", () => {
  const { report } = build(decemberFixture(), { overrides: { nombre: "   " } });
  assert.equal(report.accountName, "Cuenta");
  assert.equal(report.pdfFileName, "Racha_Cuenta_Diciembre_2026.pdf");

  assert.throws(
    () => build(decemberFixture(), { monthKey: "2026-13" }),
    RangeError,
  );
  assert.throws(
    () => build(decemberFixture(), { monthKey: "2026-1" }),
    RangeError,
  );
  assert.throws(() => build(decemberFixture(), { monthKey: "diciembre" }), RangeError);
});

test("Reporte mensual: nombre de archivo PDF descriptivo, limpio y seguro", () => {
  assert.equal(
    buildMonthlyReportPdfFileName("Axi Select 25x", "2026-12"),
    "Racha_Axi_Select_25x_Diciembre_2026.pdf",
  );
  assert.equal(
    buildMonthlyReportPdfFileName("Cuenta Principal", "2026-11"),
    "Racha_Cuenta_Principal_Noviembre_2026.pdf",
  );

  const { report } = build(decemberFixture());
  assert.equal(report.pdfFileName, "Racha_Cuenta_Principal_Diciembre_2026.pdf");

  // Espacios → guion bajo; caracteres inválidos para archivos → separador;
  // acentos normalizados; extensión .pdf única.
  const dirty = buildMonthlyReportPdfFileName(
    'Cuenta / Demo: "A" *?<>|\\ Ñandú',
    "2026-01",
  );
  assert.equal(dirty, "Racha_Cuenta_Demo_A_Nandu_Enero_2026.pdf");
  assert.ok(!/[<>:"/\\|?*\u0000-\u001f]/.test(dirty));
  assert.equal(dirty.endsWith(".pdf"), true);
  assert.equal(dirty.indexOf(".pdf"), dirty.length - 4);

  // Nombre vacío cae a «Cuenta»; mes inválido lanza RangeError.
  assert.equal(
    buildMonthlyReportPdfFileName("   ", "2026-02"),
    "Racha_Cuenta_Febrero_2026.pdf",
  );
  assert.throws(() => buildMonthlyReportPdfFileName("Cuenta", "2026-13"), RangeError);
  assert.throws(() => buildMonthlyReportPdfFileName("Cuenta", "febrero"), RangeError);
});
