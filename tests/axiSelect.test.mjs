import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  AXI_SELECT_CUSTOM_PHASE,
  AXI_SELECT_PHASES,
  axiSelectBadgeLabel,
  axiSelectExample,
  buildAxiSelectProjection,
  buildAxiSelectProjectionForPortfolio,
  findAxiSelectPhasePreset,
  formatAxiMultiplier,
  formatAxiProfitShare,
  resolveAxiSelectSettings,
} from "../src/lib/axiSelect.ts";
import {
  buildPerformanceReport,
  formatReportMoney,
  formatReportMoneyAmount,
} from "../src/lib/performanceReport.ts";
import { calculateTradingAnalytics } from "../src/lib/tradingAnalytics.ts";
import { buildMonthlyReport } from "../src/lib/monthlyReport.ts";

function approx(actual, expected, epsilon = 1e-9, message = "") {
  assert.equal(typeof actual, "number", message);
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `${message ? `${message}: ` : ""}${actual} no es ≈ ${expected}`,
  );
}

/* -------------------------------------------------------------------------- */
/*  Fases, formato y normalización                                           */
/* -------------------------------------------------------------------------- */

test("Axi Select: fases y multiplicadores del programa", () => {
  assert.deepEqual(
    AXI_SELECT_PHASES.map((phase) => [
      phase.id,
      phase.multiplicador,
      phase.profitShare,
    ]),
    [
      ["Seed", 10, 0.4],
      ["Incubation", 10, 0.4],
      ["Acceleration", 25, 0.5],
      ["Pro", 40, 0.6],
      ["Pro 500", 50, 0.7],
      ["Pro M", 100, 0.8],
    ],
  );
  assert.equal(AXI_SELECT_PHASES[2].label, "Acceleration (25x · 50%)");
  assert.equal(findAxiSelectPhasePreset("Acceleration").multiplicador, 25);
  assert.equal(findAxiSelectPhasePreset("acceleration").id, "Acceleration");
  assert.equal(findAxiSelectPhasePreset("Personalizada"), null);
  assert.equal(findAxiSelectPhasePreset(null), null);
});

test("Axi Select: formato de multiplicador, Profit Share e insignia", () => {
  assert.equal(formatAxiMultiplier(25), "25x");
  assert.equal(formatAxiMultiplier(12.5), "12,5x");
  assert.equal(formatAxiProfitShare(0.5), "50%");
  assert.equal(formatAxiProfitShare(0.3333), "33,33%");
  assert.equal(formatAxiProfitShare(1), "100%");
  assert.equal(
    axiSelectBadgeLabel({ fase: "Acceleration", multiplicador: 25, profitShare: 0.5 }),
    "Axi Select · Fase Acceleration (25x · 50%)",
  );
  assert.equal(
    axiSelectBadgeLabel({ fase: null, multiplicador: 30, profitShare: 0.45 }),
    "Axi Select · Fase Personalizada (30x · 45%)",
  );
});

test("Axi Select: normaliza textos de Supabase y valores fuera de rango", () => {
  const settings = resolveAxiSelectSettings({
    es_axi_select: true,
    axi_fase: "  Acceleration  ",
    axi_multiplicador: "25",
    axi_profit_share: "0.5",
  });
  assert.deepEqual(settings, {
    activa: true,
    fase: "Acceleration",
    multiplicador: 25,
    profitShare: 0.5,
  });

  const fallback = resolveAxiSelectSettings({
    es_axi_select: true,
    axi_fase: "   ",
    axi_multiplicador: -5,
    axi_profit_share: 2,
  });
  assert.deepEqual(fallback, {
    activa: true,
    fase: null,
    multiplicador: 1,
    profitShare: 1,
  });
  assert.equal(resolveAxiSelectSettings({}).activa, false);
  assert.equal(resolveAxiSelectSettings(null).activa, false);
});

/* -------------------------------------------------------------------------- */
/*  Proyección: positivo, negativo y cero                                    */
/* -------------------------------------------------------------------------- */

test("Axi Select: $10 de PnL base con 25x y 50% son $250 de asignación y $125 netos", () => {
  const projection = buildAxiSelectProjection(
    { activa: true, fase: "Acceleration", multiplicador: 25, profitShare: 0.5 },
    { capitalBase: 1000, basePnlUsd: 10 },
  );
  assert.ok(projection);
  assert.equal(projection.fase, "Acceleration");
  assert.equal(projection.multiplicador, 25);
  assert.equal(projection.profitShare, 0.5);
  assert.equal(projection.badgeLabel, "Axi Select · Fase Acceleration (25x · 50%)");
  approx(projection.basePnlUsd, 10);
  approx(projection.capitalAsignacion, 25_000);
  approx(projection.pnlAsignacion, 250);
  approx(projection.gananciaNetaRetirable, 125);
  assert.equal(projection.esNegativo, false);
  assert.deepEqual(axiSelectExample(10, 25, 0.5), {
    base: 10,
    asignacion: 250,
    neto: 125,
  });
});

test("Axi Select: período negativo deja $0 retirable y conserva la pérdida en la cuenta base", () => {
  const projection = buildAxiSelectProjectionForPortfolio(
    {
      es_axi_select: true,
      axi_fase: "Acceleration",
      axi_multiplicador: 25,
      axi_profit_share: 0.5,
    },
    { capitalBase: 1000, basePnlUsd: -10 },
  );
  assert.ok(projection);
  approx(projection.basePnlUsd, -10);
  approx(projection.capitalAsignacion, 25_000);
  approx(projection.pnlAsignacion, -250);
  approx(projection.gananciaNetaRetirable, 0);
  assert.equal(projection.esNegativo, true);

  const zero = buildAxiSelectProjection(
    { activa: true, fase: "Acceleration", multiplicador: 25, profitShare: 0.5 },
    { capitalBase: 1000, basePnlUsd: 0 },
  );
  approx(zero.gananciaNetaRetirable, 0);
  assert.equal(zero.esNegativo, false);
});

test("Axi Select: cuenta no perteneciente al programa no produce proyección", () => {
  assert.equal(
    buildAxiSelectProjectionForPortfolio(
      { es_axi_select: false, axi_multiplicador: 25, axi_profit_share: 0.5 },
      { capitalBase: 1000, basePnlUsd: 100 },
    ),
    null,
  );
  assert.equal(
    buildAxiSelectProjectionForPortfolio(
      { es_axi_select: true, axi_fase: "Personalizada", axi_multiplicador: 12.5, axi_profit_share: 0 },
      { capitalBase: 1000, basePnlUsd: 100 },
    ).gananciaNetaRetirable,
    0,
  );
});

/* -------------------------------------------------------------------------- */
/*  Integración con Informes (/informes)                                     */
/* -------------------------------------------------------------------------- */

const NOW = "2026-12-25T15:00:00.000Z";

function reportTrade(resultR) {
  return {
    id: `axi-trade-${resultR}`,
    system_asset_id: 1,
    fecha_operativa: "2026-12-23",
    resultado_r: resultR,
    created_at: "2026-12-23T12:00:00.000Z",
    sesion: "Noche",
    asset: { simbolo: "XAUUSD", orden_intradia: 1 },
  };
}

function buildReport(resultR, axiOverrides = {}) {
  return buildPerformanceReport({
    trades: [reportTrade(resultR)],
    portfolio: {
      nombre: "Cuenta Axi",
      capital_base: 1000,
      riesgo_por_operacion: 0.01,
      interes_compuesto: false,
      moneda: "USD",
      es_axi_select: true,
      axi_fase: "Acceleration",
      axi_multiplicador: 25,
      axi_profit_share: 0.5,
      ...axiOverrides,
    },
    period: "daily",
    anchorDate: "2026-12-23",
    now: NOW,
  });
}

test("Informe diario Axi Select: proyecta el PnL del período y lo expone para la infografía", () => {
  const report = buildReport(1);
  approx(report.summary.totalUsd, 10);
  assert.ok(report.axiSelect);
  assert.equal(report.axiSelect.badgeLabel, "Axi Select · Fase Acceleration (25x · 50%)");
  approx(report.axiSelect.basePnlUsd, 10);
  approx(report.axiSelect.capitalAsignacion, 25_000);
  approx(report.axiSelect.pnlAsignacion, 250);
  approx(report.axiSelect.gananciaNetaRetirable, 125);
  assert.equal(report.axiSelect.esNegativo, false);
  assert.equal(formatReportMoney(report.axiSelect.gananciaNetaRetirable, "USD"), "+$125,00");
  assert.equal(formatReportMoneyAmount(report.axiSelect.capitalAsignacion, "USD"), "$25.000,00");
});

test("Informe diario Axi Select: en negativo muestra $0,00 retirable y el signo de la cuenta base", () => {
  const report = buildReport(-1);
  approx(report.summary.totalUsd, -10);
  assert.ok(report.axiSelect);
  assert.equal(report.axiSelect.esNegativo, true);
  approx(report.axiSelect.pnlAsignacion, -250);
  approx(report.axiSelect.gananciaNetaRetirable, 0);
  assert.equal(formatReportMoney(report.axiSelect.basePnlUsd, "USD"), "−$10,00");
  assert.equal(formatReportMoney(report.axiSelect.gananciaNetaRetirable, "USD"), "$0,00");
});

test("Informe Axi Select: una cuenta normal conserva axiSelect en null", () => {
  const report = buildReport(1, {
    es_axi_select: false,
    axi_fase: null,
    axi_multiplicador: 1,
    axi_profit_share: 1,
  });
  assert.equal(report.axiSelect, null);
  approx(report.summary.totalUsd, 10);
});

/* -------------------------------------------------------------------------- */
/*  Integración con el Reporte Ejecutivo mensual (PDF)                       */
/* -------------------------------------------------------------------------- */

const AXI_ASSET = {
  id: 1,
  system_id: "sys-axi",
  simbolo: "XAUUSD",
  rr_objetivo: 2,
  desplazamiento_dia: 0,
  orden_intradia: 1,
  activo_en_simulacion: true,
};

function buildMonthly(resultR) {
  const portfolio = {
    id: "p-axi",
    nombre: "Cuenta Axi",
    capital_base: 1000,
    riesgo_por_operacion: 0.01,
    interes_compuesto: false,
    moneda: "USD",
    max_daily_dd_pct: null,
    max_total_dd_pct: null,
    tipo_dd_total: "estatico",
    fecha_inicio: null,
    es_axi_select: true,
    axi_fase: "Acceleration",
    axi_multiplicador: 25,
    axi_profit_share: 0.5,
  };
  const trades = [
    {
      id: `monthly-axi-${resultR}`,
      system_id: "sys-axi",
      asset_id: 1,
      fecha_operativa: "2026-12-03",
      resultado_r: resultR,
      rr_planificado: 2,
      created_at: "2026-12-03T12:00:00.000Z",
      asset: { id: 1, simbolo: "XAUUSD", orden_intradia: 1 },
    },
  ];
  const analytics = calculateTradingAnalytics({
    trades,
    portfolio,
    assets: [AXI_ASSET],
    now: NOW,
  });
  return buildMonthlyReport({
    analytics,
    trades,
    portfolio,
    monthKey: "2026-12",
    now: NOW,
  });
}

test("Reporte mensual Axi Select: añade la proyección del mes al PDF", () => {
  const positive = buildMonthly(1);
  approx(positive.summary.totalUsd, 10);
  assert.ok(positive.axiSelect);
  assert.equal(positive.axiSelect.badgeLabel, "Axi Select · Fase Acceleration (25x · 50%)");
  approx(positive.axiSelect.capitalAsignacion, 25_000);
  approx(positive.axiSelect.pnlAsignacion, 250);
  approx(positive.axiSelect.gananciaNetaRetirable, 125);
  assert.equal(positive.axiSelect.esNegativo, false);

  const negative = buildMonthly(-1);
  approx(negative.summary.totalUsd, -10);
  assert.ok(negative.axiSelect);
  assert.equal(negative.axiSelect.esNegativo, true);
  approx(negative.axiSelect.pnlAsignacion, -250);
  approx(negative.axiSelect.gananciaNetaRetirable, 0);

  const empty = buildMonthly(0);
  assert.ok(empty.axiSelect);
  approx(empty.axiSelect.gananciaNetaRetirable, 0);
  assert.equal(empty.axiSelect.esNegativo, false);
});

test("Reporte mensual: una cuenta sin Axi Select no agrega el bloque", () => {
  const portfolio = {
    id: "p-normal",
    nombre: "Cuenta normal",
    capital_base: 1000,
    riesgo_por_operacion: 0.01,
    interes_compuesto: false,
    moneda: "USD",
    max_daily_dd_pct: null,
    max_total_dd_pct: null,
    tipo_dd_total: "estatico",
    fecha_inicio: null,
    es_axi_select: false,
    axi_fase: null,
    axi_multiplicador: 25,
    axi_profit_share: 0.5,
  };
  const trades = [
    {
      id: "monthly-normal",
      system_id: "sys-axi",
      asset_id: 1,
      fecha_operativa: "2026-12-03",
      resultado_r: 1,
      rr_planificado: 2,
      created_at: "2026-12-03T12:00:00.000Z",
      asset: { id: 1, simbolo: "XAUUSD", orden_intradia: 1 },
    },
  ];
  const analytics = calculateTradingAnalytics({ trades, portfolio, assets: [AXI_ASSET], now: NOW });
  const report = buildMonthlyReport({
    analytics,
    trades,
    portfolio,
    monthKey: "2026-12",
    now: NOW,
  });
  assert.equal(report.axiSelect, null);
});

/* -------------------------------------------------------------------------- */
/*  SQL: esquema y migración idempotente                                     */
/* -------------------------------------------------------------------------- */

test("SQL Axi Select: columnas en el esquema y migración segura e idempotente", () => {
  const schema = readFileSync(new URL("../schema_supabase.sql", import.meta.url), "utf8")
    .replace(/\s+/g, " ");
  const migration = readFileSync(
    new URL("../supabase/migration_axi_select.sql", import.meta.url),
    "utf8",
  );
  const migrationSql = migration.replace(/--[^\n]*/g, "");

  assert.match(schema, /es_axi_select boolean not null default false/i);
  assert.match(schema, /axi_fase text/i);
  assert.match(schema, /axi_multiplicador numeric\(10, 2\) not null default 1/i);
  assert.match(schema, /axi_profit_share numeric\(5, 4\) not null default 1/i);
  assert.match(schema, /check \(axi_multiplicador > 0\)/i);
  assert.match(schema, /check \(axi_profit_share >= 0 and axi_profit_share <= 1\)/i);

  assert.match(migration, /^begin;$/m);
  assert.match(migration, /notify pgrst, 'reload schema';\s*commit;\s*$/i);
  assert.equal(
    (migrationSql.match(/add column if not exists/gi) ?? []).length,
    4,
    "las cuatro columnas deben añadirse con ADD COLUMN IF NOT EXISTS",
  );
  assert.match(migrationSql, /add column if not exists es_axi_select boolean not null default false/i);
  assert.match(migrationSql, /add column if not exists axi_fase text/i);
  assert.match(migrationSql, /add column if not exists axi_multiplicador numeric\(10, 2\) not null default 1/i);
  assert.match(migrationSql, /add column if not exists axi_profit_share numeric\(5, 4\) not null default 1/i);
  assert.doesNotMatch(migrationSql, /\b(drop\s+table|truncate|delete\s+from|update\s+public)\b/i);
  assert.doesNotMatch(migrationSql, /insert\s+into/i);
});
