import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DEFAULT_PROP_FIRM_CONFIG,
  PAYOUT_INTERVAL_DAYS,
  PROP_FIRM_PRESETS,
  PROP_FIRM_EVALUATION_RISK_OPTIONS,
  PROP_FIRM_FUNDED_RISK_OPTIONS,
  PROP_FIRM_RISK_OPTIONS,
  addPropFirmDays,
  addPropFirmMonths,
  applyPropFirmPreset,
  comparePropFirmRisk,
  filterPropFirmTrades,
  findPropFirmPreset,
  isIsoDateString,
  propFirmOperatingDates,
  quarterStartDatesInRange,
  quarterStartOf,
  randomPropFirmOperatingDay,
  randomPropFirmStartDate,
  simulatePropFirm,
  sortPropFirmTrades,
  summarizePropFirmPayoutsByYear,
  validatePropFirmConfig,
} from "../src/lib/propFirmSimulator.ts";

function approx(actual, expected, epsilon = 1e-7, message = "") {
  assert.equal(typeof actual, "number", message);
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `${message ? `${message}: ` : ""}${actual} no es ≈ ${expected}`,
  );
}

let sequence = 0;

/** Trade mínimo compatible con `PropFirmTrade` de la Bitácora Maestra. */
function makeTrade(overrides = {}) {
  const { asset, ...rest } = overrides;
  sequence += 1;
  return {
    id: `t-${String(sequence).padStart(4, "0")}`,
    system_id: "sys-05",
    system_asset_id: 101,
    fecha_operativa: "2026-01-01",
    resultado_r: 1,
    created_at: "2026-01-01T10:00:00.000Z",
    es_demo: false,
    asset_id: 1,
    sesion: "Única",
    asset: { simbolo: "XAUUSD", orden_intradia: 1, ...(asset ?? {}) },
    ...rest,
  };
}

/** Configuración base sin drawdown efectivo (límites al 100%) y sin mínimo de días. */
function makeConfig(overrides = {}) {
  // `riskPct` es el nombre anterior al doble riesgo: si una prueba antigua lo
  // usa, se aplica el mismo riesgo en ambas etapas.
  const { riskPct, ...rest } = overrides;
  return {
    presetId: "personalizada",
    capital: 10_000,
    systemId: "sys-05",
    systemAssetIds: [101],
    evaluationRiskPct: riskPct ?? 1,
    fundedRiskPct: riskPct ?? 1,
    compounding: false,
    phases: 1,
    phase1TargetPct: 8,
    phase2TargetPct: 5,
    phase1MinDays: 0,
    phase2MinDays: 0,
    maxDailyLossPct: 100,
    maxTotalLossPct: 100,
    totalDdType: "estatico",
    profitSplitPct: 80,
    payoutFrequency: "quincenal",
    onDemandTargetPct: 5,
    feeRefund: 0,
    startDate: null,
    ...rest,
  };
}

function simulate(trades, overrides = {}) {
  return simulatePropFirm({ trades, config: makeConfig(overrides) });
}

const jan = (dayOfMonth) => `2026-01-${String(dayOfMonth).padStart(2, "0")}`;

/* -------------------------------------------------------------------------- */
/*  Presets, validación y utilidades de fecha                                */
/* -------------------------------------------------------------------------- */

test("presets: valores orientativos y edición total sin perder los datos de la cuenta", () => {
  assert.deepEqual(
    PROP_FIRM_PRESETS.map((preset) => [
      preset.id,
      preset.name,
      preset.rules.phases,
      preset.rules.phase1TargetPct,
      preset.rules.phase2TargetPct,
      preset.rules.totalDdType,
      preset.rules.payoutFrequency,
    ]),
    [
      ["estandar-2fases", "Estándar 2 Fases", 2, 8, 5, "estatico", "quincenal"],
      ["clasico-10-5", "Clásico", 2, 10, 5, "estatico", "mensual"],
      ["una-fase-trailing", "1 Fase", 1, 10, 5, "trailing", "quincenal"],
    ],
  );
  assert.deepEqual([...PROP_FIRM_RISK_OPTIONS], [0.5, 1, 1.5, 2, 2.5]);
  assert.deepEqual([...PROP_FIRM_EVALUATION_RISK_OPTIONS], [0.5, 1, 1.5, 2, 2.5]);
  assert.deepEqual([...PROP_FIRM_FUNDED_RISK_OPTIONS], [0.25, 0.5, 0.75, 1, 1.5]);
  assert.deepEqual({ ...PAYOUT_INTERVAL_DAYS }, { quincenal: 14, mensual: 30 });
  assert.equal(findPropFirmPreset("personalizada"), null);
  assert.equal(findPropFirmPreset("clasico-10-5").targetLabel, "10% / 5%");

  for (const [field, value] of Object.entries(PROP_FIRM_PRESETS[0].rules)) {
    assert.equal(DEFAULT_PROP_FIRM_CONFIG[field], value, `default.${field}`);
  }
  assert.equal(DEFAULT_PROP_FIRM_CONFIG.capital, 10_000);
  assert.equal(DEFAULT_PROP_FIRM_CONFIG.evaluationRiskPct, 1.5);
  assert.equal(DEFAULT_PROP_FIRM_CONFIG.fundedRiskPct, 0.75);
  assert.equal(DEFAULT_PROP_FIRM_CONFIG.compounding, true);

  const base = {
    ...DEFAULT_PROP_FIRM_CONFIG,
    capital: 25_000,
    systemId: "sys-075",
    systemAssetIds: [7, 8],
    evaluationRiskPct: 1.8,
    fundedRiskPct: 0.9,
    compounding: false,
    feeRefund: 500,
    startDate: "2025-02-03",
  };

  const applied = applyPropFirmPreset(base, "clasico-10-5");
  assert.equal(applied.presetId, "clasico-10-5");
  assert.equal(applied.phase1TargetPct, 10);
  assert.equal(applied.phase2TargetPct, 5);
  assert.equal(applied.maxDailyLossPct, 5);
  assert.equal(applied.maxTotalLossPct, 10);
  assert.equal(applied.payoutFrequency, "mensual");
  // Los datos propios de la cuenta se conservan.
  assert.equal(applied.capital, 25_000);
  assert.equal(applied.systemId, "sys-075");
  assert.deepEqual(applied.systemAssetIds, [7, 8]);
  assert.equal(applied.evaluationRiskPct, 1.8);
  assert.equal(applied.fundedRiskPct, 0.9);
  assert.equal(applied.compounding, false);
  assert.equal(applied.feeRefund, 500);
  assert.equal(applied.startDate, "2025-02-03");

  const trailing = applyPropFirmPreset(applied, "una-fase-trailing");
  assert.equal(trailing.presetId, "una-fase-trailing");
  assert.equal(trailing.phases, 1);
  assert.equal(trailing.totalDdType, "trailing");
  assert.equal(trailing.phase1TargetPct, 10);
  assert.equal(trailing.maxTotalLossPct, 10);
  assert.equal(trailing.capital, 25_000);

  const custom = applyPropFirmPreset(trailing, "personalizada");
  assert.equal(custom.presetId, "personalizada");
  assert.equal(custom.phase1TargetPct, 10);
  assert.equal(custom.capital, 25_000);
  assert.equal(custom.systemId, "sys-075");
});

test("validación: cada campo editable informa de su error y los campos inactivos no bloquean", () => {
  assert.deepEqual(validatePropFirmConfig(makeConfig()), []);

  const fieldsFor = (overrides) =>
    validatePropFirmConfig(makeConfig(overrides)).map((issue) => issue.field);

  assert.ok(fieldsFor({ capital: 0 }).includes("capital"));
  assert.ok(fieldsFor({ capital: Number.NaN }).includes("capital"));
  assert.ok(fieldsFor({ evaluationRiskPct: 0 }).includes("evaluationRiskPct"));
  assert.ok(fieldsFor({ evaluationRiskPct: 100.1 }).includes("evaluationRiskPct"));
  assert.ok(fieldsFor({ evaluationRiskPct: Number.NaN }).includes("evaluationRiskPct"));
  assert.ok(fieldsFor({ fundedRiskPct: 0 }).includes("fundedRiskPct"));
  assert.ok(fieldsFor({ fundedRiskPct: 100.1 }).includes("fundedRiskPct"));
  assert.ok(fieldsFor({ fundedRiskPct: Number.NaN }).includes("fundedRiskPct"));
  assert.ok(fieldsFor({ phases: 2, phase1TargetPct: 0 }).includes("phase1TargetPct"));
  assert.ok(fieldsFor({ phases: 2, phase2TargetPct: Number.NaN }).includes("phase2TargetPct"));
  assert.ok(fieldsFor({ phases: 2, phase1MinDays: -1 }).includes("phase1MinDays"));
  assert.ok(fieldsFor({ phases: 2, phase2MinDays: 1.5 }).includes("phase2MinDays"));
  assert.ok(fieldsFor({ maxDailyLossPct: 0 }).includes("maxDailyLossPct"));
  assert.ok(fieldsFor({ maxTotalLossPct: 101 }).includes("maxTotalLossPct"));
  assert.ok(fieldsFor({ totalDdType: "otro" }).includes("totalDdType"));
  assert.ok(fieldsFor({ profitSplitPct: 101 }).includes("profitSplitPct"));
  assert.ok(fieldsFor({ profitSplitPct: -1 }).includes("profitSplitPct"));
  assert.ok(
    fieldsFor({ payoutFrequency: "a-demanda", onDemandTargetPct: 0 }).includes(
      "onDemandTargetPct",
    ),
  );
  assert.ok(fieldsFor({ feeRefund: -1 }).includes("feeRefund"));
  assert.ok(fieldsFor({ systemId: "" }).includes("systemId"));
  assert.ok(fieldsFor({ systemAssetIds: [] }).includes("systemAssetIds"));
  assert.ok(fieldsFor({ startDate: "2025-02-30" }).includes("startDate"));

  // Campos que la modalidad elegida no usa no deben invalidar la simulación.
  assert.deepEqual(
    fieldsFor({
      phases: 0,
      phase1TargetPct: Number.NaN,
      phase2TargetPct: Number.NaN,
      phase1MinDays: Number.NaN,
      phase2MinDays: Number.NaN,
    }),
    [],
  );
  assert.deepEqual(
    fieldsFor({ phases: 1, phase2TargetPct: Number.NaN, phase2MinDays: Number.NaN }),
    [],
  );
  assert.deepEqual(
    fieldsFor({ payoutFrequency: "quincenal", onDemandTargetPct: Number.NaN }),
    [],
  );
  for (const issue of validatePropFirmConfig(
    makeConfig({ capital: 0, evaluationRiskPct: -1, fundedRiskPct: 0 }),
  )) {
    assert.ok(issue.message.length > 10, "mensaje legible");
  }
});

test("fechas ISO: suma en UTC, año bisiesto y fechas imposibles", () => {
  assert.equal(isIsoDateString("2024-02-29"), true);
  assert.equal(isIsoDateString("2025-02-29"), false);
  assert.equal(isIsoDateString("2026-13-01"), false);
  assert.equal(isIsoDateString("2026-1-5"), false);
  assert.equal(isIsoDateString(null), false);
  assert.equal(addPropFirmDays("2024-02-28", 1), "2024-02-29");
  assert.equal(addPropFirmDays("2025-12-31", 1), "2026-01-01");
  assert.equal(addPropFirmDays("2026-01-01", 30), "2026-01-31");
  assert.equal(addPropFirmDays("2026-01-01", 34), "2026-02-04");
});

/* -------------------------------------------------------------------------- */
/*  Fases, días mínimos, reinicios                                           */
/* -------------------------------------------------------------------------- */

test("dos fases: Fase 1 en 8 días, Fase 2 en 5 y total de 13 días operativos", () => {
  const trades = Array.from({ length: 13 }, (_, index) =>
    makeTrade({ id: `w-${String(index).padStart(2, "0")}`, fecha_operativa: addPropFirmDays("2026-01-01", index), resultado_r: 1 }),
  );
  const result = simulate(trades, {
    phases: 2,
    phase1TargetPct: 8,
    phase2TargetPct: 5,
    phase1MinDays: 0,
    phase2MinDays: 0,
  });

  assert.equal(result.outcome, "fondeada");
  assert.equal(result.reachedFunded, true);
  assert.equal(result.burned, false);
  assert.equal(result.approvalDate, "2026-01-13");
  assert.equal(result.fundedStartDate, "2026-01-14");
  assert.equal(result.totalDaysToFunded, 13);
  assert.equal(result.tradesSimulated, 13);
  assert.equal(result.firstTradeDate, "2026-01-01");
  assert.equal(result.lastTradeDate, "2026-01-13");
  assert.deepEqual(result.payouts, []);

  assert.equal(result.phases.length, 2);
  const [phase1, phase2] = result.phases;
  assert.equal(phase1.number, 1);
  assert.equal(phase1.status, "aprobada");
  assert.equal(phase1.tradingDays, 8);
  assert.equal(phase1.tradesCount, 8);
  assert.equal(phase1.startDate, "2026-01-01");
  assert.equal(phase1.endDate, "2026-01-08");
  assert.equal(phase1.startBalance, 10_000);
  assert.equal(phase1.endBalance, 10_800);
  assert.equal(phase1.targetPct, 8);
  assert.equal(phase1.targetAmount, 800);
  assert.equal(phase1.minTradingDays, 0);
  approx(phase1.gainPct, 8);

  assert.equal(phase2.status, "aprobada");
  assert.equal(phase2.tradingDays, 5);
  assert.equal(phase2.tradesCount, 5);
  assert.equal(phase2.startDate, "2026-01-09");
  assert.equal(phase2.endDate, "2026-01-13");
  assert.equal(phase2.startBalance, 10_000);
  assert.equal(phase2.endBalance, 10_500);
  assert.equal(phase2.targetPct, 5);
  assert.equal(phase2.targetAmount, 500);
  approx(phase2.gainPct, 5);

  // La cuenta fondeada empieza al día siguiente, con el capital reiniciado.
  assert.equal(result.funded?.startDate, "2026-01-14");
  assert.equal(result.funded?.firstTradeDate, null);
  assert.equal(result.funded?.lastTradeDate, null);
  assert.equal(result.funded?.tradingDays, 0);
  assert.equal(result.funded?.status, "activa");
  assert.equal(result.funded?.endBalance, 10_000);
  assert.equal(result.funded?.nextPayoutDate, "2026-01-28");
  assert.equal(result.funded?.onDemandTargetBalance, null);
  assert.equal(result.finalBalance, 10_000);
  assert.equal(result.totalWithdrawn, 0);
  assert.equal(result.totalPayouts, 0);
});

test("días mínimos: si el objetivo se toca antes, la fase sigue abierta hasta cumplir el mínimo", () => {
  const trades = [
    makeTrade({ fecha_operativa: "2026-02-01", resultado_r: 2 }),
    makeTrade({ fecha_operativa: "2026-02-02", resultado_r: -1 }),
    makeTrade({ fecha_operativa: "2026-02-03", resultado_r: 0.5 }),
    makeTrade({ fecha_operativa: "2026-02-04", resultado_r: 1 }),
  ];
  const result = simulate(trades, {
    riskPct: 4,
    phases: 1,
    phase1TargetPct: 8,
    phase1MinDays: 3,
  });

  const phase = result.phases[0];
  // Día 1: +8% (objetivo), pero solo 1 día de 3. Día 2: cae a +4%.
  // Día 3: +6% (ya cumple días, no objetivo). Día 4: +10% → aprueba.
  assert.equal(phase.status, "aprobada");
  assert.equal(phase.endDate, "2026-02-04");
  assert.equal(phase.startDate, "2026-02-01");
  assert.equal(phase.tradingDays, 4);
  assert.equal(phase.tradesCount, 4);
  assert.equal(phase.endBalance, 11_000);
  approx(phase.gainPct, 10);
  assert.equal(phase.minTradingDays, 3);
  assert.equal(result.approvalDate, "2026-02-04");
  assert.equal(result.fundedStartDate, "2026-02-05");
  assert.equal(result.totalDaysToFunded, 4);
});

test("Fase 2 reinicia balance y máximo trailing: una pérdida no quema por el pico de la Fase 1", () => {
  const trades = [
    ...Array.from({ length: 8 }, (_, index) =>
      makeTrade({ fecha_operativa: addPropFirmDays("2026-01-01", index), resultado_r: 1 }),
    ),
    makeTrade({ fecha_operativa: addPropFirmDays("2026-01-01", 8), resultado_r: -2 }),
    ...Array.from({ length: 7 }, (_, index) =>
      makeTrade({ fecha_operativa: addPropFirmDays("2026-01-01", 9 + index), resultado_r: 1 }),
    ),
  ];
  const result = simulate(trades, {
    phases: 2,
    phase1TargetPct: 8,
    phase2TargetPct: 5,
    totalDdType: "trailing",
    maxDailyLossPct: 100,
    maxTotalLossPct: 8,
  });

  assert.equal(result.burned, false);
  assert.equal(result.outcome, "fondeada");
  const [phase1, phase2] = result.phases;
  assert.equal(phase1.status, "aprobada");
  assert.equal(phase1.endDate, addPropFirmDays("2026-01-01", 7));
  assert.equal(phase1.endBalance, 10_800);

  assert.equal(phase2.status, "aprobada");
  assert.equal(phase2.startDate, addPropFirmDays("2026-01-01", 8));
  assert.equal(phase2.tradingDays, 8);
  assert.equal(phase2.endDate, addPropFirmDays("2026-01-01", 15));
  assert.equal(phase2.endBalance, 10_500);
  assert.equal(phase2.startBalance, 10_000);
  approx(phase2.gainPct, 5);
  assert.equal(result.totalDaysToFunded, 16);
  assert.equal(result.fundedStartDate, addPropFirmDays("2026-01-01", 16));
});

/* -------------------------------------------------------------------------- */
/*  Drawdown diario y total                                                   */
/* -------------------------------------------------------------------------- */

test("DD diario sobre el balance de inicio del día; el día del quiebre se informa con activo y DD alcanzado", () => {
  const trades = [
    makeTrade({ id: "d1", fecha_operativa: "2026-03-02", resultado_r: 2 }),
    // -4 R sobre 10.200 = 3,92 % diario: NO quema aunque sea -4 % del capital inicial.
    makeTrade({ id: "d2", fecha_operativa: "2026-03-03", resultado_r: -4 }),
    makeTrade({ id: "d3", fecha_operativa: "2026-03-04", resultado_r: -2 }),
    makeTrade({
      id: "golpe",
      fecha_operativa: "2026-03-05",
      resultado_r: -4,
      asset_id: 2,
      sesion: "Noche (Asia)",
      asset: { simbolo: "US30", orden_intradia: 2 },
    }),
  ];
  const result = simulate(trades, {
    phases: 2,
    phase1TargetPct: 100,
    phase2TargetPct: 100,
    maxDailyLossPct: 4,
    maxTotalLossPct: 100,
  });

  assert.equal(result.outcome, "quemada");
  assert.equal(result.reachedFunded, false);
  assert.equal(result.approvalDate, null);
  assert.equal(result.funded, null);
  assert.equal(result.totalDaysToFunded, null);
  assert.equal(result.tradesSimulated, 4);
  assert.equal(result.finalBalance, 9_200);

  const breach = result.breach;
  assert.ok(breach);
  assert.equal(breach.stage, "evaluacion");
  assert.equal(breach.phaseNumber, 1);
  assert.equal(breach.date, "2026-03-05");
  assert.equal(breach.tradingDayInStage, 4);
  assert.equal(breach.assetSymbol, "US30");
  assert.equal(breach.assetLabel, "US30 · Noche (Asia)");
  assert.equal(breach.tradeId, "golpe");
  assert.equal(breach.resultadoR, -4);
  approx(breach.dailyDrawdownPct, (400 / 9_600) * 100);
  approx(breach.totalDrawdownPct, 8);
  assert.equal(breach.maxDailyLossPct, 4);
  assert.equal(breach.maxTotalLossPct, 100);
  assert.deepEqual(breach.limitTypes, ["diaria"]);
  assert.equal(breach.startOfDayEquity, 9_600);
  assert.equal(breach.peakEquity, 10_200);
  assert.equal(breach.equityAfter, 9_200);

  const phase1 = result.phases[0];
  assert.equal(phase1.status, "quemada");
  assert.equal(phase1.endDate, "2026-03-05");
  assert.equal(phase1.endBalance, 9_200);
  assert.equal(phase1.tradingDays, 4);
  assert.equal(phase1.tradesCount, 4);
  approx(phase1.gainPct, -8);
  // La Fase 2 nunca llegó a empezar.
  assert.equal(result.phases[1].status, "pendiente");
  assert.equal(result.phases[1].startDate, null);
  assert.equal(result.phases[1].tradingDays, 0);
});

test("tocar el DD diario quema en el acto, aunque una operación posterior del mismo día recupere", () => {
  const trades = [
    makeTrade({ id: "primera", fecha_operativa: "2026-04-01", resultado_r: -4 }),
    makeTrade({
      id: "recupera",
      fecha_operativa: "2026-04-01",
      resultado_r: 20,
      created_at: "2026-04-01T11:00:00.000Z",
      asset: { simbolo: "US30", orden_intradia: 2 },
    }),
  ];
  const result = simulate(trades, {
    phases: 2,
    maxDailyLossPct: 4,
    maxTotalLossPct: 100,
  });

  assert.equal(result.outcome, "quemada");
  assert.equal(result.tradesSimulated, 1);
  assert.equal(result.breach?.date, "2026-04-01");
  assert.equal(result.breach?.tradeId, "primera");
  assert.equal(result.breach?.resultadoR, -4);
  approx(result.breach?.dailyDrawdownPct ?? 0, 4);
  approx(result.breach?.totalDrawdownPct ?? 0, 4);
  assert.deepEqual(result.breach?.limitTypes, ["diaria"]);
  assert.equal(result.finalBalance, 9_600);
  assert.equal(result.phases[0].status, "quemada");
  assert.equal(result.phases[1].status, "pendiente");
});

test("DD total estático: suelo fijo en el capital inicial aunque el pico haya subido", () => {
  const trades = [5, -5, -4, -4].map((r, index) =>
    makeTrade({ fecha_operativa: addPropFirmDays("2026-05-01", index), resultado_r: r }),
  );
  const result = simulate(trades, {
    phase1TargetPct: 100,
    maxDailyLossPct: 100,
    maxTotalLossPct: 8,
    totalDdType: "estatico",
  });

  assert.equal(result.outcome, "quemada");
  assert.equal(result.breach?.date, addPropFirmDays("2026-05-01", 3));
  assert.equal(result.breach?.tradingDayInStage, 4);
  assert.equal(result.breach?.equityAfter, 9_200);
  assert.equal(result.breach?.peakEquity, 10_500);
  approx(result.breach?.totalDrawdownPct ?? 0, 8);
  assert.deepEqual(result.breach?.limitTypes, ["total"]);
  // El pico de 10.500 no movió el suelo estático: 10.000 × 0,92 = 9.200.
  assert.equal(result.phases[0].endBalance, 9_200);
  assert.equal(result.phases[0].status, "quemada");
});

test("DD total trailing: el suelo persigue el máximo alcanzado dentro de la etapa", () => {
  const trades = [5, -5, -4, -4].map((r, index) =>
    makeTrade({ fecha_operativa: addPropFirmDays("2026-05-01", index), resultado_r: r }),
  );
  const result = simulate(trades, {
    phase1TargetPct: 100,
    maxDailyLossPct: 100,
    maxTotalLossPct: 8,
    totalDdType: "trailing",
  });

  assert.equal(result.outcome, "quemada");
  // Con trailing el suelo era 10.500 × 0,92 = 9.660 y cayó a 9.600 el tercer día.
  assert.equal(result.breach?.date, addPropFirmDays("2026-05-01", 2));
  assert.equal(result.breach?.tradingDayInStage, 3);
  assert.equal(result.breach?.equityAfter, 9_600);
  assert.equal(result.breach?.peakEquity, 10_500);
  approx(result.breach?.totalDrawdownPct ?? 0, (900 / 10_500) * 100);
  assert.deepEqual(result.breach?.limitTypes, ["total"]);
  assert.equal(result.tradesSimulated, 3);
});

/* -------------------------------------------------------------------------- */
/*  Cuenta fondeada y payouts                                                 */
/* -------------------------------------------------------------------------- */

test("payout quincenal: cortes cada 14 días, split, fee solo en el primer retiro y reinicio al capital", () => {
  const trades = [
    ...Array.from({ length: 10 }, (_, index) =>
      makeTrade({ fecha_operativa: jan(index + 1), resultado_r: 1 }),
    ),
    makeTrade({ fecha_operativa: "2026-01-12", resultado_r: 2 }),
    makeTrade({ fecha_operativa: "2026-01-20", resultado_r: 3 }),
    makeTrade({ fecha_operativa: "2026-01-26", resultado_r: 1 }),
    makeTrade({ fecha_operativa: "2026-02-02", resultado_r: 2 }),
    makeTrade({ fecha_operativa: "2026-02-09", resultado_r: 0.5 }),
  ];
  const result = simulate(trades, {
    phases: 1,
    phase1TargetPct: 10,
    profitSplitPct: 80,
    payoutFrequency: "quincenal",
    feeRefund: 500,
  });

  assert.equal(result.outcome, "fondeada");
  assert.equal(result.approvalDate, "2026-01-10");
  assert.equal(result.fundedStartDate, "2026-01-11");
  assert.equal(result.totalDaysToFunded, 10);
  assert.equal(result.tradesSimulated, 15);
  assert.equal(result.phases[0].endBalance, 11_000);
  assert.equal(result.phases[0].tradingDays, 10);
  approx(result.phases[0].gainPct, 10);

  assert.equal(result.totalPayouts, 2);
  assert.equal(result.payouts.length, 2);
  const [first, second] = result.payouts;

  // Corte vencido el domingo 25 → se liquida al cierre del lunes 26 (+1 R ese día).
  assert.equal(first.number, 1);
  assert.equal(first.date, "2026-01-26");
  assert.equal(first.grossProfit, 600);
  assert.equal(first.traderShare, 480);
  assert.equal(first.refund, 500);
  assert.equal(first.total, 980);
  assert.equal(first.cumulativeNet, 980);
  assert.equal(first.annualNet, 980);
  assert.equal(first.balanceBefore, 10_600);
  approx(first.profitPct, 6);

  // Segundo corte vencido el domingo 8 → se liquida el lunes 9.
  assert.equal(second.number, 2);
  assert.equal(second.date, "2026-02-09");
  assert.equal(second.grossProfit, 250);
  assert.equal(second.traderShare, 200);
  assert.equal(second.refund, 0);
  assert.equal(second.total, 200);
  assert.equal(second.cumulativeNet, 1_180);
  assert.equal(second.annualNet, 1_180);
  assert.equal(second.balanceBefore, 10_250);
  approx(second.profitPct, 2.5);

  assert.equal(result.totalWithdrawn, 1_180);
  assert.equal(result.grossPayoutProfit, 850);
  assert.equal(result.totalTraderShare, 680);
  assert.equal(result.totalRefund, 500);
  assert.equal(result.finalBalance, 10_000);

  assert.ok(result.funded);
  assert.equal(result.funded.startDate, "2026-01-11");
  assert.equal(result.funded.firstTradeDate, "2026-01-12");
  assert.equal(result.funded.lastTradeDate, "2026-02-09");
  assert.equal(result.funded.tradingDays, 5);
  assert.equal(result.funded.tradesCount, 5);
  assert.equal(result.funded.status, "activa");
  assert.equal(result.funded.endBalance, 10_000);
  assert.equal(result.funded.nextPayoutDate, "2026-02-22");
  assert.equal(result.funded.onDemandTargetBalance, null);

  assert.deepEqual(summarizePropFirmPayoutsByYear(result.payouts), [
    {
      year: "2026",
      payouts: 2,
      grossProfit: 850,
      traderShare: 680,
      refund: 500,
      totalNet: 1_180,
    },
  ]);
});

test("directo a fondeada: 0 días de evaluación y payout mensual cada 30 días", () => {
  const trades = [
    makeTrade({ fecha_operativa: "2026-01-05", resultado_r: 3 }),
    makeTrade({ fecha_operativa: "2026-01-30", resultado_r: 3 }),
    makeTrade({ fecha_operativa: "2026-02-04", resultado_r: 1 }),
  ];
  const result = simulate(trades, {
    phases: 0,
    payoutFrequency: "mensual",
    profitSplitPct: 80,
    startDate: "2026-01-01",
  });

  assert.equal(result.outcome, "fondeada");
  assert.equal(result.reachedFunded, true);
  assert.equal(result.approvalDate, null);
  assert.equal(result.fundedStartDate, "2026-01-05");
  assert.equal(result.totalDaysToFunded, 0);
  assert.deepEqual(result.phases, []);
  assert.equal(result.tradesSimulated, 3);

  // Fondeada desde el primer trade (5 ene) → primer corte 30 días después: 4 feb.
  assert.equal(result.payouts.length, 1);
  assert.equal(result.payouts[0].date, "2026-02-04");
  assert.equal(result.payouts[0].grossProfit, 700);
  assert.equal(result.payouts[0].traderShare, 560);
  assert.equal(result.payouts[0].refund, 0);
  assert.equal(result.payouts[0].total, 560);
  assert.equal(result.payouts[0].balanceBefore, 10_700);
  assert.equal(result.finalBalance, 10_000);

  assert.ok(result.funded);
  assert.equal(result.funded.startDate, "2026-01-05");
  assert.equal(result.funded.firstTradeDate, "2026-01-05");
  assert.equal(result.funded.lastTradeDate, "2026-02-04");
  assert.equal(result.funded.tradingDays, 3);
  assert.equal(result.funded.tradesCount, 3);
  assert.equal(result.funded.nextPayoutDate, "2026-03-06");
  assert.equal(result.funded.onDemandTargetBalance, null);
});

test("ciclo en pérdidas: no paga ni reinicia; la pérdida se arrastra hasta superar el capital inicial", () => {
  const trades = [
    makeTrade({ fecha_operativa: "2026-01-05", resultado_r: 3 }),
    makeTrade({ fecha_operativa: "2026-01-19", resultado_r: -2 }),
    makeTrade({ fecha_operativa: "2026-01-22", resultado_r: -3 }),
    makeTrade({ fecha_operativa: "2026-02-02", resultado_r: 1 }),
    makeTrade({ fecha_operativa: "2026-02-10", resultado_r: 3 }),
    makeTrade({ fecha_operativa: "2026-02-16", resultado_r: 0.5 }),
  ];
  const result = simulate(trades, {
    phases: 0,
    payoutFrequency: "quincenal",
    profitSplitPct: 80,
    feeRefund: 500,
  });

  assert.equal(result.outcome, "fondeada");
  assert.equal(result.totalPayouts, 2);
  const [first, second] = result.payouts;

  assert.equal(first.date, "2026-01-19");
  assert.equal(first.grossProfit, 100);
  assert.equal(first.traderShare, 80);
  assert.equal(first.refund, 500);
  assert.equal(first.total, 580);

  // Corte del 2 feb: el balance es 9.800 (< 10.000) → no hay retiro ni reinicio.
  // El 16 feb el balance llega a 10.150: la ganancia pagadera es 150, no 350.
  assert.equal(second.date, "2026-02-16");
  assert.equal(second.grossProfit, 150);
  assert.equal(second.traderShare, 120);
  assert.equal(second.refund, 0);
  assert.equal(second.total, 120);
  assert.equal(second.balanceBefore, 10_150);
  assert.equal(second.cumulativeNet, 700);
  assert.equal(second.annualNet, 700);

  assert.equal(result.totalWithdrawn, 700);
  assert.equal(result.grossPayoutProfit, 250);
  assert.equal(result.totalTraderShare, 200);
  assert.equal(result.totalRefund, 500);
  assert.equal(result.totalPayouts, 2);
  assert.equal(result.finalBalance, 10_000);
  assert.equal(result.funded?.tradingDays, 6);
  assert.equal(result.funded?.nextPayoutDate, "2026-03-02");
});

test("tras un retiro el máximo trailing vuelve al capital inicial", () => {
  const trades = [
    // Fecha que abre la cuenta fondeada directa: primer corte a los 14 días (15 ene).
    makeTrade({ fecha_operativa: "2026-01-01", resultado_r: 0 }),
    makeTrade({ fecha_operativa: "2026-01-10", resultado_r: 5 }),
    makeTrade({ fecha_operativa: "2026-01-15", resultado_r: 1 }),
    makeTrade({ fecha_operativa: "2026-01-16", resultado_r: -7 }),
  ];
  const result = simulate(trades, {
    phases: 0,
    payoutFrequency: "quincenal",
    totalDdType: "trailing",
    maxTotalLossPct: 8,
    maxDailyLossPct: 100,
    profitSplitPct: 80,
  });

  assert.equal(result.totalPayouts, 1);
  assert.equal(result.payouts[0].date, "2026-01-15");
  assert.equal(result.payouts[0].grossProfit, 600);
  assert.equal(result.payouts[0].traderShare, 480);
  // Tras el retiro: equity 10.000, pico 10.000. -7 R = 9.300 (−7 % < 8 %).
  // Si el pico de 10.600 no se hubiera reiniciado, estaría quemada.
  assert.equal(result.outcome, "fondeada");
  assert.equal(result.burned, false);
  assert.equal(result.finalBalance, 9_300);
  assert.equal(result.funded?.status, "activa");
});

test("payout a demanda: paga al cierre del día en que la ganancia alcanza el X % exacto", () => {
  const trades = [
    makeTrade({ fecha_operativa: "2026-02-02", resultado_r: 3 }),
    makeTrade({ fecha_operativa: "2026-02-03", resultado_r: 2.5 }),
    makeTrade({ fecha_operativa: "2026-02-04", resultado_r: 4 }),
    makeTrade({ fecha_operativa: "2026-02-05", resultado_r: 1 }),
  ];
  const result = simulate(trades, {
    phases: 0,
    payoutFrequency: "a-demanda",
    onDemandTargetPct: 5,
    profitSplitPct: 85,
    feeRefund: 0,
  });

  assert.equal(result.outcome, "fondeada");
  assert.equal(result.totalPayouts, 2);
  const [first, second] = result.payouts;

  assert.equal(first.date, "2026-02-03");
  assert.equal(first.grossProfit, 550);
  approx(first.traderShare, 467.5);
  assert.equal(first.refund, 0);
  approx(first.total, 467.5);
  approx(first.profitPct, 5.5);
  assert.equal(first.balanceBefore, 10_550);

  // 4 feb: +4 % (< 5 %). 5 feb: +5 % exacto → liquida.
  assert.equal(second.date, "2026-02-05");
  assert.equal(second.grossProfit, 500);
  approx(second.traderShare, 425);
  assert.equal(second.refund, 0);
  approx(second.total, 425);
  assert.equal(second.balanceBefore, 10_500);
  assert.equal(second.cumulativeNet, 892.5);
  approx(second.annualNet, 892.5);

  approx(result.totalWithdrawn, 892.5);
  assert.equal(result.totalRefund, 0);
  assert.equal(result.finalBalance, 10_000);

  assert.ok(result.funded);
  assert.equal(result.funded.startDate, "2026-02-02");
  assert.equal(result.funded.tradingDays, 4);
  assert.equal(result.funded.lastTradeDate, "2026-02-05");
  assert.equal(result.funded.nextPayoutDate, null);
  assert.equal(result.funded.onDemandTargetBalance, 10_500);
});

test("una cuenta quemada en fondeada conserva los retiros ya cobrados y deja de simular", () => {
  const trades = [
    ...Array.from({ length: 8 }, (_, index) =>
      makeTrade({ fecha_operativa: addPropFirmDays("2026-01-01", index), resultado_r: 1 }),
    ),
    makeTrade({ fecha_operativa: "2026-01-12", resultado_r: 3 }),
    makeTrade({ fecha_operativa: "2026-01-23", resultado_r: 1 }),
    makeTrade({ fecha_operativa: "2026-02-02", resultado_r: -4 }),
    makeTrade({ fecha_operativa: "2026-02-20", resultado_r: 20 }),
  ];
  const result = simulate(trades, {
    phases: 1,
    phase1TargetPct: 8,
    maxDailyLossPct: 4,
    maxTotalLossPct: 100,
    payoutFrequency: "quincenal",
    feeRefund: 500,
  });

  assert.equal(result.outcome, "quemada");
  assert.equal(result.reachedFunded, true);
  assert.equal(result.burned, true);
  assert.equal(result.totalDaysToFunded, 8);
  assert.equal(result.approvalDate, "2026-01-08");
  assert.equal(result.fundedStartDate, "2026-01-09");

  assert.equal(result.totalPayouts, 1);
  assert.equal(result.payouts[0].date, "2026-01-23");
  assert.equal(result.payouts[0].grossProfit, 400);
  assert.equal(result.payouts[0].traderShare, 320);
  assert.equal(result.payouts[0].refund, 500);
  assert.equal(result.payouts[0].total, 820);
  assert.equal(result.totalWithdrawn, 820);

  assert.ok(result.breach);
  assert.equal(result.breach.stage, "fondeada");
  assert.equal(result.breach.phaseNumber, null);
  assert.equal(result.breach.date, "2026-02-02");
  assert.equal(result.breach.tradingDayInStage, 3);
  assert.equal(result.breach.assetSymbol, "XAUUSD");
  assert.equal(result.breach.resultadoR, -4);
  approx(result.breach.dailyDrawdownPct, 4);
  approx(result.breach.totalDrawdownPct, 4);
  assert.deepEqual(result.breach.limitTypes, ["diaria"]);
  assert.equal(result.breach.startOfDayEquity, 10_000);
  assert.equal(result.breach.peakEquity, 10_000);
  assert.equal(result.breach.equityAfter, 9_600);

  assert.equal(result.phases[0].status, "aprobada");
  assert.equal(result.funded?.status, "quemada");
  assert.equal(result.funded?.endBalance, 9_600);
  assert.equal(result.funded?.lastTradeDate, "2026-02-02");
  assert.equal(result.funded?.tradingDays, 3);
  assert.equal(result.funded?.tradesCount, 3);
  assert.equal(result.funded?.nextPayoutDate, "2026-02-06");
  assert.equal(result.finalBalance, 9_600);
  // La operación del 20 de febrero ya no se procesa.
  assert.equal(result.tradesSimulated, 11);
  assert.equal(result.lastTradeDate, "2026-02-20");
});

test("histórico insuficiente: Fase 2 queda pendiente y no se inventan retiros", () => {
  const trades = [
    makeTrade({ fecha_operativa: "2026-01-02", resultado_r: 4 }),
    makeTrade({ fecha_operativa: "2026-01-03", resultado_r: 1 }),
    makeTrade({ fecha_operativa: "2026-01-04", resultado_r: 1 }),
    makeTrade({ fecha_operativa: "2026-01-05", resultado_r: 2 }),
    makeTrade({ fecha_operativa: "2026-01-06", resultado_r: 1 }),
    makeTrade({ fecha_operativa: "2026-01-07", resultado_r: 1 }),
    makeTrade({ fecha_operativa: "2026-01-08", resultado_r: 1 }),
  ];
  const result = simulate(trades, {
    phases: 2,
    phase1TargetPct: 8,
    phase2TargetPct: 5,
    phase1MinDays: 2,
    phase2MinDays: 2,
  });

  assert.equal(result.outcome, "en-curso");
  assert.equal(result.reachedFunded, false);
  assert.equal(result.burned, false);
  assert.equal(result.approvalDate, null);
  assert.equal(result.fundedStartDate, null);
  assert.equal(result.funded, null);
  assert.equal(result.breach, null);
  assert.equal(result.totalDaysToFunded, null);
  assert.equal(result.totalPayouts, 0);
  assert.deepEqual(result.payouts, []);
  assert.equal(result.totalWithdrawn, 0);
  assert.equal(result.totalRefund, 0);
  assert.equal(result.finalBalance, 10_300);
  assert.equal(result.tradesSimulated, 7);

  const [phase1, phase2] = result.phases;
  assert.equal(phase1.status, "aprobada");
  assert.equal(phase1.tradingDays, 4);
  assert.equal(phase1.endDate, "2026-01-05");
  assert.equal(phase1.endBalance, 10_800);

  assert.equal(phase2.status, "pendiente");
  assert.equal(phase2.tradingDays, 3);
  assert.equal(phase2.tradesCount, 3);
  assert.equal(phase2.startDate, "2026-01-06");
  assert.equal(phase2.endDate, "2026-01-08");
  assert.equal(phase2.startBalance, 10_000);
  assert.equal(phase2.endBalance, 10_300);
  assert.equal(phase2.targetPct, 5);
  assert.equal(phase2.targetAmount, 500);
  assert.equal(phase2.minTradingDays, 2);
  approx(phase2.gainPct, 3);
});

test("resumen anual: los retiros se agrupan por año natural y el acumulado anual se reinicia", () => {
  const trades = [
    makeTrade({ fecha_operativa: "2025-12-01", resultado_r: 3 }),
    makeTrade({ fecha_operativa: "2025-12-15", resultado_r: 1 }),
    makeTrade({ fecha_operativa: "2025-12-29", resultado_r: 2 }),
    makeTrade({ fecha_operativa: "2026-01-12", resultado_r: 3 }),
  ];
  const result = simulate(trades, {
    phases: 0,
    payoutFrequency: "quincenal",
    profitSplitPct: 80,
    feeRefund: 500,
  });

  assert.equal(result.totalPayouts, 3);
  assert.deepEqual(
    result.payouts.map((payout) => payout.date),
    ["2025-12-15", "2025-12-29", "2026-01-12"],
  );
  assert.deepEqual(
    result.payouts.map((payout) => [payout.grossProfit, payout.traderShare, payout.refund, payout.total]),
    [
      [400, 320, 500, 820],
      [200, 160, 0, 160],
      [300, 240, 0, 240],
    ],
  );
  assert.deepEqual(
    result.payouts.map((payout) => payout.annualNet),
    [820, 980, 240],
  );
  assert.deepEqual(
    result.payouts.map((payout) => payout.cumulativeNet),
    [820, 980, 1_220],
  );
  assert.equal(result.totalWithdrawn, 1_220);
  assert.equal(result.grossPayoutProfit, 900);
  assert.equal(result.totalTraderShare, 720);
  assert.equal(result.totalRefund, 500);
  assert.equal(result.funded?.nextPayoutDate, "2026-01-26");

  assert.deepEqual(summarizePropFirmPayoutsByYear(result.payouts), [
    { year: "2025", payouts: 2, grossProfit: 600, traderShare: 480, refund: 500, totalNet: 980 },
    { year: "2026", payouts: 1, grossProfit: 300, traderShare: 240, refund: 0, totalNet: 240 },
  ]);
  assert.deepEqual(summarizePropFirmPayoutsByYear([]), []);
});

/* -------------------------------------------------------------------------- */
/*  Filtrado, orden canónico y ausencia de datos                              */
/* -------------------------------------------------------------------------- */

test("filtro: solo trades reales del sistema y sesiones elegidas, desde la fecha inclusive", () => {
  const trades = [
    makeTrade({ id: "antes", fecha_operativa: "2026-01-04", resultado_r: 50 }),
    makeTrade({ id: "demo", fecha_operativa: "2026-01-06", resultado_r: 50, es_demo: true }),
    makeTrade({ id: "otro-sistema", fecha_operativa: "2026-01-06", resultado_r: 50, system_id: "sys-075" }),
    makeTrade({ id: "otro-activo", fecha_operativa: "2026-01-06", resultado_r: 50, system_asset_id: 102 }),
    makeTrade({ id: "in-1", fecha_operativa: "2026-01-05", resultado_r: 1 }),
    makeTrade({ id: "in-2", fecha_operativa: "2026-01-06", resultado_r: 1 }),
  ];
  const config = makeConfig({ phases: 0, startDate: "2026-01-05" });

  const filtered = filterPropFirmTrades(trades, config);
  assert.deepEqual(filtered.map((trade) => trade.id), ["in-1", "in-2"]);

  const result = simulatePropFirm({ trades, config });
  assert.equal(result.outcome, "fondeada");
  assert.equal(result.reachedFunded, true);
  assert.equal(result.firstTradeDate, "2026-01-05");
  assert.equal(result.lastTradeDate, "2026-01-06");
  assert.equal(result.tradesSimulated, 2);
  assert.equal(result.approvalDate, null);
  assert.equal(result.totalDaysToFunded, 0);
  assert.deepEqual(result.phases, []);
  assert.equal(result.finalBalance, 10_200);
  assert.equal(result.funded?.startDate, "2026-01-05");
  assert.equal(result.funded?.tradingDays, 2);
  assert.equal(result.payouts.length, 0);
  assert.deepEqual(result.breach, null);

  // Sin trades que cumplan el filtro no se simula nada.
  const empty = simulate(trades, { phases: 0, startDate: "2027-01-01" });
  assert.equal(empty.outcome, "sin-datos");
  assert.equal(empty.tradesSimulated, 0);
  assert.equal(empty.finalBalance, 10_000);
  assert.deepEqual(empty.phases, []);
  assert.equal(empty.firstTradeDate, null);
  assert.equal(empty.reachedFunded, false);
});

test("orden canónico: fecha, orden intradía, created_at e id", () => {
  const input = [
    makeTrade({ id: "b", fecha_operativa: "2026-01-02", created_at: "2026-01-02T09:00:00.000Z" }),
    makeTrade({ id: "a", fecha_operativa: "2026-01-02", created_at: "2026-01-02T08:00:00.000Z" }),
    makeTrade({
      id: "c",
      fecha_operativa: "2026-01-02",
      created_at: "2026-01-02T23:00:00.000Z",
      asset: { simbolo: "US30", orden_intradia: 0 },
    }),
    makeTrade({
      id: "d",
      fecha_operativa: "2026-01-01",
      created_at: "2026-01-01T23:00:00.000Z",
      asset: { simbolo: "JP225", orden_intradia: 9 },
    }),
    makeTrade({ id: "e", fecha_operativa: "2026-01-02", created_at: "2026-01-02T08:00:00.000Z" }),
  ];
  assert.deepEqual(
    sortPropFirmTrades(input).map((trade) => trade.id),
    ["d", "c", "a", "e", "b"],
  );
});

test("el orden intradía importa: la primera operación del día puede quemar antes de que llegue la ganancia", () => {
  // Si la ganancia (+5 R) corriera primero, el -4 R sería solo −3,81 % diario.
  // El orden canónico pone primero el activo con orden_intradia 1 (−4 R) → quema.
  const trades = [
    makeTrade({
      id: "tarde",
      fecha_operativa: "2026-06-01",
      resultado_r: 5,
      created_at: "2026-06-01T09:00:00.000Z",
      asset: { simbolo: "US30", orden_intradia: 2 },
    }),
    makeTrade({
      id: "temprano",
      fecha_operativa: "2026-06-01",
      resultado_r: -4,
      created_at: "2026-06-01T10:00:00.000Z",
      asset: { simbolo: "XAUUSD", orden_intradia: 1 },
    }),
  ];
  const result = simulate(trades, {
    phases: 2,
    phase1TargetPct: 8,
    phase2TargetPct: 5,
    maxDailyLossPct: 4,
  });

  assert.equal(result.outcome, "quemada");
  assert.equal(result.tradesSimulated, 1);
  assert.equal(result.breach?.tradeId, "temprano");
  assert.equal(result.breach?.assetSymbol, "XAUUSD");
  assert.equal(result.breach?.date, "2026-06-01");
  approx(result.breach?.dailyDrawdownPct ?? 0, 4);
});

test("sin trades reales no hay simulación: no se mezclan datos demo", () => {
  const demoOnly = [
    makeTrade({ fecha_operativa: "2026-01-02", resultado_r: 5, es_demo: true }),
    makeTrade({ fecha_operativa: "2026-01-03", resultado_r: 5, es_demo: true }),
  ];
  const result = simulate(demoOnly, { phases: 0 });
  assert.equal(result.outcome, "sin-datos");
  assert.equal(result.tradesSimulated, 0);
  assert.equal(result.payouts.length, 0);
  assert.equal(result.totalWithdrawn, 0);
  assert.equal(result.finalBalance, 10_000);
  assert.equal(result.funded, null);

  const noTrades = simulatePropFirm({ trades: [], config: makeConfig() });
  assert.equal(noTrades.outcome, "sin-datos");
  assert.equal(noTrades.burned, false);
  assert.equal(noTrades.reachedFunded, false);
});

/* -------------------------------------------------------------------------- */
/*  Buscador de riesgo óptimo                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Escenario determinista para la comparativa de riesgos:
 *   4 pérdidas de −1 R y 60 ganancias de +1 R en días consecutivos.
 * Con 2,5 % por trade, las 4 pérdidas acumulan −10 % → quema el DD total el día 4.
 * Con 0,5 / 1 / 1,5 / 2 % sobrevive: más riesgo, menos días hasta fondeada y más retiro.
 */
function buildRiskScenario() {
  const trades = [];
  for (let index = 0; index < 4; index += 1) {
    trades.push(
      makeTrade({
        fecha_operativa: addPropFirmDays("2026-01-01", index),
        resultado_r: -1,
      }),
    );
  }
  for (let index = 4; index < 64; index += 1) {
    trades.push(
      makeTrade({
        fecha_operativa: addPropFirmDays("2026-01-01", index),
        resultado_r: 1,
      }),
    );
  }
  return trades;
}

function riskConfig(overrides = {}) {
  return makeConfig({
    phases: 2,
    phase1TargetPct: 8,
    phase2TargetPct: 5,
    phase1MinDays: 0,
    phase2MinDays: 0,
    riskPct: 1,
    maxDailyLossPct: 4,
    maxTotalLossPct: 10,
    totalDdType: "estatico",
    profitSplitPct: 80,
    payoutFrequency: "quincenal",
    feeRefund: 0,
    ...overrides,
  });
}

test("doble riesgo: la evaluación aplica en Fase 1 y Fase 2; la fondeada, desde su primer trade", () => {
  const wins = (count) =>
    Array.from({ length: count }, (_, index) =>
      makeTrade({
        id: `dual-risk-${index}`,
        fecha_operativa: addPropFirmDays("2026-01-01", index),
        resultado_r: 1,
      }),
    );
  const base = {
    compounding: false,
    phase1TargetPct: 5,
    phase2TargetPct: 5,
    phase1MinDays: 0,
    phase2MinDays: 0,
    maxDailyLossPct: 100,
    maxTotalLossPct: 100,
    evaluationRiskPct: 10,
    fundedRiskPct: 1,
  };

  // Una fase: el +10 % de evaluación aprueba el día 1 y reinicia el balance.
  // El día 2 ya es Fondeada: +1 % (100 $) y el día 3 otro +1 % (100 $).
  const onePhase = simulate(wins(3), { ...base, phases: 1 });
  assert.equal(onePhase.phases[0].status, "aprobada");
  assert.equal(onePhase.phases[0].endBalance, 11_000);
  assert.equal(onePhase.approvalDate, "2026-01-01");
  assert.equal(onePhase.fundedStartDate, "2026-01-02");
  assert.equal(onePhase.funded?.firstTradeDate, "2026-01-02");
  assert.equal(onePhase.finalBalance, 10_200);
  assert.equal(onePhase.totalWithdrawn, 0);

  // Dos fases: la Fase 2 sigue usando el 10 % de evaluación (1 % no llegaría
  // al 5 %); sólo el día 3, ya fondeada, pasa al 1 %.
  const twoPhases = simulate(wins(4), { ...base, phases: 2 });
  assert.deepEqual(
    twoPhases.phases.map((phase) => phase.status),
    ["aprobada", "aprobada"],
  );
  assert.equal(twoPhases.phases[0].endBalance, 11_000);
  assert.equal(twoPhases.phases[1].endBalance, 11_000);
  assert.equal(twoPhases.phases[1].endDate, "2026-01-02");
  assert.equal(twoPhases.fundedStartDate, "2026-01-03");
  assert.equal(twoPhases.funded?.firstTradeDate, "2026-01-03");
  assert.equal(twoPhases.finalBalance, 10_200);
  assert.equal(twoPhases.tradesSimulated, 4);

  // Directo a Fondeada: el primer trade ya usa el riesgo de fondeada.
  const direct = simulate(wins(2), { ...base, phases: 0 });
  assert.equal(direct.funded?.firstTradeDate, "2026-01-01");
  assert.equal(direct.finalBalance, 10_200);

  // Con interés compuesto el riesgo de fondeada se recalcula sobre el equity.
  const compounded = simulate(wins(3), { ...base, phases: 1, compounding: true });
  assert.equal(compounded.finalBalance, 10_201);
});

test("buscador de doble riesgo: matriz 5×5, días según evaluación, retiros según fondeada y cada combinación simulada", () => {
  const trades = buildRiskScenario();
  const config = riskConfig();
  const rows = comparePropFirmRisk({ trades, config });

  assert.equal(rows.length, 25);
  assert.deepEqual(
    [...new Set(rows.map((row) => row.evaluationRiskPct))],
    [0.5, 1, 1.5, 2, 2.5],
  );
  assert.deepEqual(
    [...new Set(rows.map((row) => row.fundedRiskPct))],
    [0.25, 0.5, 0.75, 1, 1.5],
  );

  // Con el mismo riesgo de fondeada, los días hasta fondeada dependen sólo
  // del riesgo de evaluación; el 2,5 % se quema durante la evaluación.
  const sameFunded = rows
    .filter((row) => row.fundedRiskPct === 0.5)
    .sort((a, b) => a.evaluationRiskPct - b.evaluationRiskPct);
  assert.deepEqual(
    sameFunded.map((row) => row.totalDaysToFunded),
    [34, 21, 18, 15, null],
  );
  assert.deepEqual(sameFunded.map((row) => row.outcome), [
    "fondeada",
    "fondeada",
    "fondeada",
    "fondeada",
    "quemada",
  ]);
  const burned = sameFunded[4].simulation;
  assert.equal(burned.breach?.stage, "evaluacion");
  assert.equal(burned.breach?.date, addPropFirmDays("2026-01-01", 3));
  assert.equal(sameFunded[4].totalWithdrawn, 0);

  // Con la misma evaluación, el riesgo de fondeada cambia la supervivencia y
  // los retiros de la etapa fondeada.
  const sameEvaluation = rows
    .filter((row) => row.evaluationRiskPct === 1)
    .sort((a, b) => a.fundedRiskPct - b.fundedRiskPct);
  assert.ok(new Set(sameEvaluation.map((row) => row.totalWithdrawn)).size > 1);
  assert.ok(sameEvaluation.every((row) => row.totalDaysToFunded === 21));

  // Cada fila es exactamente la simulación de su par de riesgos.
  for (const row of rows) {
    const manual = simulatePropFirm({
      trades,
      config: {
        ...config,
        evaluationRiskPct: row.evaluationRiskPct,
        fundedRiskPct: row.fundedRiskPct,
      },
    });
    assert.equal(row.totalWithdrawn, manual.totalWithdrawn);
    assert.equal(row.totalDaysToFunded, manual.totalDaysToFunded);
    assert.equal(row.totalPayouts, manual.totalPayouts);
    assert.equal(row.outcome, manual.outcome);
  }

  // Las marcas se calculan sobre toda la matriz: la más rápida tiene 15 días
  // (evaluación 2 %) y la de mayor retiro es el máximo retirado de la matriz.
  const alive = rows.filter(
    (row) => row.outcome === "fondeada" && row.totalDaysToFunded !== null,
  );
  const fastestDays = Math.min(...alive.map((row) => row.totalDaysToFunded));
  assert.equal(fastestDays, 15);
  assert.ok(rows.some((row) => row.fastest));
  assert.ok(
    rows
      .filter((row) => row.fastest)
      .every(
        (row) =>
          row.outcome === "fondeada" &&
          row.totalDaysToFunded === fastestDays &&
          row.evaluationRiskPct === 2,
      ),
  );
  const maxWithdrawal = Math.max(...rows.map((row) => row.totalWithdrawn));
  assert.ok(maxWithdrawal > 0);
  assert.ok(
    rows
      .filter((row) => row.highestPayout)
      .every((row) => Math.abs(row.totalWithdrawn - maxWithdrawal) <= 1e-6),
  );

  // La configuración original no se muta.
  assert.equal(config.evaluationRiskPct, 1);
  assert.equal(config.fundedRiskPct, 1);
  assert.equal(config.risks, undefined);
});

test("buscador de doble riesgo: listas propias, inclusión de la combinación actual y sin aprobadas vivas", () => {
  const trades = buildRiskScenario();
  const config = riskConfig();

  const burned = comparePropFirmRisk({
    trades,
    config: riskConfig({ evaluationRiskPct: 2.5, fundedRiskPct: 1 }),
    evaluationRisks: [2.5],
    fundedRisks: [1],
  });
  assert.equal(burned.length, 1);
  assert.equal(burned[0].outcome, "quemada");
  assert.equal(burned[0].totalWithdrawn, 0);
  assert.equal(burned[0].fastest, false);
  assert.equal(burned[0].highestPayout, false);

  const paired = comparePropFirmRisk({
    trades,
    config,
    evaluationRisks: [1],
    fundedRisks: [1.5, 0.5],
  });
  assert.deepEqual(
    paired.map((row) => [row.evaluationRiskPct, row.fundedRiskPct]),
    [
      [1, 0.5],
      [1, 1],
      [1, 1.5],
    ],
  );
  assert.ok(paired.every((row) => row.totalDaysToFunded === 21));

  // La combinación configurada entra en la matriz aunque no esté en los presets.
  const custom = riskConfig({ evaluationRiskPct: 1.25, fundedRiskPct: 0.6 });
  const rows = comparePropFirmRisk({
    trades,
    config: custom,
    evaluationRisks: [1],
    fundedRisks: [0.5],
  });
  assert.deepEqual(
    rows.map((row) => [row.evaluationRiskPct, row.fundedRiskPct]),
    [
      [1, 0.5],
      [1, 0.6],
      [1.25, 0.5],
      [1.25, 0.6],
    ],
  );
  const current = rows.find(
    (row) => row.evaluationRiskPct === 1.25 && row.fundedRiskPct === 0.6,
  );
  assert.ok(current);
  const manual = simulatePropFirm({ trades, config: custom });
  assert.equal(current.totalWithdrawn, manual.totalWithdrawn);
});

/* -------------------------------------------------------------------------- */
/*  Atajos de fecha del challenge y serie diaria (timeline)                   */
/* -------------------------------------------------------------------------- */

test("atajos de fecha: meses sin desbordar, trimestres del historial y mes aleatorio", () => {
  assert.equal(addPropFirmMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(addPropFirmMonths("2024-01-31", 1), "2024-02-29");
  assert.equal(addPropFirmMonths("2026-03-31", -1), "2026-02-28");
  assert.equal(addPropFirmMonths("2025-12-15", 1), "2026-01-15");
  assert.equal(addPropFirmMonths("2026-01-15", -13), "2024-12-15");
  assert.equal(addPropFirmMonths("2026-05-10", 0), "2026-05-10");
  assert.equal(addPropFirmMonths("fecha-invalida", 1), "fecha-invalida");

  assert.equal(quarterStartOf("2026-09-07"), "2026-07-01");
  assert.equal(quarterStartOf("2026-01-01"), "2026-01-01");
  assert.equal(quarterStartOf("2025-12-31"), "2025-10-01");
  assert.deepEqual(quarterStartDatesInRange("2024-01-02", "2026-09-07"), [
    "2024-01-01",
    "2024-04-01",
    "2024-07-01",
    "2024-10-01",
    "2025-01-01",
    "2025-04-01",
    "2025-07-01",
    "2025-10-01",
    "2026-01-01",
    "2026-04-01",
    "2026-07-01",
  ]);
  // El trimestre que contiene al primer trade entra aunque su día 1 sea anterior.
  assert.deepEqual(quarterStartDatesInRange("2026-03-15", "2026-03-20"), ["2026-01-01"]);
  assert.deepEqual(quarterStartDatesInRange("2026-04-01", "2026-04-01"), ["2026-04-01"]);
  assert.deepEqual(quarterStartDatesInRange("2026-05-01", "2026-04-01"), []);

  assert.equal(
    randomPropFirmStartDate("2024-01-02", "2024-03-20", "2024-02-15", () => 0),
    "2024-01-15",
  );
  assert.equal(
    randomPropFirmStartDate("2024-01-02", "2024-03-20", "2024-02-15", () => 0.99),
    "2024-03-15",
  );
  // Si el azar cae en el mismo mes del ancla, salta al siguiente mes.
  assert.equal(
    randomPropFirmStartDate("2024-01-02", "2024-03-20", "2024-01-10", () => 0),
    "2024-02-10",
  );
  // Si el ancla está en el último mes, el salto vuelve al primer mes.
  assert.equal(
    randomPropFirmStartDate("2024-01-02", "2024-03-20", "2024-03-31", () => 0.99),
    "2024-01-31",
  );
  assert.equal(
    randomPropFirmStartDate("2024-02-01", "2024-02-29", "2024-01-31", () => 0),
    "2024-02-29",
  );
  assert.equal(
    randomPropFirmStartDate("2024-01-02", "2024-01-10", "2024-01-31", () => 0),
    "2024-01-10",
  );
  assert.equal(
    randomPropFirmStartDate("2024-01-02", "2024-01-10", "2024-01-05", () => 0.5),
    "2024-01-05",
  );
  assert.equal(randomPropFirmStartDate("fecha-mala", "2024-01-01", "2024-01-10"), null);
  assert.equal(randomPropFirmStartDate("2024-02-01", "2024-01-01", "2024-01-10"), null);
});

test("atajos de fecha: Día aleatorio elige un día operativo exacto y no repite el ancla si hay más opciones", () => {
  // Fechas con trades reales, duplicadas, desordenadas, demo e inválidas:
  // el sorteo solo puede devolver días operativos reales distintos y exactos.
  const trades = [
    { fecha_operativa: "2026-01-09", es_demo: false },
    { fecha_operativa: "2026-01-05", es_demo: false },
    { fecha_operativa: "2026-01-05", es_demo: false },
    { fecha_operativa: "2026-01-02", es_demo: false },
    { fecha_operativa: "2026-01-08", es_demo: true },
    { fecha_operativa: "2026-01-06T00:00:00.000Z", es_demo: false },
    { fecha_operativa: "fecha-invalida", es_demo: false },
    { fecha_operativa: "2026-02-30", es_demo: false },
  ];
  const days = propFirmOperatingDates(trades);
  assert.deepEqual(days, ["2026-01-02", "2026-01-05", "2026-01-06", "2026-01-09"]);
  assert.ok(days.every((day) => /^\d{4}-\d{2}-\d{2}$/.test(day)));
  assert.deepEqual(propFirmOperatingDates([]), []);
  assert.deepEqual(propFirmOperatingDates([{ fecha_operativa: "2026-01-08", es_demo: true }]), []);

  // Con el ancla dentro de la lista, se excluye y el resto se sorteable por igual.
  const withoutAnchor = ["2026-01-02", "2026-01-06", "2026-01-09"];
  assert.equal(randomPropFirmOperatingDay(days, "2026-01-05", () => 0), withoutAnchor[0]);
  assert.equal(randomPropFirmOperatingDay(days, "2026-01-05", () => 0.5), withoutAnchor[1]);
  assert.equal(randomPropFirmOperatingDay(days, "2026-01-05", () => 0.99), withoutAnchor[2]);
  for (const roll of [0, 0.1, 0.25, 0.5, 0.75, 0.999999999]) {
    const picked = randomPropFirmOperatingDay(days, "2026-01-05", () => roll);
    assert.ok(days.includes(picked), `pick inválido: ${picked}`);
    assert.notEqual(picked, "2026-01-05", `repitió el ancla con roll ${roll}`);
  }

  // Si el ancla no es un día operativo (p. ej. un trimestre), no se descarta nada.
  assert.equal(randomPropFirmOperatingDay(days, "2026-01-01", () => 0), "2026-01-02");
  assert.equal(randomPropFirmOperatingDay(days, "2026-01-01", () => 0.99), "2026-01-09");
  assert.equal(randomPropFirmOperatingDay(days, null, () => 0.5), "2026-01-06");
  assert.equal(randomPropFirmOperatingDay(days, "ancla-invalida", () => 0), "2026-01-02");
  // Un solo día operativo se devuelve aunque coincida con el ancla (no hay otra opción).
  assert.equal(randomPropFirmOperatingDay(["2026-01-05"], "2026-01-05", () => 0), "2026-01-05");
  // Extremos del azar y entradas inválidas.
  assert.equal(randomPropFirmOperatingDay(["2026-01-05", "2026-01-06"], null, () => 1), "2026-01-06");
  assert.equal(randomPropFirmOperatingDay(["2026-01-05", "2026-01-06"], null, () => -1), "2026-01-05");
  assert.equal(randomPropFirmOperatingDay(["2026-01-05", "2026-01-06"], null, () => Number.NaN), "2026-01-05");
  assert.equal(randomPropFirmOperatingDay([], "2026-01-05", () => 0), null);
  assert.equal(randomPropFirmOperatingDay(["no-es-fecha", "2026-02-30"], null, () => 0), null);
});

test("timeline: dos fases, approvals en su día, reinicio de balance y etapa de cada cierre", () => {
  const trades = Array.from({ length: 13 }, (_, index) =>
    makeTrade({
      id: `tl-w-${String(index).padStart(2, "0")}`,
      fecha_operativa: addPropFirmDays("2026-01-01", index),
      resultado_r: 1,
    }),
  );
  const result = simulate(trades, {
    phases: 2,
    phase1TargetPct: 8,
    phase2TargetPct: 5,
    maxDailyLossPct: 4,
    maxTotalLossPct: 8,
  });

  assert.equal(result.timeline.length, 13);
  assert.deepEqual(
    result.timeline.map((point) => point.date),
    Array.from({ length: 13 }, (_, index) => addPropFirmDays("2026-01-01", index)),
  );
  assert.deepEqual(
    result.timeline.map((point) => point.balance),
    [
      10_100, 10_200, 10_300, 10_400, 10_500, 10_600, 10_700, 10_800,
      10_100, 10_200, 10_300, 10_400, 10_500,
    ],
  );
  assert.deepEqual(
    result.timeline.map((point) => point.stage),
    [
      "fase-1", "fase-1", "fase-1", "fase-1", "fase-1", "fase-1", "fase-1", "fase-1",
      "fase-2", "fase-2", "fase-2", "fase-2", "fase-2",
    ],
  );
  assert.ok(result.timeline.every((point) => point.evaluation === true));
  assert.deepEqual(
    result.timeline.map((point) => point.phaseNumber),
    [1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2],
  );
  assert.deepEqual(
    result.timeline.map((point) => point.events.map((event) => event.type)),
    [
      [], [], [], [], [], [], [], ["fase-aprobada"],
      [], [], [], [], ["fase-aprobada"],
    ],
  );
  assert.deepEqual(result.timeline[7].events, [{ type: "fase-aprobada", phase: 1 }]);
  assert.deepEqual(result.timeline[12].events, [{ type: "fase-aprobada", phase: 2 }]);
  assert.ok(result.timeline.every((point) => point.tradesCount === 1));
  assert.ok(result.timeline.every((point) => point.dailyDrawdownPct === 0));
  assert.ok(result.timeline.every((point) => point.totalDrawdownPct === 0));
  assert.ok(result.timeline.every((point) => point.totalLossFloor === 9_200));
  // El día de aprobar Fase 1 el balance es el de cierre de la fase; la Fase 2
  // empieza al día siguiente con el capital reiniciado (10.100 en su primer día).
  assert.equal(result.timeline[7].balance, 10_800);
  assert.equal(result.timeline[8].balance, 10_100);
  // La última aprobación cierra con 10.500 y la fondeada abre al día siguiente
  // con el capital inicial, que es el `finalBalance` cuando no hay más trades.
  assert.equal(result.timeline[12].balance, 10_500);
  assert.equal(result.finalBalance, 10_000);
});

test("timeline: la quema en evaluación queda como «quemada», conserva la fase y registra su evento", () => {
  const trades = [
    makeTrade({ id: "tl-d1", fecha_operativa: "2026-03-02", resultado_r: 2 }),
    makeTrade({ id: "tl-d2", fecha_operativa: "2026-03-03", resultado_r: -4 }),
    makeTrade({ id: "tl-d3", fecha_operativa: "2026-03-04", resultado_r: -2 }),
    makeTrade({
      id: "tl-golpe",
      fecha_operativa: "2026-03-05",
      resultado_r: -4,
      sesion: "Noche (Asia)",
      asset: { simbolo: "US30", orden_intradia: 2 },
    }),
  ];
  const result = simulate(trades, {
    phases: 2,
    phase1TargetPct: 100,
    phase2TargetPct: 100,
    maxDailyLossPct: 4,
    maxTotalLossPct: 50,
  });

  assert.equal(result.outcome, "quemada");
  assert.equal(result.timeline.length, 4);
  assert.deepEqual(
    result.timeline.map((point) => point.balance),
    [10_200, 9_800, 9_600, 9_200],
  );
  assert.deepEqual(
    result.timeline.map((point) => point.stage),
    ["fase-1", "fase-1", "fase-1", "quemada"],
  );
  // El día de la quema sigue contando como día de evaluación de la Fase 1.
  assert.ok(result.timeline.every((point) => point.evaluation === true));
  assert.ok(result.timeline.every((point) => point.phaseNumber === 1));
  approx(result.timeline[1].dailyDrawdownPct, (400 / 10_200) * 100);
  approx(result.timeline[2].dailyDrawdownPct, (200 / 9_800) * 100);
  approx(result.timeline[3].dailyDrawdownPct, (400 / 9_600) * 100);
  approx(result.timeline[1].totalDrawdownPct, 2);
  approx(result.timeline[2].totalDrawdownPct, 4);
  approx(result.timeline[3].totalDrawdownPct, 8);
  assert.ok(result.timeline.every((point) => point.totalLossFloor === 5_000));
  assert.ok(result.timeline.every((point) => point.tradesCount === 1));
  assert.deepEqual(result.timeline[0].events, []);
  assert.deepEqual(result.timeline[3].events.map((event) => event.type), ["quema"]);
  const burn = result.timeline[3].events[0];
  assert.equal(burn.type, "quema");
  assert.deepEqual(burn.limitTypes, ["diaria"]);
  assert.equal(burn.assetLabel, "US30 · Noche (Asia)");
  approx(burn.dailyDrawdownPct, (400 / 9_600) * 100);
  approx(burn.totalDrawdownPct, 8);
  assert.equal(result.timeline[3].balance, result.finalBalance);
});

test("timeline: approvals, retiros y balance de cierre posterior al payout", () => {
  const trades = [
    ...Array.from({ length: 10 }, (_, index) =>
      makeTrade({ fecha_operativa: jan(index + 1), resultado_r: 1 }),
    ),
    makeTrade({ fecha_operativa: "2026-01-12", resultado_r: 2 }),
    makeTrade({ fecha_operativa: "2026-01-20", resultado_r: 3 }),
    makeTrade({ fecha_operativa: "2026-01-26", resultado_r: 1 }),
    makeTrade({ fecha_operativa: "2026-02-02", resultado_r: 2 }),
    makeTrade({ fecha_operativa: "2026-02-09", resultado_r: 0.5 }),
  ];
  const result = simulate(trades, {
    phases: 1,
    phase1TargetPct: 10,
    profitSplitPct: 80,
    payoutFrequency: "quincenal",
    feeRefund: 500,
    maxTotalLossPct: 50,
  });

  assert.equal(result.timeline.length, 15);
  const approval = result.timeline[9];
  assert.equal(approval.date, "2026-01-10");
  assert.equal(approval.balance, 11_000);
  assert.equal(approval.stage, "fase-1");
  assert.equal(approval.evaluation, true);
  assert.equal(approval.phaseNumber, 1);
  assert.deepEqual(approval.events, [{ type: "fase-aprobada", phase: 1 }]);

  const fundedPoints = result.timeline.slice(10);
  assert.ok(fundedPoints.every((point) => point.stage === "fondeada"));
  assert.ok(fundedPoints.every((point) => point.evaluation === false));
  assert.ok(fundedPoints.every((point) => point.phaseNumber === null));
  assert.deepEqual(
    fundedPoints.map((point) => point.balance),
    [10_200, 10_500, 10_000, 10_200, 10_000],
  );
  assert.deepEqual(
    fundedPoints.map((point) => point.events.map((event) => event.type)),
    [[], [], ["payout"], [], ["payout"]],
  );
  assert.ok(result.timeline.every((point) => point.totalLossFloor === 5_000));

  const firstPayoutDay = fundedPoints[2];
  assert.equal(firstPayoutDay.date, "2026-01-26");
  const firstEvent = firstPayoutDay.events[0];
  assert.equal(firstEvent.type, "payout");
  assert.equal(firstEvent.payoutNumber, 1);
  approx(firstEvent.grossProfit, 600);
  approx(firstEvent.traderShare, 480);
  assert.equal(firstEvent.refund, 500);
  approx(firstEvent.total, 980);
  approx(firstEvent.balanceBefore, 10_600);

  const secondEvent = fundedPoints[4].events[0];
  assert.equal(secondEvent.type, "payout");
  assert.equal(secondEvent.payoutNumber, 2);
  approx(secondEvent.grossProfit, 250);
  approx(secondEvent.traderShare, 200);
  assert.equal(secondEvent.refund, 0);
  approx(secondEvent.total, 200);
  approx(secondEvent.balanceBefore, 10_250);

  const payoutEvents = result.timeline
    .flatMap((point) => point.events)
    .filter((event) => event.type === "payout");
  assert.equal(payoutEvents.length, result.totalPayouts);
  assert.equal(result.timeline.at(-1).balance, result.finalBalance);
});

test("timeline: el piso trailing sigue al máximo y vuelve al capital tras el retiro", () => {
  const trades = [
    makeTrade({ fecha_operativa: "2026-01-01", resultado_r: 0 }),
    makeTrade({ fecha_operativa: "2026-01-10", resultado_r: 5 }),
    makeTrade({ fecha_operativa: "2026-01-15", resultado_r: 1 }),
    makeTrade({ fecha_operativa: "2026-01-16", resultado_r: -7 }),
  ];
  const result = simulate(trades, {
    phases: 0,
    payoutFrequency: "quincenal",
    totalDdType: "trailing",
    maxTotalLossPct: 8,
    maxDailyLossPct: 100,
    profitSplitPct: 80,
  });

  assert.equal(result.timeline.length, 4);
  assert.deepEqual(result.timeline.map((point) => point.balance), [10_000, 10_500, 10_000, 9_300]);
  assert.ok(result.timeline.every((point) => point.stage === "fondeada"));
  assert.ok(result.timeline.every((point) => point.evaluation === false));
  assert.ok(result.timeline.every((point) => point.phaseNumber === null));
  assert.deepEqual(result.timeline.map((point) => point.totalLossFloor), [9_200, 9_660, 9_752, 9_200]);
  approx(result.timeline[3].dailyDrawdownPct, 7);
  approx(result.timeline[3].totalDrawdownPct, 7);
  assert.deepEqual(result.timeline[0].events, []);
  assert.deepEqual(result.timeline[1].events, []);
  assert.equal(result.timeline[2].events.length, 1);
  assert.equal(result.timeline[2].events[0].type, "payout");
  assert.equal(result.timeline[2].events[0].payoutNumber, 1);
  approx(result.timeline[2].events[0].grossProfit, 600);
  approx(result.timeline[2].events[0].balanceBefore, 10_600);
  // El día del retiro el balance de cierre ya es el capital reiniciado, pero
  // el piso que estuvo activo durante la jornada fue 10.600 × 0,92.
  assert.equal(result.timeline[2].balance, 10_000);
  assert.equal(result.timeline[2].totalLossFloor, 9_752);
  assert.deepEqual(result.timeline[3].events, []);
});

test("timeline: quema ya fondeada, directo a fondeada y ausencia de datos", () => {
  const burnedTrades = [
    ...Array.from({ length: 8 }, (_, index) =>
      makeTrade({ fecha_operativa: addPropFirmDays("2026-01-01", index), resultado_r: 1 }),
    ),
    makeTrade({ fecha_operativa: "2026-01-12", resultado_r: 3 }),
    makeTrade({ fecha_operativa: "2026-01-23", resultado_r: 1 }),
    makeTrade({ fecha_operativa: "2026-02-02", resultado_r: -4 }),
    makeTrade({ fecha_operativa: "2026-02-20", resultado_r: 20 }),
  ];
  const burned = simulate(burnedTrades, {
    phases: 1,
    phase1TargetPct: 8,
    maxDailyLossPct: 4,
    maxTotalLossPct: 100,
    payoutFrequency: "quincenal",
    feeRefund: 500,
  });

  assert.equal(burned.timeline.length, 11);
  assert.equal(burned.timeline[7].balance, 10_800);
  assert.deepEqual(burned.timeline[7].events, [{ type: "fase-aprobada", phase: 1 }]);
  const jan23 = burned.timeline[9];
  assert.equal(jan23.date, "2026-01-23");
  assert.equal(jan23.stage, "fondeada");
  assert.equal(jan23.events[0].type, "payout");
  assert.equal(jan23.balance, 10_000);
  const last = burned.timeline[10];
  assert.equal(last.date, "2026-02-02");
  assert.equal(last.stage, "quemada");
  // Quemada ya fondeada: no pertenece a evaluación y no tiene fase.
  assert.equal(last.evaluation, false);
  assert.equal(last.phaseNumber, null);
  assert.equal(last.balance, 9_600);
  approx(last.dailyDrawdownPct, 4);
  approx(last.totalDrawdownPct, 4);
  assert.deepEqual(last.events.map((event) => event.type), ["quema"]);
  assert.deepEqual(last.events[0].limitTypes, ["diaria"]);
  assert.equal(last.events[0].assetLabel, "XAUUSD");
  assert.equal(burned.timeline.at(-1).balance, burned.finalBalance);
  // La operación del 20 de febrero ya no se procesa.
  assert.equal(burned.timeline.at(-1).date, "2026-02-02");

  const directTrades = [
    makeTrade({ fecha_operativa: "2026-01-05", resultado_r: 3 }),
    makeTrade({ fecha_operativa: "2026-01-30", resultado_r: 3 }),
    makeTrade({ fecha_operativa: "2026-02-04", resultado_r: 1 }),
  ];
  const direct = simulate(directTrades, {
    phases: 0,
    payoutFrequency: "mensual",
    profitSplitPct: 80,
  });
  assert.equal(direct.timeline.length, 3);
  assert.ok(direct.timeline.every((point) => point.stage === "fondeada"));
  assert.ok(direct.timeline.every((point) => point.evaluation === false));
  assert.ok(direct.timeline.every((point) => point.phaseNumber === null));
  const directPayout = direct.timeline[2];
  assert.equal(directPayout.date, "2026-02-04");
  assert.equal(directPayout.balance, 10_000);
  assert.deepEqual(directPayout.events.map((event) => event.type), ["payout"]);
  approx(directPayout.events[0].grossProfit, 700);
  approx(directPayout.events[0].traderShare, 560);
  approx(directPayout.events[0].balanceBefore, 10_700);

  assert.deepEqual(simulate([], {}).timeline, []);
  assert.deepEqual(
    simulate([makeTrade({ fecha_operativa: "2026-01-02", resultado_r: 5, es_demo: true })], {
      phases: 0,
    }).timeline,
    [],
  );
});

/* -------------------------------------------------------------------------- */
/*  Integración de la página /fondeo                                          */
/* -------------------------------------------------------------------------- */

test("/fondeo: página, navegación lateral, menú móvil y vista conectada al motor", () => {
  const page = readFileSync(
    new URL("../src/app/(app)/fondeo/page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(page, /PropFirmPageView/);
  assert.match(page, /Fondeo/i);

  const shell = readFileSync(
    new URL("../src/components/layout/AppShell.tsx", import.meta.url),
    "utf8",
  );

  // Bloque operativo: orden exacto de las pantallas que dependen de la cuenta.
  const primaryBlock = /const PRIMARY_NAV_ITEMS: NavItem\[\] = \[([\s\S]*?)\n\];/.exec(shell);
  assert.ok(primaryBlock, "AppShell sin bloque operativo PRIMARY_NAV_ITEMS");
  const primaryLabels = [...primaryBlock[1].matchAll(/label:\s*"([^"]+)"/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(primaryLabels, [
    "Panel",
    "Bitácora",
    "Calendario",
    "Cuentas",
    "Análisis",
    "Informes",
  ]);

  // Simulador Fondeo y Ajustes viven en Herramientas, tras el separador y con
  // el badge SIM en el simulador.
  const toolsBlock = /const TOOL_NAV_ITEMS: NavItem\[\] = \[([\s\S]*?)\n\];/.exec(shell);
  assert.ok(toolsBlock, "AppShell sin bloque de herramientas TOOL_NAV_ITEMS");
  assert.match(
    toolsBlock[1],
    /href:\s*"\/fondeo",\s*label:\s*"Simulador Fondeo",\s*icon:\s*Landmark,\s*badge:\s*"SIM"/,
  );
  assert.deepEqual(
    [...toolsBlock[1].matchAll(/label:\s*"([^"]+)"/g)].map((match) => match[1]),
    ["Simulador Fondeo", "Ajustes"],
  );
  assert.match(shell, /<hr className="[^"]*bg-line"[^>]*aria-hidden="true"[^>]*\/>/);
  assert.match(
    shell,
    /<MobileNavMenu[\s\S]*?items=\{PRIMARY_NAV_ITEMS\}[\s\S]*?secondaryItems=\{TOOL_NAV_ITEMS\}/,
  );

  // La barra inferior móvil conserva sus 5 accesos y no hereda las herramientas.
  assert.match(shell, /MOBILE_NAV_ITEMS[^=]*=\s*PRIMARY_NAV_ITEMS\.filter\(/);
  assert.match(
    shell,
    /MOBILE_NAV_ITEMS[^=]*=\s*PRIMARY_NAV_ITEMS\.filter\([\s\S]*?"\/informes"/,
  );
  assert.equal(primaryLabels.length - 1, 5);

  const mobileMenu = readFileSync(
    new URL("../src/components/layout/MobileNavMenu.tsx", import.meta.url),
    "utf8",
  );
  assert.match(mobileMenu, /secondaryItems/);
  assert.match(mobileMenu, /item\.badge/);
  assert.match(mobileMenu, /<hr className="[^"]*bg-line"[^>]*aria-hidden="true"[^>]*\/>/);

  const view = readFileSync(
    new URL("../src/components/funding/PropFirmPageView.tsx", import.meta.url),
    "utf8",
  );
  assert.match(view, /simulatePropFirm/);
  assert.match(view, /comparePropFirmRisk/);
  assert.match(view, /validatePropFirmConfig/);
  assert.match(view, /applyPropFirmPreset/);
  assert.match(view, /availableRange/);
  assert.match(view, /propFirmOperatingDates/);
  assert.match(view, /availableOperatingDates/);
  for (const marker of [
    "Simulador Independiente",
    "Usa tus trades reales de la Bitácora Maestra (no afecta ni depende de la cuenta activa)",
  ]) {
    assert.ok(view.includes(marker), `Vista /fondeo sin «${marker}»`);
  }

  const configurator = readFileSync(
    new URL("../src/components/funding/PropFirmConfigurator.tsx", import.meta.url),
    "utf8",
  );
  for (const marker of [
    "Fecha de inicio del challenge",
    "Inicio del historial",
    "−1 mes",
    "+1 mes",
    "Mes aleatorio",
    "Día aleatorio",
    "1er día de cada trimestre",
    "quarterStartDatesInRange",
    "addPropFirmMonths",
    "randomPropFirmStartDate",
    "randomPropFirmOperatingDay",
    "availableOperatingDates",
  ]) {
    assert.ok(configurator.includes(marker), `Configurador sin «${marker}»`);
  }

  const results = readFileSync(
    new URL("../src/components/funding/PropFirmResults.tsx", import.meta.url),
    "utf8",
  );
  const timelineIndex = results.indexOf("<PhaseTimeline");
  const chartIndex = results.indexOf("<PropFirmBalanceChart");
  const payoutsIndex = results.indexOf("<PayoutsCard");
  assert.ok(timelineIndex > -1 && chartIndex > timelineIndex, "gráfica después de la línea de tiempo");
  assert.ok(payoutsIndex > chartIndex, "gráfica justo debajo de la línea de tiempo");

  const chart = readFileSync(
    new URL("../src/components/funding/PropFirmBalanceChart.tsx", import.meta.url),
    "utf8",
  );
  for (const marker of [
    "Evolución de la cuenta",
    "Evolución completa",
    "Solo evaluación",
    "ReferenceLine",
    "totalLossFloor",
    "data-fondeo-chart-tooltip",
    "DD diario",
    "DD total",
    "Fase {event.phase} aprobada",
    "Retiro #",
    "Cuenta quemada",
  ]) {
    assert.ok(chart.includes(marker), `Gráfica sin «${marker}»`);
  }
});
