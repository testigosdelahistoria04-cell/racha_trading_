import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PROP_FIRM_ACCOUNT_COLUMNS,
  PROP_FIRM_ACCOUNT_DEFAULTS,
  PROP_FIRM_ACCOUNT_PRESETS,
  buildPropFirmAccountDraft,
  buildPropFirmLiveProgress,
  buildPropFirmReportSummary,
  findPropFirmAccountPreset,
  resolveEffectivePortfolioStartDate,
  normalizePropFirmAccountFields,
  propFirmBadgeLabel,
  propFirmEffectiveRiskFraction,
  propFirmEffectiveRiskPct,
  propFirmObjectivePct,
  propFirmRiskPctForStage,
  propFirmStageOptions,
  reconcilePropFirmStage,
  resolvePropFirmAccountSettings,
} from "../src/lib/propFirmAccount.ts";
import { DEFAULT_PROP_FIRM_CONFIG } from "../src/lib/propFirmSimulator.ts";
import { buildPerformanceReport } from "../src/lib/performanceReport.ts";
import { calculateTradingAnalytics } from "../src/lib/tradingAnalytics.ts";

/* -------------------------------------------------------------------------- */
/*  Fixtures                                                                  */
/* -------------------------------------------------------------------------- */

const BASE_PORTFOLIO = {
  riesgo_por_operacion: 0.01,
  es_prop_firm: true,
  prop_fases: 2,
  prop_fase_actual: 1,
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
};

function portfolio(overrides = {}) {
  return { ...BASE_PORTFOLIO, ...overrides };
}

function snapshot({
  capital = 100000,
  equity = 103200,
  dayStart = 102000,
  peak = equity,
  dailyMaxDdPct = 1.5,
  asOfDate = "2026-12-26",
  dates = ["2026-12-23", "2026-12-24", "2026-12-26", "2026-12-28"],
} = {}) {
  return {
    meta: { capitalBase: capital, currency: "USD" },
    daily: { series: dates.map((date) => ({ date })) },
    accountHealth: {
      asOfDate,
      currentEquityUsd: equity,
      daily: {
        startEquityUsd: dayStart,
        currentEquityUsd: equity,
        maxDrawdownPct: dailyMaxDdPct,
      },
      total: { peakEquityUsd: peak },
    },
  };
}

function approx(actual, expected, epsilon = 1e-7, message = "") {
  assert.equal(typeof actual, "number", message || "se esperaba un número");
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `${message ? `${message}: ` : ""}${actual} no es ≈ ${expected}`,
  );
}

/* -------------------------------------------------------------------------- */
/*  Campos, defaults y normalización                                         */
/* -------------------------------------------------------------------------- */

test("Prop Firm cuentas: defaults alineados con el esquema SQL", () => {
  assert.deepEqual(normalizePropFirmAccountFields(null), PROP_FIRM_ACCOUNT_DEFAULTS);
  assert.deepEqual(normalizePropFirmAccountFields({}), PROP_FIRM_ACCOUNT_DEFAULTS);
  assert.equal(PROP_FIRM_ACCOUNT_DEFAULTS.es_prop_firm, false);
  assert.equal(PROP_FIRM_ACCOUNT_DEFAULTS.prop_fases, 2);
  assert.equal(PROP_FIRM_ACCOUNT_DEFAULTS.prop_fase_actual, 1);
  assert.equal(PROP_FIRM_ACCOUNT_DEFAULTS.prop_objetivo_f1_pct, 8);
  assert.equal(PROP_FIRM_ACCOUNT_DEFAULTS.prop_objetivo_f2_pct, 5);
  assert.equal(PROP_FIRM_ACCOUNT_DEFAULTS.prop_dias_minimos, 3);
  assert.equal(PROP_FIRM_ACCOUNT_DEFAULTS.prop_dd_diario_pct, 5);
  assert.equal(PROP_FIRM_ACCOUNT_DEFAULTS.prop_dd_total_pct, 10);
  assert.equal(PROP_FIRM_ACCOUNT_DEFAULTS.prop_dd_tipo, "static");
  assert.equal(PROP_FIRM_ACCOUNT_DEFAULTS.prop_profit_split, 0.8);
  assert.equal(PROP_FIRM_ACCOUNT_DEFAULTS.prop_frecuencia_pago, "biweekly");
  assert.equal(PROP_FIRM_ACCOUNT_DEFAULTS.prop_fee_monto, 0);
  assert.equal(PROP_FIRM_ACCOUNT_DEFAULTS.prop_riesgo_evaluacion_pct, null);
  assert.equal(PROP_FIRM_ACCOUNT_DEFAULTS.prop_riesgo_fondeada_pct, null);
  assert.equal(PROP_FIRM_ACCOUNT_DEFAULTS.prop_fecha_inicio_etapa, null);
  assert.equal(PROP_FIRM_ACCOUNT_COLUMNS.length, 15);
  assert.ok(PROP_FIRM_ACCOUNT_COLUMNS.includes("prop_riesgo_evaluacion_pct"));
  assert.ok(PROP_FIRM_ACCOUNT_COLUMNS.includes("prop_riesgo_fondeada_pct"));
  assert.ok(PROP_FIRM_ACCOUNT_COLUMNS.includes("prop_fecha_inicio_etapa"));
});

test("Prop Firm cuentas: normaliza strings numéricos y valores inválidos de PostgREST", () => {
  const parsed = normalizePropFirmAccountFields({
    es_prop_firm: "t",
    prop_fases: "1",
    prop_fase_actual: "3",
    prop_objetivo_f1_pct: "9.50",
    prop_objetivo_f2_pct: "4.25",
    prop_dias_minimos: "5.9",
    prop_dd_diario_pct: "3.75",
    prop_dd_total_pct: "7.5",
    prop_dd_tipo: "trailing",
    prop_profit_split: "0.85",
    prop_frecuencia_pago: "monthly",
    prop_fee_monto: "499.99",
    prop_riesgo_evaluacion_pct: "1.500",
    prop_riesgo_fondeada_pct: "0.75",
    prop_fecha_inicio_etapa: "2026-12-10",
  });
  assert.deepEqual(parsed, {
    es_prop_firm: true,
    prop_fases: 1,
    prop_fase_actual: 3,
    prop_objetivo_f1_pct: 9.5,
    prop_objetivo_f2_pct: 4.25,
    prop_dias_minimos: 5,
    prop_dd_diario_pct: 3.75,
    prop_dd_total_pct: 7.5,
    prop_dd_tipo: "trailing",
    prop_profit_split: 0.85,
    prop_frecuencia_pago: "monthly",
    prop_fee_monto: 499.99,
    prop_riesgo_evaluacion_pct: 1.5,
    prop_riesgo_fondeada_pct: 0.75,
    prop_fecha_inicio_etapa: "2026-12-10",
  });

  const coerced = normalizePropFirmAccountFields({
    prop_fases: 9,
    prop_fase_actual: 7,
    prop_fase_actual_typo: 2,
    prop_objetivo_f1_pct: 0,
    prop_objetivo_f2_pct: -3,
    prop_dias_minimos: -5,
    prop_dd_diario_pct: 0,
    prop_dd_total_pct: -1,
    prop_dd_tipo: "fixed",
    prop_profit_split: 2,
    prop_frecuencia_pago: "weekly",
    prop_fee_monto: -10,
    prop_riesgo_evaluacion_pct: 0,
    prop_riesgo_fondeada_pct: 101,
  });
  assert.equal(coerced.prop_fases, 2);
  assert.equal(coerced.prop_fase_actual, 1);
  assert.equal(coerced.prop_objetivo_f1_pct, 8);
  assert.equal(coerced.prop_objetivo_f2_pct, 5);
  assert.equal(coerced.prop_dias_minimos, 0);
  assert.equal(coerced.prop_dd_diario_pct, 5);
  assert.equal(coerced.prop_dd_total_pct, 10);
  assert.equal(coerced.prop_dd_tipo, "static");
  assert.equal(coerced.prop_profit_split, 1);
  assert.equal(coerced.prop_frecuencia_pago, "biweekly");
  assert.equal(coerced.prop_fee_monto, 0);
  assert.equal(coerced.prop_riesgo_evaluacion_pct, null);
  assert.equal(coerced.prop_riesgo_fondeada_pct, null);
  assert.equal(coerced.prop_fecha_inicio_etapa, null);
  assert.equal(
    normalizePropFirmAccountFields({ prop_fecha_inicio_etapa: "2026-02-30" })
      .prop_fecha_inicio_etapa,
    null,
  );
  assert.equal(
    normalizePropFirmAccountFields({ prop_fecha_inicio_etapa: " 2026-12-10 " })
      .prop_fecha_inicio_etapa,
    "2026-12-10",
  );
  // null, vacío o texto no numérico = usar el riesgo general de la cuenta.
  assert.equal(
    normalizePropFirmAccountFields({ prop_riesgo_evaluacion_pct: "" })
      .prop_riesgo_evaluacion_pct,
    null,
  );
  assert.equal(
    normalizePropFirmAccountFields({ prop_riesgo_fondeada_pct: "abc" })
      .prop_riesgo_fondeada_pct,
    null,
  );

  // Coherencia de etapa: directo a fondeada → Fondeada; una fase no admite Fase 2.
  assert.equal(
    normalizePropFirmAccountFields({ es_prop_firm: true, prop_fases: 0, prop_fase_actual: 1 })
      .prop_fase_actual,
    3,
  );
  assert.equal(
    normalizePropFirmAccountFields({ es_prop_firm: true, prop_fases: 1, prop_fase_actual: 2 })
      .prop_fase_actual,
    1,
  );
});

test("Prop Firm cuentas: settings con nombres de dominio", () => {
  const settings = resolvePropFirmAccountSettings({
    es_prop_firm: true,
    prop_fases: 2,
    prop_fase_actual: 2,
    prop_objetivo_f1_pct: 10,
    prop_objetivo_f2_pct: 5,
    prop_dias_minimos: 4,
    prop_dd_diario_pct: 4.5,
    prop_dd_total_pct: 8,
    prop_dd_tipo: "trailing",
    prop_profit_split: 0.85,
    prop_frecuencia_pago: "ondemand",
    prop_fee_monto: 600,
    riesgo_por_operacion: 0.0125,
    prop_riesgo_evaluacion_pct: 1.5,
    prop_riesgo_fondeada_pct: 0.75,
  });
  assert.deepEqual(settings, {
    activa: true,
    fases: 2,
    faseActual: 2,
    objetivoF1Pct: 10,
    objetivoF2Pct: 5,
    diasMinimos: 4,
    ddDiarioPct: 4.5,
    ddTotalPct: 8,
    ddTipo: "trailing",
    profitSplit: 0.85,
    frecuenciaPago: "ondemand",
    feeMonto: 600,
    riesgoEvaluacionPct: 1.5,
    riesgoFondeadaPct: 0.75,
    riesgoBasePct: 1.25,
  });
  assert.equal(resolvePropFirmAccountSettings({}).activa, false);
});

/* -------------------------------------------------------------------------- */
/*  Presets, etapas e insignias                                              */
/* -------------------------------------------------------------------------- */

test("Prop Firm cuentas: presets rápidos y etapas válidas", () => {
  assert.equal(PROP_FIRM_ACCOUNT_PRESETS.length, 4);
  assert.deepEqual(
    PROP_FIRM_ACCOUNT_PRESETS.map((preset) => `${preset.name} · ${preset.targetLabel}`),
    [
      "Estándar 2 Fases · 8%/5%",
      "Clásico · 10%/5%",
      "1 Fase · 10% Trailing",
      "Fondeada Directa · Sin evaluación",
    ],
  );

  const standard = findPropFirmAccountPreset("estandar-2fases");
  assert.equal(standard.values.prop_fases, 2);
  assert.equal(standard.values.prop_fase_actual, 1);
  assert.equal(standard.values.prop_objetivo_f1_pct, 8);
  assert.equal(standard.values.prop_objetivo_f2_pct, 5);
  assert.equal(standard.values.prop_dd_diario_pct, 4);
  assert.equal(standard.values.prop_dd_total_pct, 8);
  assert.equal(standard.values.prop_dd_tipo, "static");
  assert.equal(standard.values.prop_profit_split, 0.8);
  assert.equal(standard.values.prop_riesgo_evaluacion_pct, 1.5);
  assert.equal(standard.values.prop_riesgo_fondeada_pct, 0.75);

  const classic = findPropFirmAccountPreset("clasico-10-5");
  assert.equal(classic.values.prop_objetivo_f1_pct, 10);
  assert.equal(classic.values.prop_objetivo_f2_pct, 5);
  assert.equal(classic.values.prop_dd_diario_pct, 5);
  assert.equal(classic.values.prop_dd_total_pct, 10);
  assert.equal(classic.values.prop_frecuencia_pago, "monthly");

  const onePhase = findPropFirmAccountPreset("una-fase-trailing");
  assert.equal(onePhase.values.prop_fases, 1);
  assert.equal(onePhase.values.prop_objetivo_f1_pct, 10);
  assert.equal(onePhase.values.prop_dd_total_pct, 10);
  assert.equal(onePhase.values.prop_dd_tipo, "trailing");

  const direct = findPropFirmAccountPreset("fondeada-directa");
  assert.equal(direct.values.prop_fases, 0);
  assert.equal(direct.values.prop_fase_actual, 3);
  assert.equal(findPropFirmAccountPreset("no-existe"), null);

  assert.deepEqual(propFirmStageOptions(0), [3]);
  assert.deepEqual(propFirmStageOptions(1), [1, 3]);
  assert.deepEqual(propFirmStageOptions(2), [1, 2, 3]);
  assert.equal(reconcilePropFirmStage(0, 1), 3);
  assert.equal(reconcilePropFirmStage(1, 2), 1);
  assert.equal(reconcilePropFirmStage(1, 3), 3);
  assert.equal(reconcilePropFirmStage(2, 2), 2);
  assert.equal(reconcilePropFirmStage(2, 3), 3);
});

test("Prop Firm cuentas: insignia con riesgo por etapa, objetivo actual y fallback al riesgo general", () => {
  assert.equal(
    propFirmBadgeLabel(resolvePropFirmAccountSettings(portfolio())),
    "Prop Firm · Fase 1 (8% obj · Riesgo 1%)",
  );
  assert.equal(
    propFirmBadgeLabel(resolvePropFirmAccountSettings(portfolio({ prop_fase_actual: 2 }))),
    "Prop Firm · Fase 2 (5% obj · Riesgo 1%)",
  );
  assert.equal(
    propFirmBadgeLabel(resolvePropFirmAccountSettings(portfolio({ prop_fase_actual: 3 }))),
    "Prop Firm · Fondeada · 80% Split · Riesgo 1%",
  );
  assert.equal(propFirmBadgeLabel(resolvePropFirmAccountSettings({ es_prop_firm: false })), "");

  // Riesgo específico de cada etapa: 1,5 % en evaluación y 0,75 % ya fondeada.
  const specific = resolvePropFirmAccountSettings(
    portfolio({
      prop_riesgo_evaluacion_pct: 1.5,
      prop_riesgo_fondeada_pct: 0.75,
    }),
  );
  assert.equal(propFirmRiskPctForStage(specific, 1), 1.5);
  assert.equal(propFirmRiskPctForStage(specific, 2), 1.5);
  assert.equal(propFirmRiskPctForStage(specific, 3), 0.75);
  assert.equal(propFirmEffectiveRiskPct(specific), 1.5);
  assert.equal(
    propFirmBadgeLabel(specific),
    "Prop Firm · Fase 1 (8% obj · Riesgo 1,5%)",
  );
  assert.equal(
    propFirmBadgeLabel(specific, 2),
    "Prop Firm · Fase 1 (8% obj · Riesgo 2%)",
  );
  const fundedSpecific = resolvePropFirmAccountSettings(
    portfolio({
      prop_fase_actual: 3,
      prop_riesgo_evaluacion_pct: 1.5,
      prop_riesgo_fondeada_pct: 0.75,
    }),
  );
  assert.equal(
    propFirmBadgeLabel(fundedSpecific),
    "Prop Firm · Fondeada · 80% Split · Riesgo 0,75%",
  );
  assert.equal(propFirmEffectiveRiskPct(fundedSpecific), 0.75);
  assert.equal(propFirmEffectiveRiskFraction(portfolio({ prop_fase_actual: 3 })), 0.01);
  assert.equal(
    propFirmEffectiveRiskFraction(
      portfolio({
        prop_fase_actual: 3,
        prop_riesgo_fondeada_pct: 0.75,
      }),
    ),
    0.0075,
  );
  assert.equal(propFirmEffectiveRiskFraction({ es_prop_firm: false }), null);

  // Sin riesgo específico (null) se usa riesgo_por_operacion convertido a %.
  const fallback = resolvePropFirmAccountSettings(
    portfolio({ riesgo_por_operacion: 0.0125, prop_fase_actual: 3 }),
  );
  assert.equal(propFirmEffectiveRiskPct(fallback), 1.25);
  assert.equal(
    propFirmBadgeLabel(fallback),
    "Prop Firm · Fondeada · 80% Split · Riesgo 1,25%",
  );
  assert.equal(
    propFirmRiskPctForStage(
      resolvePropFirmAccountSettings(
        portfolio({ prop_riesgo_evaluacion_pct: 2, prop_riesgo_fondeada_pct: null }),
      ),
      3,
    ),
    1,
  );

  assert.equal(propFirmObjectivePct(resolvePropFirmAccountSettings(portfolio())), 8);
  assert.equal(
    propFirmObjectivePct(resolvePropFirmAccountSettings(portfolio({ prop_fase_actual: 2 }))),
    5,
  );
  assert.equal(
    propFirmObjectivePct(resolvePropFirmAccountSettings(portfolio({ prop_fase_actual: 3 }))),
    null,
  );
});

/* -------------------------------------------------------------------------- */
/*  Seguimiento en vivo                                                      */
/* -------------------------------------------------------------------------- */

test("Prop Firm en vivo: Fase 1 → 40% del objetivo, días mínimos y DD restantes exactos", () => {
  const progress = buildPropFirmLiveProgress(
    portfolio(),
    snapshot({ dates: ["2026-12-23", "2026-12-24", "2026-12-28"] }),
  );
  assert.ok(progress);
  assert.equal(progress.stage, 1);
  assert.equal(progress.isFunded, false);
  assert.equal(progress.badgeLabel, "Prop Firm · Fase 1 (8% obj · Riesgo 1%)");
  assert.equal(progress.riskPct, 1);
  assert.equal(progress.capitalBase, 100000);
  assert.equal(progress.currentEquityUsd, 103200);
  assert.equal(progress.profitUsd, 3200);
  approx(progress.profitPct, 3.2);
  assert.equal(progress.targetPct, 8);
  assert.equal(progress.targetUsd, 8000);
  approx(progress.progressRawPct, 40);
  approx(progress.progressPct, 40);
  // El 2026-12-28 es futuro respecto a asOfDate: no cuenta como día operativo.
  assert.equal(progress.tradingDays, 2);
  assert.equal(progress.minTradingDays, 3);
  assert.equal(progress.daysMet, false);
  assert.equal(progress.netWithdrawableUsd, null);

  assert.equal(progress.dailyDd.limitPct, 5);
  assert.equal(progress.dailyDd.referenceEquityUsd, 102000);
  assert.equal(progress.dailyDd.limitUsd, 5100);
  assert.equal(progress.dailyDd.limitEquityUsd, 96900);
  assert.equal(progress.dailyDd.remainingUsd, 6300);
  assert.equal(progress.dailyDd.remainingPctOfLimit, 100);
  assert.equal(progress.dailyDd.drawdownPct, 1.5);
  assert.equal(progress.dailyDd.breached, false);

  assert.equal(progress.totalDd.limitPct, 10);
  assert.equal(progress.totalDd.referenceEquityUsd, 100000);
  assert.equal(progress.totalDd.limitUsd, 10000);
  assert.equal(progress.totalDd.limitEquityUsd, 90000);
  assert.equal(progress.totalDd.remainingUsd, 13200);
  assert.equal(progress.totalDd.remainingPctOfLimit, 100);
  assert.equal(progress.totalDd.drawdownPct, 0);
  assert.equal(progress.totalDd.breached, false);

  assert.equal(buildPropFirmLiveProgress({ ...portfolio(), es_prop_firm: false }, snapshot()), null);
});

test("Prop Firm en vivo: riesgo propio de la etapa y override del simulador en vivo en la insignia", () => {
  const withRisk = portfolio({
    prop_riesgo_evaluacion_pct: 1.5,
    prop_riesgo_fondeada_pct: 0.75,
  });
  const evaluation = buildPropFirmLiveProgress(withRisk, snapshot());
  assert.ok(evaluation);
  assert.equal(evaluation.riskPct, 1.5);
  assert.equal(evaluation.badgeLabel, "Prop Firm · Fase 1 (8% obj · Riesgo 1,5%)");

  const live = buildPropFirmLiveProgress(withRisk, snapshot(), { riskPct: 2.25 });
  assert.ok(live);
  assert.equal(live.riskPct, 2.25);
  assert.equal(live.badgeLabel, "Prop Firm · Fase 1 (8% obj · Riesgo 2,25%)");

  const fundedPortfolio = { ...withRisk, prop_fase_actual: 3 };
  const funded = buildPropFirmLiveProgress(fundedPortfolio, snapshot());
  assert.ok(funded);
  assert.equal(funded.riskPct, 0.75);
  assert.equal(funded.badgeLabel, "Prop Firm · Fondeada · 80% Split · Riesgo 0,75%");

  const fundedLive = buildPropFirmLiveProgress(fundedPortfolio, snapshot(), { riskPct: 1 });
  assert.ok(fundedLive);
  assert.equal(fundedLive.badgeLabel, "Prop Firm · Fondeada · 80% Split · Riesgo 1%");
});

test("Prop Firm en vivo: Fase 2 usa su objetivo y una etapa en pérdida no progresa", () => {
  const phase2 = buildPropFirmLiveProgress(
    portfolio({ prop_fase_actual: 2 }),
    snapshot({ dates: ["2026-12-23", "2026-12-24", "2026-12-26"] }),
  );
  assert.ok(phase2);
  assert.equal(phase2.badgeLabel, "Prop Firm · Fase 2 (5% obj · Riesgo 1%)");
  assert.equal(phase2.targetPct, 5);
  assert.equal(phase2.targetUsd, 5000);
  approx(phase2.progressRawPct, 64);
  approx(phase2.progressPct, 64);
  assert.equal(phase2.tradingDays, 3);
  assert.equal(phase2.daysMet, true);

  const losing = buildPropFirmLiveProgress(
    portfolio(),
    snapshot({ equity: 96000, dayStart: 98000, peak: 100000, dailyMaxDdPct: 2 }),
  );
  assert.ok(losing);
  assert.equal(losing.profitUsd, -4000);
  approx(losing.profitPct, -4);
  approx(losing.progressRawPct, -50);
  assert.equal(losing.progressPct, 0);
  // Diario: 5% sobre 98.000 = 4.900; piso 93.100; equity 96.000 → quedan 2.900.
  assert.equal(losing.dailyDd.limitUsd, 4900);
  assert.equal(losing.dailyDd.limitEquityUsd, 93100);
  assert.equal(losing.dailyDd.remainingUsd, 2900);
  approx(losing.dailyDd.remainingPctOfLimit, (2900 / 4900) * 100);
  assert.equal(losing.dailyDd.breached, false);
  // Total estático: 10% sobre 100.000 = 10.000; piso 90.000; quedan 6.000.
  assert.equal(losing.totalDd.referenceEquityUsd, 100000);
  assert.equal(losing.totalDd.remainingUsd, 6000);
  assert.equal(losing.totalDd.remainingPctOfLimit, 60);
  approx(losing.totalDd.drawdownPct, 4);
  assert.equal(losing.totalDd.breached, false);
});

test("Prop Firm en vivo: DD total estático vs trailing y límites tocados", () => {
  const staticProgress = buildPropFirmLiveProgress(
    portfolio({ prop_fase_actual: 2, prop_dd_tipo: "static" }),
    snapshot({ equity: 112000, dayStart: 112000, peak: 120000, dailyMaxDdPct: 0 }),
  );
  assert.ok(staticProgress);
  assert.equal(staticProgress.totalDd.referenceEquityUsd, 100000);
  assert.equal(staticProgress.totalDd.limitUsd, 10000);
  assert.equal(staticProgress.totalDd.limitEquityUsd, 90000);
  assert.equal(staticProgress.totalDd.remainingUsd, 22000);
  assert.equal(staticProgress.totalDd.remainingPctOfLimit, 100);

  const trailingProgress = buildPropFirmLiveProgress(
    portfolio({ prop_fase_actual: 2, prop_dd_tipo: "trailing" }),
    snapshot({ equity: 112000, dayStart: 112000, peak: 120000, dailyMaxDdPct: 0 }),
  );
  assert.ok(trailingProgress);
  assert.equal(trailingProgress.totalDd.referenceEquityUsd, 120000);
  assert.equal(trailingProgress.totalDd.limitUsd, 12000);
  assert.equal(trailingProgress.totalDd.limitEquityUsd, 108000);
  assert.equal(trailingProgress.totalDd.remainingUsd, 4000);
  approx(trailingProgress.totalDd.remainingPctOfLimit, (4000 / 12000) * 100);
  approx(trailingProgress.totalDd.drawdownPct, (8000 / 120000) * 100);
  assert.equal(trailingProgress.totalDd.breached, false);

  const trailedOut = buildPropFirmLiveProgress(
    portfolio({ prop_fase_actual: 2, prop_dd_tipo: "trailing" }),
    snapshot({ equity: 108000, dayStart: 108000, peak: 120000, dailyMaxDdPct: 0 }),
  );
  assert.ok(trailedOut);
  assert.equal(trailedOut.totalDd.remainingUsd, 0);
  assert.equal(trailedOut.totalDd.breached, true);
  approx(trailedOut.totalDd.drawdownPct, 10);

  const dailyOut = buildPropFirmLiveProgress(
    portfolio(),
    snapshot({ equity: 94000, dayStart: 100000, peak: 100000, dailyMaxDdPct: 6 }),
  );
  assert.ok(dailyOut);
  // Diario: 5% sobre 100.000 = 5.000; piso 95.000; equity 94.000 → 0 restante y tocado.
  assert.equal(dailyOut.dailyDd.limitUsd, 5000);
  assert.equal(dailyOut.dailyDd.remainingUsd, 0);
  assert.equal(dailyOut.dailyDd.breached, true);
  assert.equal(dailyOut.totalDd.breached, false);
  assert.equal(dailyOut.totalDd.remainingUsd, 4000);
});

test("Prop Firm en vivo: Fondeada muestra Ganancia Neta Retirable según Profit Split", () => {
  const funded = buildPropFirmLiveProgress(
    portfolio({ prop_fase_actual: 3 }),
    snapshot({ equity: 112000, dayStart: 112000, peak: 115000 }),
  );
  assert.ok(funded);
  assert.equal(funded.stage, 3);
  assert.equal(funded.isFunded, true);
  assert.equal(funded.badgeLabel, "Prop Firm · Fondeada · 80% Split · Riesgo 1%");
  assert.equal(funded.targetPct, null);
  assert.equal(funded.targetUsd, null);
  assert.equal(funded.progressPct, null);
  assert.equal(funded.progressRawPct, null);
  assert.equal(funded.profitUsd, 12000);
  approx(funded.netWithdrawableUsd, 9600);
  assert.equal(funded.daysMet, true);

  const halfSplit = buildPropFirmLiveProgress(
    portfolio({ prop_fase_actual: 3, prop_profit_split: 0.5 }),
    snapshot({ equity: 112000, dayStart: 112000, peak: 115000 }),
  );
  assert.ok(halfSplit);
  approx(halfSplit.netWithdrawableUsd, 6000);
  assert.equal(halfSplit.badgeLabel, "Prop Firm · Fondeada · 50% Split · Riesgo 1%");

  const negative = buildPropFirmLiveProgress(
    portfolio({ prop_fase_actual: 3 }),
    snapshot({ equity: 95000, dayStart: 95000, peak: 100000 }),
  );
  assert.ok(negative);
  assert.equal(negative.profitUsd, -5000);
  assert.equal(negative.netWithdrawableUsd, 0);
});

/* -------------------------------------------------------------------------- */
/*  De simulador /fondeo a cuenta real                                        */
/* -------------------------------------------------------------------------- */

test("Prop Firm: la configuración del simulador se proyecta a la cuenta real", () => {
  const draft = buildPropFirmAccountDraft(
    {
      ...DEFAULT_PROP_FIRM_CONFIG,
      capital: 50000,
      evaluationRiskPct: 1.25,
      fundedRiskPct: 0.6,
      compounding: false,
      phases: 2,
      phase1TargetPct: 8.25,
      phase2TargetPct: 5.1,
      phase1MinDays: 4,
      phase2MinDays: 6,
      maxDailyLossPct: 4.5,
      maxTotalLossPct: 9,
      totalDdType: "trailing",
      profitSplitPct: 85,
      payoutFrequency: "mensual",
      feeRefund: 600,
      startDate: "2025-03-01",
    },
    "  Mi Challenge  ",
  );
  assert.equal(draft.nombre, "Mi Challenge");
  assert.equal(draft.capital_base, 50000);
  assert.equal(draft.riesgo_por_operacion, 0.0125);
  assert.equal(draft.prop_riesgo_evaluacion_pct, 1.25);
  assert.equal(draft.prop_riesgo_fondeada_pct, 0.6);
  assert.equal(draft.interes_compuesto, false);
  assert.equal(draft.moneda, "USD");
  assert.equal(draft.max_daily_dd_pct, 4.5);
  assert.equal(draft.max_total_dd_pct, 9);
  assert.equal(draft.tipo_dd_total, "trailing");
  assert.equal(draft.fecha_inicio, "2025-03-01");
  assert.equal(draft.es_axi_select, false);
  assert.equal(draft.axi_fase, null);
  assert.equal(draft.axi_multiplicador, 1);
  assert.equal(draft.axi_profit_share, 1);
  assert.equal(draft.es_prop_firm, true);
  assert.equal(draft.prop_fases, 2);
  assert.equal(draft.prop_fase_actual, 1);
  assert.equal(draft.prop_objetivo_f1_pct, 8.25);
  assert.equal(draft.prop_objetivo_f2_pct, 5.1);
  // El esquema guarda un solo mínimo: con dos fases se usa el más exigente.
  assert.equal(draft.prop_dias_minimos, 6);
  assert.equal(draft.prop_dd_diario_pct, 4.5);
  assert.equal(draft.prop_dd_total_pct, 9);
  assert.equal(draft.prop_dd_tipo, "trailing");
  assert.equal(draft.prop_profit_split, 0.85);
  assert.equal(draft.prop_frecuencia_pago, "monthly");
  assert.equal(draft.prop_fee_monto, 600);
});

test("Prop Firm: directo a fondeada, una fase, frecuencia a demanda y nombre saneado", () => {
  const direct = buildPropFirmAccountDraft(
    {
      ...DEFAULT_PROP_FIRM_CONFIG,
      phases: 0,
      phase1MinDays: 5,
      phase2MinDays: 7,
      payoutFrequency: "a-demanda",
      feeRefund: 0,
      startDate: null,
    },
    "Directa",
  );
  assert.equal(direct.prop_fases, 0);
  assert.equal(direct.prop_fase_actual, 3);
  assert.equal(direct.prop_dias_minimos, 0);
  assert.equal(direct.prop_frecuencia_pago, "ondemand");
  assert.equal(direct.fecha_inicio, null);
  assert.equal(direct.prop_fee_monto, 0);
  assert.equal(direct.prop_riesgo_evaluacion_pct, 1.5);
  assert.equal(direct.prop_riesgo_fondeada_pct, 0.75);

  const onePhase = buildPropFirmAccountDraft(
    { ...DEFAULT_PROP_FIRM_CONFIG, phases: 1, phase1MinDays: 3, phase2MinDays: 9 },
    "Una fase",
  );
  assert.equal(onePhase.prop_fases, 1);
  assert.equal(onePhase.prop_fase_actual, 1);
  assert.equal(onePhase.prop_dias_minimos, 3);
  assert.equal(onePhase.prop_frecuencia_pago, "biweekly");

  const onePhaseWithStage2 = buildPropFirmAccountDraft(
    { ...DEFAULT_PROP_FIRM_CONFIG, phases: 1, phase1MinDays: 3, phase2MinDays: 3 },
    "x".repeat(120),
  );
  assert.equal(onePhaseWithStage2.nombre.length, 80);
  assert.equal(buildPropFirmAccountDraft(DEFAULT_PROP_FIRM_CONFIG, "   ").nombre, "Cuenta de Fondeo CFD");
});

/* -------------------------------------------------------------------------- */
/*  Informes                                                                  */
/* -------------------------------------------------------------------------- */

test("Prop Firm informes: Ganancia Neta Retirable del período solo en etapa Fondeada", () => {
  const fundedSummary = buildPropFirmReportSummary(portfolio({ prop_fase_actual: 3 }), 2500);
  assert.ok(fundedSummary);
  assert.equal(fundedSummary.isFunded, true);
  assert.equal(fundedSummary.stageLabel, "Fondeada");
  assert.equal(fundedSummary.objectivePct, null);
  assert.equal(fundedSummary.profitSplit, 0.8);
  assert.equal(fundedSummary.pnlUsd, 2500);
  assert.equal(fundedSummary.netWithdrawableUsd, 2000);
  assert.equal(fundedSummary.badgeLabel, "Prop Firm · Fondeada · 80% Split · Riesgo 1%");
  assert.equal(fundedSummary.payoutFrequency, "biweekly");
  assert.equal(fundedSummary.feeMonto, 500);

  const lossSummary = buildPropFirmReportSummary(portfolio({ prop_fase_actual: 3 }), -500);
  assert.ok(lossSummary);
  assert.equal(lossSummary.netWithdrawableUsd, 0);
  const withFundedRisk = buildPropFirmReportSummary(
    portfolio({ prop_fase_actual: 3, prop_riesgo_fondeada_pct: 0.75 }),
    2500,
  );
  assert.ok(withFundedRisk);
  assert.equal(withFundedRisk.netWithdrawableUsd, 2000);
  assert.equal(
    withFundedRisk.badgeLabel,
    "Prop Firm · Fondeada · 80% Split · Riesgo 0,75%",
  );
  assert.equal(buildPropFirmReportSummary(portfolio({ prop_fase_actual: 2 }), 2500), null);
  assert.equal(
    buildPropFirmReportSummary({ ...portfolio({ prop_fase_actual: 3 }), es_prop_firm: false }, 2500),
    null,
  );
});

test("Prop Firm informes: el informe de rendimiento incluye propFirm cuando está fondeada", () => {
  const trade = {
    id: "prop-report-1",
    system_asset_id: 1,
    fecha_operativa: "2026-12-25",
    resultado_r: 1,
    created_at: "2026-12-25T12:00:00.000Z",
    sesion: "Noche",
    asset: { simbolo: "XAUUSD", orden_intradia: 1 },
  };
  const basePortfolio = {
    nombre: "Challenge real",
    capital_base: 100000,
    riesgo_por_operacion: 0.01,
    interes_compuesto: false,
    moneda: "USD",
  };
  const report = buildPerformanceReport({
    trades: [trade],
    portfolio: { ...basePortfolio, ...portfolio({ prop_fase_actual: 3 }) },
    period: "daily",
    anchorDate: "2026-12-25",
    now: "2026-12-25T15:00:00.000Z",
  });
  assert.equal(report.summary.totalUsd, 1000);
  assert.ok(report.propFirm);
  assert.equal(report.propFirm.netWithdrawableUsd, 800);
  assert.equal(report.propFirm.profitSplit, 0.8);
  assert.equal(report.propFirm.badgeLabel, "Prop Firm · Fondeada · 80% Split · Riesgo 1%");

  const evaluation = buildPerformanceReport({
    trades: [trade],
    portfolio: { ...basePortfolio, ...portfolio({ prop_fase_actual: 1 }) },
    period: "daily",
    anchorDate: "2026-12-25",
    now: "2026-12-25T15:00:00.000Z",
  });
  assert.equal(evaluation.propFirm, null);
});

/* -------------------------------------------------------------------------- */
/*  Etapa/ciclo vigente, drawdown latched y arrastre de pérdidas              */
/* -------------------------------------------------------------------------- */

const PROP_ASSET = {
  id: 1,
  simbolo: "XAUUSD",
  rr_objetivo: 1,
  desplazamiento_dia: 0,
  orden_intradia: 1,
  sesion: "Única",
};

function propTrade(id, date, resultR) {
  return {
    id,
    asset_id: PROP_ASSET.id,
    fecha_operativa: date,
    resultado_r: resultR,
    rr_planificado: 1,
    created_at: `${date}T12:00:00.000Z`,
    sesion: "Única",
    asset: { id: PROP_ASSET.id, simbolo: PROP_ASSET.simbolo, orden_intradia: 1 },
  };
}

const PROP_CYCLE_BASE = {
  nombre: "Challenge Prop",
  capital_base: 100000,
  interes_compuesto: false,
  moneda: "USD",
};

test("Prop Firm etapa: COALESCE(prop_fecha_inicio_etapa, fecha_inicio) manda en el ciclo", () => {
  assert.equal(
    resolveEffectivePortfolioStartDate({
      fecha_inicio: "2026-11-01",
      prop_fecha_inicio_etapa: "2026-12-20",
    }),
    "2026-12-20",
  );
  assert.equal(
    resolveEffectivePortfolioStartDate({
      fecha_inicio: "2026-11-01",
      prop_fecha_inicio_etapa: null,
    }),
    "2026-11-01",
  );
  assert.equal(
    resolveEffectivePortfolioStartDate({
      fecha_inicio: "2026-11-01",
      prop_fecha_inicio_etapa: "2026-02-30",
    }),
    "2026-11-01",
  );

  const progress = buildPropFirmLiveProgress(
    portfolio({
      fecha_inicio: "2026-11-01",
      prop_fecha_inicio_etapa: "2026-12-20",
    }),
    snapshot({
      dates: [
        "2026-12-01",
        "2026-12-19",
        "2026-12-20",
        "2026-12-24",
        "2026-12-26",
        "2026-12-28",
      ],
    }),
  );
  assert.ok(progress);
  assert.equal(progress.cycleStartDate, "2026-12-20");
  // Solo 20, 24 y 26 son de la etapa y no futuras respecto a asOfDate.
  assert.equal(progress.tradingDays, 3);
  assert.equal(progress.daysMet, true);
});

test("Prop Firm etapa: sin arrastrar trades de fases anteriores al calcular equity y retirable", () => {
  const livePortfolio = portfolio({
    ...PROP_CYCLE_BASE,
    riesgo_por_operacion: 0.01,
    prop_fase_actual: 3,
    fecha_inicio: "2026-12-01",
    prop_fecha_inicio_etapa: "2026-12-10",
    prop_dd_diario_pct: 5,
    prop_dd_total_pct: 10,
    prop_dd_tipo: "static",
    prop_profit_split: 0.8,
  });
  const analytics = calculateTradingAnalytics({
    trades: [
      propTrade("fase-1-gana", "2026-12-01", 50), // +50.000 $ de una fase anterior
      propTrade("fondeada-pierde", "2026-12-10", -2), // −2.000 $ del ciclo vigente
    ],
    // El motor también aplica COALESCE(prop_fecha_inicio_etapa, fecha_inicio).
    portfolio: livePortfolio,
    assets: [PROP_ASSET],
    now: "2026-12-11T15:00:00.000Z",
  });
  const progress = buildPropFirmLiveProgress(livePortfolio, analytics);
  assert.ok(progress);
  assert.equal(progress.currentEquityUsd, 98000);
  assert.equal(progress.profitUsd, -2000);
  assert.equal(progress.netWithdrawableUsd, 0);
  assert.equal(analytics.meta.includedTrades, 1);
  assert.equal(analytics.meta.excludedBeforeStartTrades, 1);
});

test("Prop Firm en vivo: breached queda latched aunque el equity se recupere después", () => {
  const livePortfolio = portfolio({
    ...PROP_CYCLE_BASE,
    riesgo_por_operacion: 0.01,
    prop_fase_actual: 3,
    fecha_inicio: "2026-12-10",
    prop_fecha_inicio_etapa: "2026-12-10",
    prop_dd_diario_pct: 5,
    prop_dd_total_pct: 10,
    prop_dd_tipo: "static",
    prop_profit_split: 0.8,
  });
  const analytics = calculateTradingAnalytics({
    trades: [
      propTrade("golpe-bajo-limite", "2026-12-10", -11), // 89.000 $: toca Daily y Max DD
      propTrade("recuperacion", "2026-12-11", 15), // 104.000 $: recupera el capital
    ],
    portfolio: livePortfolio,
    assets: [PROP_ASSET],
    now: "2026-12-11T15:00:00.000Z",
  });
  assert.equal(analytics.accountHealth.total.breached, false);
  assert.equal(analytics.accountHealth.daily.breached, false);
  const progress = buildPropFirmLiveProgress(livePortfolio, analytics);
  assert.ok(progress);
  assert.equal(progress.currentEquityUsd, 104000);
  assert.equal(progress.profitUsd, 4000);
  assert.equal(progress.dailyDd.breached, true);
  assert.equal(progress.totalDd.breached, true);
  assert.equal(progress.breached, true);
  // Cuenta quemada: no se estima retiro aunque el saldo supere el capital inicial.
  assert.equal(progress.netWithdrawableUsd, 0);
});

test("Prop Firm en vivo: el pico trailing anterior a la etapa no contamina el ciclo nuevo", () => {
  const staged = portfolio({
    ...PROP_CYCLE_BASE,
    riesgo_por_operacion: 0.01,
    prop_fase_actual: 3,
    fecha_inicio: "2026-12-01",
    prop_fecha_inicio_etapa: "2026-12-10",
    prop_dd_diario_pct: 5,
    prop_dd_total_pct: 10,
    prop_dd_tipo: "trailing",
  });
  const stagedSnapshot = snapshot({
    equity: 105000,
    dayStart: 105000,
    peak: 105000,
    dailyMaxDdPct: 0,
    asOfDate: "2026-12-12",
    dates: ["2026-12-12"],
  });
  stagedSnapshot.daily.series = [
    {
      date: "2026-12-05",
      startEquityUsd: 100000,
      endEquityUsd: 200000,
      highEquityUsd: 200000,
      lowEquityUsd: 100000,
    },
    {
      date: "2026-12-10",
      startEquityUsd: 100000,
      endEquityUsd: 105000,
      highEquityUsd: 105000,
      lowEquityUsd: 100000,
    },
  ];
  const progress = buildPropFirmLiveProgress(staged, stagedSnapshot);
  assert.ok(progress);
  assert.equal(progress.cycleStartDate, "2026-12-10");
  assert.equal(progress.totalDd.breached, false);
  assert.equal(progress.dailyDd.breached, false);
});

test("Prop Firm informes: el retirable arrastra pérdidas del ciclo y marca breached latched", () => {
  const reportPortfolio = {
    ...PROP_CYCLE_BASE,
    ...portfolio({
      prop_fase_actual: 3,
      prop_dd_diario_pct: 5,
      prop_dd_total_pct: 10,
      prop_dd_tipo: "static",
      prop_profit_split: 0.8,
    }),
    riesgo_por_operacion: 0.01,
    fecha_inicio: "2026-12-01",
    prop_fecha_inicio_etapa: "2026-12-10",
  };

  // Pérdida de una fase anterior (fuera de la etapa) + pérdida del ciclo + período ganador.
  const losingCycle = buildPerformanceReport({
    trades: [
      propTrade("fase-1", "2026-12-01", 10),
      propTrade("ciclo-pierde", "2026-12-10", -4),
      propTrade("periodo-gana", "2026-12-15", 2),
    ],
    portfolio: reportPortfolio,
    period: "daily",
    anchorDate: "2026-12-15",
    now: "2026-12-16T15:00:00.000Z",
  });
  assert.equal(losingCycle.summary.totalUsd, 2000);
  assert.ok(losingCycle.propFirm);
  assert.equal(losingCycle.propFirm.pnlUsd, 2000);
  assert.equal(losingCycle.propFirm.cyclePnlUsd, -2000);
  assert.equal(losingCycle.propFirm.cycleLossCarryUsd, 2000);
  assert.equal(losingCycle.propFirm.netWithdrawableUsd, 0);
  assert.equal(losingCycle.propFirm.breached, false);
  assert.equal(losingCycle.propFirm.cycleStartDate, "2026-12-10");

  // Recupera las pérdidas del ciclo: solo entonces hay ganancia retirable.
  const recoveredCycle = buildPerformanceReport({
    trades: [
      propTrade("ciclo-pierde", "2026-12-10", -4),
      propTrade("periodo-gana", "2026-12-15", 6),
    ],
    portfolio: reportPortfolio,
    period: "daily",
    anchorDate: "2026-12-15",
    now: "2026-12-16T15:00:00.000Z",
  });
  assert.ok(recoveredCycle.propFirm);
  assert.equal(recoveredCycle.propFirm.pnlUsd, 6000);
  assert.equal(recoveredCycle.propFirm.cyclePnlUsd, 2000);
  assert.equal(recoveredCycle.propFirm.cycleLossCarryUsd, 0);
  approx(recoveredCycle.propFirm.netWithdrawableUsd, 1600);

  // Toca el límite, recupera el capital y aun así queda quemada.
  const breachedCycle = buildPerformanceReport({
    trades: [
      propTrade("toca-limite", "2026-12-10", -11),
      propTrade("recupera", "2026-12-11", 15),
    ],
    portfolio: reportPortfolio,
    period: "daily",
    anchorDate: "2026-12-11",
    now: "2026-12-12T15:00:00.000Z",
  });
  assert.ok(breachedCycle.propFirm);
  assert.equal(breachedCycle.propFirm.pnlUsd, 15000);
  assert.equal(breachedCycle.propFirm.cyclePnlUsd, 4000);
  assert.equal(breachedCycle.propFirm.breached, true);
  assert.equal(breachedCycle.propFirm.netWithdrawableUsd, 0);

  // API directa: contexto previo o acumulado total del ciclo, y breached.
  const carried = buildPropFirmReportSummary(portfolio({ prop_fase_actual: 3 }), 2000, {
    priorCyclePnlUsd: -3000,
  });
  assert.ok(carried);
  assert.equal(carried.cyclePnlUsd, -1000);
  assert.equal(carried.netWithdrawableUsd, 0);
  const directBreach = buildPropFirmReportSummary(portfolio({ prop_fase_actual: 3 }), 2500, {
    cyclePnlUsd: 2500,
    breached: true,
  });
  assert.ok(directBreach);
  assert.equal(directBreach.breached, true);
  assert.equal(directBreach.netWithdrawableUsd, 0);
  const numericCarry = buildPropFirmReportSummary(
    portfolio({ prop_fase_actual: 3 }),
    2000,
    -3000,
  );
  assert.ok(numericCarry);
  assert.equal(numericCarry.cyclePnlUsd, -1000);
});

/* -------------------------------------------------------------------------- */
/*  SQL, columnas y UI                                                        */
/* -------------------------------------------------------------------------- */

test("SQL: schema y migración Prop Firm incluyen las 14 columnas (12 con default y 2 riesgos nullable)", () => {
  const schema = readFileSync(new URL("../schema_supabase.sql", import.meta.url), "utf8")
    .replace(/\s+/g, " ")
    .toLowerCase();
  const migrationRaw = readFileSync(
    new URL("../supabase/migration_prop_firm_accounts.sql", import.meta.url),
    "utf8",
  );
  const migration = migrationRaw.replace(/--[^\n]*/g, "").replace(/\s+/g, " ").toLowerCase();

  const columns = [
    ["es_prop_firm", "boolean not null default false"],
    ["prop_fases", "integer not null default 2"],
    ["prop_fase_actual", "integer not null default 1"],
    ["prop_objetivo_f1_pct", "numeric(6, 2) not null default 8.0"],
    ["prop_objetivo_f2_pct", "numeric(6, 2) not null default 5.0"],
    ["prop_dias_minimos", "integer not null default 3"],
    ["prop_dd_diario_pct", "numeric(6, 2) not null default 5.0"],
    ["prop_dd_total_pct", "numeric(6, 2) not null default 10.0"],
    ["prop_dd_tipo", "text not null default 'static'"],
    ["prop_profit_split", "numeric(5, 4) not null default 0.80"],
    ["prop_frecuencia_pago", "text not null default 'biweekly'"],
    ["prop_fee_monto", "numeric(12, 2) not null default 0"],
    ["prop_riesgo_evaluacion_pct", "numeric(6, 3)"],
    ["prop_riesgo_fondeada_pct", "numeric(6, 3)"],
  ];
  for (const [name, definition] of columns) {
    assert.ok(schema.includes(`${name} ${definition}`), `schema: ${name}`);
    assert.match(migration, new RegExp(`add column if not exists ${name}\\b`, "i"));
  }
  assert.equal((migration.match(/add column if not exists/g) ?? []).length, 14);

  // Los dos riesgos son nullable: null = usar riesgo_por_operacion.
  for (const name of ["prop_riesgo_evaluacion_pct", "prop_riesgo_fondeada_pct"]) {
    assert.doesNotMatch(schema, new RegExp(`${name} numeric\\(6, 3\\) not null`));
    assert.doesNotMatch(migration, new RegExp(`${name} numeric\\(6, 3\\) not null`));
    assert.match(migration, new RegExp(`add column if not exists ${name} numeric\\(6, 3\\)`));
    assert.ok(
      schema.includes(
        `check ( ${name} is null or (${name} > 0 and ${name} <= 100) )`,
      ),
      `schema: check de rango para ${name}`,
    );
  }

  assert.ok(schema.includes("check (prop_fases in (0, 1, 2))"));
  assert.ok(schema.includes("check (prop_fase_actual in (1, 2, 3))"));
  assert.ok(schema.includes("check (prop_dd_tipo in ('static', 'trailing'))"));
  assert.ok(schema.includes("check (prop_frecuencia_pago in ('biweekly', 'monthly', 'ondemand'))"));
  assert.ok(schema.includes("check (prop_profit_split >= 0 and prop_profit_split <= 1)"));
  assert.match(migration, /check \(prop_fases in \(0, 1, 2\)\)/);
  assert.match(migration, /check \(prop_fase_actual in \(1, 2, 3\)\)/);
  assert.match(migration, /check \(prop_dd_tipo in \('static', 'trailing'\)\)/);
  assert.match(migration, /check \(prop_frecuencia_pago in \('biweekly', 'monthly', 'ondemand'\)\)/);

  assert.match(migration, /begin;/);
  assert.match(migration, /notify pgrst, 'reload schema';/);
  assert.match(migration, /commit;/);
  assert.match(migrationRaw, /ADD COLUMN IF NOT EXISTS es_prop_firm/);
  // No destructiva: sin DROP/DELETE/TRUNCATE/UPDATE (ya sin comentarios).
  assert.doesNotMatch(migration, /\b(drop|delete|truncate|update)\b/);
  assert.equal((schema.match(/prop_dd_tipo/g) ?? []).length >= 2, true);
});

test("Prop Firm: proveedor y carga seleccionan las columnas nuevas y las normalizan", () => {
  const provider = readFileSync(
    new URL("../src/components/providers/WorkspaceProvider.tsx", import.meta.url),
    "utf8",
  );
  const serverData = readFileSync(new URL("../src/lib/data/workspace.ts", import.meta.url), "utf8");
  const columnsLine = provider.match(/const PORTFOLIO_COLUMNS =\s*\n?\s*"([^"]+)"/)?.[1] ?? "";
  const serverColumns = serverData.match(/const PORTFOLIO_COLUMNS =\s*\n?\s*"([^"]+)"/)?.[1] ?? "";
  for (const column of PROP_FIRM_ACCOUNT_COLUMNS) {
    assert.ok(columnsLine.split(", ").includes(column), `cliente: ${column}`);
    assert.ok(serverColumns.split(", ").includes(column), `servidor: ${column}`);
  }
  assert.match(provider, /normalizePropFirmAccountFields\(row\)/);
  assert.match(provider, /propFirmEffectiveRiskFraction/);
  assert.match(provider, /savedSimulationRiskFraction/);
  assert.match(provider, /defaultSimulationRiskFraction/);
  assert.match(provider, /prop_riesgo_evaluacion_pct/);
  assert.match(provider, /prop_riesgo_fondeada_pct/);
  // El riesgo en vivo de una cuenta Prop Firm se guarda en la columna de su etapa.
  assert.match(provider, /prop_riesgo_fondeada_pct: nextRiskPct/);
  assert.match(provider, /prop_riesgo_evaluacion_pct: nextRiskPct/);
  assert.match(serverData, /normalizePropFirmAccountFields\(row\)/);
  assert.match(provider, /migration_prop_firm_accounts\.sql/);
  const badgeSource = readFileSync(
    new URL("../src/components/prop-firm/PropFirmBadge.tsx", import.meta.url),
    "utf8",
  );
  assert.match(badgeSource, /export function PropFirmBadge/);
});

test("Prop Firm UI: tipos de cuenta, formulario editable y acción desde /fondeo", () => {
  const manager = readFileSync(
    new URL("../src/components/portfolios/PortfoliosManager.tsx", import.meta.url),
    "utf8",
  );
  const fields = readFileSync(
    new URL("../src/components/portfolios/PropFirmAccountFieldsSection.tsx", import.meta.url),
    "utf8",
  );
  const page = readFileSync(
    new URL("../src/components/funding/PropFirmPageView.tsx", import.meta.url),
    "utf8",
  );
  for (const marker of [
    "Tipo de cuenta",
    "Estándar / Personal",
    "Axi Select",
    "Cuenta de Fondeo",
    "PropFirmAccountFieldsSection",
    "applyPropFirmAccountPreset",
    "es_prop_firm: isProp",
    "prop_riesgo_evaluacion_pct",
    "prop_riesgo_fondeada_pct",
  ]) {
    assert.ok(manager.includes(marker), `manager: ${marker}`);
  }
  for (const marker of [
    "Presets rápidos",
    "Etapa actual",
    "Fases de evaluación",
    "Objetivo Fase 1 (%)",
    "Objetivo Fase 2 (%)",
    "Días mínimos de trading",
    "Tipo de DD total",
    "Daily DD (%)",
    "Max DD (%)",
    "Profit Split (%)",
    "Frecuencia de pago",
    "Fee pagado ($)",
    "onApplyPreset",
    "Riesgo por etapa",
    "Riesgo Evaluación (%)",
    "Riesgo Fondeada (%)",
    "Vacío = usar el riesgo general",
  ]) {
    assert.ok(fields.includes(marker), `campos: ${marker}`);
  }
  for (const marker of [
    "Guardar configuración como cuenta real",
    "SaveAccountPanel",
    "buildPropFirmAccountDraft",
    "createPortfolio(draft, pairs)",
    "setSavedAccountName",
    "riesgo de evaluación, riesgo de fondeada",
  ]) {
    assert.ok(page.includes(marker), `fondeo: ${marker}`);
  }

  const configurator = readFileSync(
    new URL("../src/components/funding/PropFirmConfigurator.tsx", import.meta.url),
    "utf8",
  );
  for (const marker of [
    "Doble riesgo: evaluación y cuenta fondeada",
    "Riesgo en Evaluación (%)",
    "Riesgo en Cuenta Fondeada (%)",
    "Presets rápidos de riesgo en Evaluación",
    "Presets rápidos de riesgo en Cuenta Fondeada",
    "evaluationRiskPct",
    "fundedRiskPct",
  ]) {
    assert.ok(configurator.includes(marker), `configurador: ${marker}`);
  }
  const results = readFileSync(
    new URL("../src/components/funding/PropFirmResults.tsx", import.meta.url),
    "utf8",
  );
  for (const marker of [
    "Riesgo evaluación",
    "Riesgo fondeada",
    "Matriz completa",
    "Varía evaluación",
    "Varía fondeada",
    "evaluationRiskPct",
    "fundedRiskPct",
  ]) {
    assert.ok(results.includes(marker), `buscador: ${marker}`);
  }
});

test("Prop Firm UI: Panel, selector e Informes muestran el seguimiento y retiro", () => {
  const dashboard = readFileSync(
    new URL("../src/components/dashboard/DashboardView.tsx", import.meta.url),
    "utf8",
  );
  const switcher = readFileSync(
    new URL("../src/components/dashboard/AccountSwitcher.tsx", import.meta.url),
    "utf8",
  );
  const card = readFileSync(
    new URL("../src/components/prop-firm/PropFirmSummaryCard.tsx", import.meta.url),
    "utf8",
  );
  const reports = readFileSync(
    new URL("../src/components/reports/ReportsPageView.tsx", import.meta.url),
    "utf8",
  );
  const performance = readFileSync(
    new URL("../src/lib/performanceReport.ts", import.meta.url),
    "utf8",
  );
  const infographic = readFileSync(
    new URL("../src/lib/reportInfographicCanvas.ts", import.meta.url),
    "utf8",
  );
  const infographicView = readFileSync(
    new URL("../src/components/reports/ReportInfographicCanvas.tsx", import.meta.url),
    "utf8",
  );

  assert.ok(dashboard.includes("PropFirmSummaryCard"));
  assert.ok(dashboard.includes("riskPct={simulationRiskFraction * 100}"));
  assert.ok(switcher.includes("PropFirmBadge"));
  for (const marker of [
    "DD diario restante",
    "DD total restante",
    "días mínimos",
    "completado",
    "Ganancia Neta Retirable",
    "Profit Split",
    "buildPropFirmLiveProgress",
  ]) {
    assert.ok(card.includes(marker), `tarjeta: ${marker}`);
  }
  assert.ok(reports.includes("report.propFirm"));
  assert.ok(reports.includes("Ganancia Neta Retirable"));
  assert.ok(reports.includes("PropFirmBadge"));
  assert.ok(performance.includes("propFirm: buildPropFirmReportSummary"));
  // El PNG (canvas 2D) también pinta la Ganancia Neta Retirable y el split.
  for (const marker of [
    "propFirmHero",
    "propFirmHeroRows",
    "GANANCIA NETA RETIRABLE (PROFIT SPLIT)",
    "PROFIT SPLIT",
    "FRECUENCIA DE PAGO",
    "report.propFirm.badgeLabel",
    "PNL DEL PERÍODO",
    "OBJETIVO / SPLIT",
    "ESTADO FASE",
    "NETO RETIRABLE",
  ]) {
    assert.ok(infographic.includes(marker), `infografía PNG: ${marker}`);
  }
  assert.ok(infographicView.includes("Ganancia neta retirable"));
  assert.ok(infographicView.includes("Profit Split"));
});

test("SQL etapa: columna nullable, migración idempotente e índice por system_asset_id sin colisión", () => {
  const schemaRaw = readFileSync(new URL("../schema_supabase.sql", import.meta.url), "utf8");
  const schema = schemaRaw.replace(/--[^\n]*/g, "").replace(/\s+/g, " ").toLowerCase();
  const migrationRaw = readFileSync(
    new URL("../supabase/migration_prop_firm_etapa.sql", import.meta.url),
    "utf8",
  );
  const migration = migrationRaw
    .replace(/--[^\n]*/g, "")
    .replace(/\s+/g, " ")
    .toLowerCase();

  assert.match(schema, /prop_fecha_inicio_etapa date\b/);
  assert.doesNotMatch(schema, /prop_fecha_inicio_etapa date[^,)]*not null/);
  assert.match(
    migration,
    /alter table public\.portfolios add column if not exists prop_fecha_inicio_etapa date\b/,
  );
  assert.doesNotMatch(migration, /prop_fecha_inicio_etapa date[^,)]*not null/);
  assert.match(migration, /create index if not exists trades_user_system_asset_id_fecha_idx on public\.trades \(user_id, system_asset_id, fecha_operativa\)/);
  assert.match(
    schema,
    /create index if not exists trades_user_system_asset_id_fecha_idx on public\.trades \(user_id, system_asset_id, fecha_operativa\)/,
  );
  // El índice histórico por asset_id conserva otro nombre y otras columnas.
  assert.match(
    schema,
    /create index if not exists trades_user_system_asset_fecha_idx on public\.trades \(user_id, system_id, asset_id, fecha_operativa desc\)/,
  );
  const indexNames = [...schema.matchAll(/create index if not exists (trades_[a-z0-9_]+)/g)].map(
    (match) => match[1],
  );
  assert.equal(new Set(indexNames).size, indexNames.length);

  assert.match(migration, /begin;/);
  assert.match(migration, /notify pgrst, 'reload schema';/);
  assert.match(migration, /commit;/);
  assert.match(migrationRaw, /ADD COLUMN IF NOT EXISTS prop_fecha_inicio_etapa/);
  assert.doesNotMatch(migration, /\b(drop|delete|truncate|update)\b/);

  // Reejecutable: no hay ALTER/CREATE sin IF NOT EXISTS.
  const alters = migration.match(/alter table[^;]+/g) ?? [];
  assert.ok(alters.length >= 1);
  assert.ok(alters.every((statement) => statement.includes("add column if not exists")));
  const creates = migration.match(/create index[^;]+/g) ?? [];
  assert.ok(creates.length >= 1);
  assert.ok(creates.every((statement) => statement.includes("if not exists")));
});

test("Prop Firm etapa UI: fecha de etapa, botón rápido y reinicio al cambiar de fase", () => {
  const manager = readFileSync(
    new URL("../src/components/portfolios/PortfoliosManager.tsx", import.meta.url),
    "utf8",
  );
  const fields = readFileSync(
    new URL("../src/components/portfolios/PropFirmAccountFieldsSection.tsx", import.meta.url),
    "utf8",
  );
  const provider = readFileSync(
    new URL("../src/components/providers/WorkspaceProvider.tsx", import.meta.url),
    "utf8",
  );
  const selection = readFileSync(
    new URL("../src/lib/portfolio/selection.ts", import.meta.url),
    "utf8",
  );
  for (const marker of [
    "Inicio de la etapa actual",
    "Reiniciar etapa / Registrar corte de retiro desde hoy",
    "prop_fecha_inicio_etapa",
    "getBogotaDateTime",
    "onChange(\"prop_fecha_inicio_etapa\"",
  ]) {
    assert.ok(fields.includes(marker), `campos etapa: ${marker}`);
  }
  for (const marker of [
    "prop_fecha_inicio_etapa",
    "propStageStart",
    "prop_fecha_inicio_etapa = today",
    "prop_fecha_inicio_etapa = getBogotaDateTime(new Date()).date",
    "prop_fecha_inicio_etapa: isProp ? propFields.prop_fecha_inicio_etapa : null",
  ]) {
    assert.ok(manager.includes(marker), `manager etapa: ${marker}`);
  }
  for (const marker of [
    "resolveEffectivePortfolioStartDate",
    "fecha_inicio: resolveEffectivePortfolioStartDate(activePortfolio)",
    "prop_fecha_inicio_etapa",
    "stageChanged",
    "prop_fecha_inicio_etapa: input.es_prop_firm",
    "migration_prop_firm_etapa.sql",
  ]) {
    assert.ok(provider.includes(marker), `provider etapa: ${marker}`);
  }
  assert.match(selection, /resolveEffectivePortfolioStartDate\(portfolio\)/);
  assert.match(selection, /isTradeIncludedByPortfolioStartDate\(trade, effectiveStart\)/);
});
