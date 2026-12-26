import test from "node:test";
import assert from "node:assert/strict";
import {
  COP_TRM_API_URL,
  DEFAULT_COP_CURRENCY_SETTINGS,
  DEFAULT_COP_TRM,
  convertUsdToCop,
  fetchLiveUsdCopRate,
  formatCop,
  formatCopEquivalent,
  formatCopTrmLabel,
  formatCopUpdatedAt,
  formatUsdToCop,
  isValidCopTrm,
  normalizeCopCurrencySettings,
  normalizeCopTrm,
  parseCopCurrencySettings,
  resolveCopConversion,
  serializeCopCurrencySettings,
} from "../src/lib/currencyCop.ts";
import { buildPerformanceReport } from "../src/lib/performanceReport.ts";
import { buildMonthlyReport } from "../src/lib/monthlyReport.ts";
import { calculateTradingAnalytics } from "../src/lib/tradingAnalytics.ts";

/* -------------------------------------------------------------------------- */
/*  Formato de pesos colombianos                                              */
/* -------------------------------------------------------------------------- */

test("COP: formato limpio sin decimales, miles con punto y negativo antes del símbolo", () => {
  assert.equal(formatCop(1_250_000), "$1.250.000 COP");
  assert.equal(formatCop(-450_000), "-$450.000 COP");
  assert.equal(formatCop(3_850), "$3.850 COP");
  assert.equal(formatCop(999), "$999 COP");
  assert.equal(formatCop(0), "$0 COP");
  assert.equal(formatCop(-0.4), "$0 COP");
  assert.equal(formatCop(1_234_567.6), "$1.234.568 COP");
  assert.equal(formatCop(Number.NaN), "$0 COP");
  assert.equal(formatCop(Number.POSITIVE_INFINITY), "$0 COP");
});

test("COP: etiquetas de TRM y fecha de última actualización", () => {
  assert.equal(formatCopTrmLabel(3850), "TRM: $3.850 COP");
  assert.equal(formatCopUpdatedAt(null), "Sin actualizar (valor inicial)");
  assert.equal(formatCopUpdatedAt("no-es-fecha"), "Sin actualizar (valor inicial)");
  assert.match(formatCopUpdatedAt("2026-12-26T20:15:00.000Z"), /2026/);
});

/* -------------------------------------------------------------------------- */
/*  Conversión USD → COP                                                      */
/* -------------------------------------------------------------------------- */

test("COP: convierte USD a COP redondeando al peso y conserva el signo", () => {
  assert.equal(convertUsdToCop(1000, 3850), 3_850_000);
  assert.equal(convertUsdToCop(1250.5, 3850), 4_814_425);
  assert.equal(convertUsdToCop(-250, 3850), -962_500);
  assert.equal(convertUsdToCop(1, 3850.5), 3851);
  assert.equal(convertUsdToCop(10, 0), 0);
  assert.equal(convertUsdToCop(10, Number.NaN), 0);
  assert.equal(convertUsdToCop(Number.NaN, 3850), 0);

  assert.equal(formatUsdToCop(1000, 3850), "$3.850.000 COP");
  assert.equal(formatCopEquivalent(1250.5, 3850), "≈ $4.814.425 COP");
  assert.equal(formatCopEquivalent(0, 3850), "≈ $0 COP");
  assert.equal(formatCopEquivalent(-10, 3850), "≈ -$38.500 COP");
});

test("COP: preferencia por defecto activa, TRM 3.850 y parseo seguro de localStorage", () => {
  assert.deepEqual(DEFAULT_COP_CURRENCY_SETTINGS, {
    enabled: true,
    trm: 3850,
    updatedAt: null,
  });
  assert.equal(DEFAULT_COP_TRM, 3850);
  assert.deepEqual(parseCopCurrencySettings(null), DEFAULT_COP_CURRENCY_SETTINGS);
  assert.deepEqual(parseCopCurrencySettings("no es json"), DEFAULT_COP_CURRENCY_SETTINGS);

  const parsed = parseCopCurrencySettings(
    JSON.stringify({
      enabled: false,
      trm: 4123.456,
      updatedAt: "2026-12-26T15:00:00.000Z",
    }),
  );
  assert.equal(parsed.enabled, false);
  assert.equal(parsed.trm, 4123.46);
  assert.equal(parsed.updatedAt, "2026-12-26T15:00:00.000Z");

  const repaired = normalizeCopCurrencySettings({
    enabled: "false",
    trm: -5,
    updatedAt: "fecha-invalida",
  });
  assert.equal(repaired.enabled, true);
  assert.equal(repaired.trm, 3850);
  assert.equal(repaired.updatedAt, null);

  assert.equal(isValidCopTrm(3850), true);
  assert.equal(isValidCopTrm(0), false);
  assert.equal(isValidCopTrm("abc"), false);
  assert.equal(normalizeCopTrm("4.100,50"), 4100.5);
  assert.equal(normalizeCopTrm("", 4000), 4000);

  const roundTrip = parseCopCurrencySettings(serializeCopCurrencySettings(parsed));
  assert.deepEqual(roundTrip, parsed);
});

test("COP: solo aplica a cuentas USD con la conversión activa y una TRM válida", () => {
  assert.deepEqual(resolveCopConversion({ enabled: true, trm: 3850 }, "USD"), {
    enabled: true,
    trm: 3850,
  });
  assert.deepEqual(resolveCopConversion({ enabled: true, trm: 4000 }, "usd"), {
    enabled: true,
    trm: 4000,
  });
  assert.equal(resolveCopConversion({ enabled: false, trm: 3850 }, "USD"), null);
  assert.equal(resolveCopConversion({ enabled: true, trm: 0 }, "USD"), null);
  assert.equal(resolveCopConversion({ enabled: true, trm: 3850 }, "EUR"), null);
  assert.equal(resolveCopConversion(null, "USD"), null);
});

/* -------------------------------------------------------------------------- */
/*  Consulta de la TRM en línea                                               */
/* -------------------------------------------------------------------------- */

test("TRM en línea: lee rates.COP de la API pública y redondea a dos decimales", async () => {
  let captured = null;
  const rate = await fetchLiveUsdCopRate({
    timeoutMs: 250,
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return {
        ok: true,
        json: async () => ({ result: "success", rates: { COP: 4123.456 } }),
      };
    },
  });
  assert.equal(rate, 4123.46);
  assert.equal(captured.url, COP_TRM_API_URL);
  assert.match(captured.url, /open\.er-api\.com/);
  assert.ok(captured.init.signal, "debe usar AbortController con timeout");
});

test("TRM en línea: falla en silencio sin conexión, con error HTTP o respuesta inválida", async () => {
  const offline = await fetchLiveUsdCopRate({
    timeoutMs: 100,
    fetchImpl: async () => {
      throw new Error("sin conexión");
    },
  });
  assert.equal(offline, null);

  const httpError = await fetchLiveUsdCopRate({
    timeoutMs: 100,
    fetchImpl: async () => ({ ok: false, json: async () => ({}) }),
  });
  assert.equal(httpError, null);

  const missingRate = await fetchLiveUsdCopRate({
    timeoutMs: 100,
    fetchImpl: async () => ({ ok: true, json: async () => ({ rates: {} }) }),
  });
  assert.equal(missingRate, null);

  const invalidRate = await fetchLiveUsdCopRate({
    timeoutMs: 100,
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ rates: { COP: "no-numero" } }),
    }),
  });
  assert.equal(invalidRate, null);
});

test("TRM en línea: el timeout corto devuelve null sin lanzar", async () => {
  const startedAt = Date.now();
  const rate = await fetchLiveUsdCopRate({
    timeoutMs: 30,
    fetchImpl: () => new Promise(() => {}),
  });
  assert.equal(rate, null);
  assert.ok(Date.now() - startedAt < 1500);
});

/* -------------------------------------------------------------------------- */
/*  Integración con Informes e infografía: Axi Select y Prop Firm             */
/* -------------------------------------------------------------------------- */

let tradeSequence = 0;

function reportTrade(id, date, resultR, asset = { id: 1, simbolo: "XAUUSD", orden_intradia: 1 }) {
  tradeSequence += 1;
  return {
    id,
    asset_id: asset.id,
    fecha_operativa: date,
    resultado_r: resultR,
    rr_planificado: 1,
    created_at: `${date}T12:00:${String(tradeSequence % 60).padStart(2, "0")}.000Z`,
    sesion: "Única",
    asset: {
      id: asset.id,
      simbolo: asset.simbolo,
      orden_intradia: asset.orden_intradia,
    },
  };
}

const AXI_ASSET = {
  id: 1,
  simbolo: "XAUUSD",
  rr_objetivo: 2,
  desplazamiento_dia: 0,
  orden_intradia: 1,
  sesion: "Única",
  activo_en_simulacion: true,
};

const AXI_PORTFOLIO = {
  nombre: "Cuenta Axi Select",
  capital_base: 1000,
  riesgo_por_operacion: 0.01,
  interes_compuesto: false,
  moneda: "USD",
  es_axi_select: true,
  axi_fase: "Acceleration",
  axi_multiplicador: 25,
  axi_profit_share: 0.5,
};

const PROP_PORTFOLIO = {
  nombre: "Cuenta Prop Firm",
  capital_base: 100000,
  riesgo_por_operacion: 0.01,
  interes_compuesto: false,
  moneda: "USD",
  es_prop_firm: true,
  prop_fases: 2,
  prop_fase_actual: 3,
  prop_objetivo_f1_pct: 8,
  prop_objetivo_f2_pct: 5,
  prop_dias_minimos: 3,
  prop_dd_diario_pct: 5,
  prop_dd_total_pct: 10,
  prop_dd_tipo: "static",
  prop_profit_split: 0.8,
  prop_frecuencia_pago: "biweekly",
  prop_fee_monto: 500,
  prop_riesgo_evaluacion_pct: null,
  prop_riesgo_fondeada_pct: null,
  fecha_inicio: null,
  prop_fecha_inicio_etapa: null,
};

function performanceReport(trade, portfolio) {
  return buildPerformanceReport({
    trades: [trade],
    portfolio,
    period: "daily",
    anchorDate: trade.fecha_operativa,
    now: `${trade.fecha_operativa}T20:00:00.000Z`,
  });
}

test("Informe Axi Select: la ganancia neta retirable se convierte a COP con la TRM", () => {
  const report = performanceReport(
    reportTrade("axi-cop-1", "2026-12-03", 1),
    AXI_PORTFOLIO,
  );
  assert.ok(report.axiSelect);
  assert.equal(report.summary.totalUsd, 10);
  assert.equal(report.axiSelect.gananciaNetaRetirable, 125);
  assert.equal(
    formatCopEquivalent(report.axiSelect.gananciaNetaRetirable, 4000),
    "≈ $500.000 COP",
  );
  // El resultado neto del período también tiene su equivalente en COP.
  assert.equal(formatCopEquivalent(report.summary.totalUsd, 4000), "≈ $40.000 COP");
});

test("Informe Prop Firm: la ganancia neta retirable fondeada se convierte a COP", () => {
  const report = performanceReport(
    reportTrade("prop-cop-1", "2026-12-25", 1),
    PROP_PORTFOLIO,
  );
  assert.ok(report.propFirm);
  assert.equal(report.summary.totalUsd, 1000);
  assert.equal(report.propFirm.netWithdrawableUsd, 800);
  assert.equal(
    formatCopEquivalent(report.propFirm.netWithdrawableUsd, 4000),
    "≈ $3.200.000 COP",
  );
  assert.equal(formatCopEquivalent(report.summary.totalUsd, 4000), "≈ $4.000.000 COP");
});

test("Reporte Ejecutivo mensual: 1R, Total $ y retiros Axi Select / Prop Firm en COP", () => {
  const now = "2026-12-26T15:00:00.000Z";
  const axiTrade = reportTrade("monthly-axi-cop", "2026-12-03", 1, AXI_ASSET);
  const axiAnalytics = calculateTradingAnalytics({
    trades: [axiTrade],
    portfolio: AXI_PORTFOLIO,
    assets: [AXI_ASSET],
    now,
  });
  const axiMonthly = buildMonthlyReport({
    analytics: axiAnalytics,
    trades: [axiTrade],
    portfolio: AXI_PORTFOLIO,
    monthKey: "2026-12",
    now,
  });
  assert.ok(axiMonthly.axiSelect);
  assert.equal(axiMonthly.summary.totalUsd, 10);
  assert.equal(axiMonthly.summary.oneRUsd, 10);
  assert.equal(axiMonthly.propFirm, null);
  assert.equal(
    formatCopEquivalent(axiMonthly.axiSelect.gananciaNetaRetirable, 4000),
    "≈ $500.000 COP",
  );
  assert.equal(formatCopEquivalent(axiMonthly.summary.oneRUsd, 4000), "≈ $40.000 COP");

  const propTrade = reportTrade("monthly-prop-cop", "2026-12-25", 1, AXI_ASSET);
  const propAnalytics = calculateTradingAnalytics({
    trades: [propTrade],
    portfolio: PROP_PORTFOLIO,
    assets: [AXI_ASSET],
    now,
  });
  const propMonthly = buildMonthlyReport({
    analytics: propAnalytics,
    trades: [propTrade],
    portfolio: PROP_PORTFOLIO,
    monthKey: "2026-12",
    now,
  });
  assert.ok(propMonthly.propFirm);
  assert.equal(propMonthly.summary.totalUsd, 1000);
  assert.equal(propMonthly.summary.oneRUsd, 1000);
  assert.equal(propMonthly.propFirm.netWithdrawableUsd, 800);
  assert.equal(
    formatCopEquivalent(propMonthly.propFirm.netWithdrawableUsd, 4000),
    "≈ $3.200.000 COP",
  );
  assert.equal(formatCopEquivalent(propMonthly.summary.totalUsd, 4000), "≈ $4.000.000 COP");
  assert.equal(formatCopEquivalent(propMonthly.summary.oneRUsd, 4000), "≈ $4.000.000 COP");
});

test("Reporte mensual Prop Firm: arrastre de pérdidas y quiebre latched en el retirable", () => {
  const now = "2026-12-26T15:00:00.000Z";

  // El ciclo viene de −1R en noviembre: el retirable de diciembre usa el
  // acumulado (+1R) y no solo la ganancia del mes (+2R).
  const lossBefore = reportTrade("prop-cop-nov-loss", "2026-11-30", -1, AXI_ASSET);
  const gainDecember = reportTrade("prop-cop-dec-gain", "2026-12-01", 2, AXI_ASSET);
  const carryTrades = [lossBefore, gainDecember];
  const carryAnalytics = calculateTradingAnalytics({
    trades: carryTrades,
    portfolio: PROP_PORTFOLIO,
    assets: [AXI_ASSET],
    now,
  });
  const carryReport = buildMonthlyReport({
    analytics: carryAnalytics,
    trades: carryTrades,
    portfolio: PROP_PORTFOLIO,
    monthKey: "2026-12",
    now,
  });
  assert.equal(carryReport.summary.totalUsd, 2000);
  assert.ok(carryReport.propFirm);
  assert.equal(carryReport.propFirm.cyclePnlUsd, 1000);
  assert.equal(carryReport.propFirm.netWithdrawableUsd, 800);
  assert.equal(carryReport.propFirm.breached, false);

  // Un quiebre de límites en el ciclo queda latched aunque después se recupere.
  const breach = reportTrade("prop-cop-breach", "2026-12-10", -11, AXI_ASSET);
  const recovery = reportTrade("prop-cop-recovery", "2026-12-11", 15, AXI_ASSET);
  const breachTrades = [breach, recovery];
  const breachAnalytics = calculateTradingAnalytics({
    trades: breachTrades,
    portfolio: PROP_PORTFOLIO,
    assets: [AXI_ASSET],
    now,
  });
  const breachReport = buildMonthlyReport({
    analytics: breachAnalytics,
    trades: breachTrades,
    portfolio: PROP_PORTFOLIO,
    monthKey: "2026-12",
    now,
  });
  assert.ok(breachReport.propFirm);
  assert.equal(breachReport.propFirm.cyclePnlUsd, 4000);
  assert.equal(breachReport.propFirm.breached, true);
  assert.equal(breachReport.propFirm.netWithdrawableUsd, 0);
  assert.equal(
    formatCopEquivalent(breachReport.propFirm.netWithdrawableUsd, 4000),
    "≈ $0 COP",
  );
});
