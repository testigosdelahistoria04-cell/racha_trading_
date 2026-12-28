import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPerformanceReportFilenameForReport,
  buildSystemPerformanceReport,
  formatReportR,
} from "../src/lib/performanceReport.ts";
import {
  renderPerformanceInfographic,
  REPORT_INFOGRAPHIC_MONTHLY_HEIGHT,
  REPORT_INFOGRAPHIC_MONTHLY_WIDTH,
  resolveReportPalette,
} from "../src/lib/reportInfographicCanvas.ts";
import { createCanvasContextMock } from "./helpers/canvasContextMock.mjs";

/* -------------------------------------------------------------------------- */
/*  Fixtures: dos sistemas completos con 12 activos/sesiones cada uno         */
/* -------------------------------------------------------------------------- */

const NOW = "2026-12-30T15:00:00.000Z"; // 30 dic 2026, 10:00 en Bogotá
const COP = { enabled: true, trm: 3427 };

const ASSET_DEFS = [
  { symbol: "XAUUSD", session: "Noche (Asia)" },
  { symbol: "XAUUSD", session: "Día (Europa/NY)" },
  { symbol: "UK100", session: "Día (Londres)" },
  { symbol: "BTCUSD", session: "Única" },
  { symbol: "ETHUSD", session: "Única" },
  { symbol: "US30", session: "Noche (Asia)" },
  { symbol: "NAS100", session: "Día (Europa/NY)" },
  { symbol: "EURUSD", session: "Día (Londres)" },
  { symbol: "GBPUSD", session: "Día (Londres)" },
  { symbol: "USDJPY", session: "Noche (Asia)" },
  { symbol: "SILVER", session: "Única" },
  { symbol: "OIL", session: "Única" },
];

const ASSETS = ASSET_DEFS.map((asset, index) => ({
  symbol: asset.symbol,
  session: asset.session,
  order: index + 1,
}));

const SYSTEMS = [
  { id: "sys-50", nombre: "Sistema 1:0.50", rr_objetivo: 0.5 },
  { id: "sys-75", nombre: "Sistema 1:0.75", rr_objetivo: 0.75 },
];

let sequence = 0;
function trade(
  system,
  assetIndex,
  date,
  resultR,
  { esDemo = false } = {},
) {
  sequence += 1;
  const configured = ASSET_DEFS[assetIndex];
  const is50 = system.id === SYSTEMS[0].id;
  return {
    id: `consolidated-${String(sequence).padStart(4, "0")}`,
    system_id: system.id,
    system_asset_id: (is50 ? 0 : 100) + assetIndex + 1,
    es_demo: esDemo,
    fecha_operativa: date,
    resultado_r: resultR,
    created_at: `${date}T12:00:${String(sequence % 60).padStart(2, "0")}.000Z`,
    sesion: configured.session,
    asset: { simbolo: configured.symbol, orden_intradia: assetIndex + 1 },
  };
}

const [SYS50, SYS75] = SYSTEMS;
const SYS50_TRADES = [
  trade(SYS50, 0, "2026-12-01", 0.5),
  trade(SYS50, 3, "2026-12-01", -0.25),
  trade(SYS50, 5, "2026-12-07", -0.5),
  trade(SYS50, 6, "2026-12-15", 1.0),
  trade(SYS50, 7, "2026-12-15", 0.5),
  trade(SYS50, 0, "2026-12-21", 0.5),
  trade(SYS50, 1, "2026-12-22", -0.25),
  trade(SYS50, 0, "2026-12-23", 0.5),
  trade(SYS50, 2, "2026-12-23", 0.75),
  trade(SYS50, 4, "2026-12-23", -0.25),
  trade(SYS50, 7, "2026-12-24", 1.0),
  trade(SYS50, 8, "2026-12-29", -0.5),
  trade(SYS50, 9, "2026-12-29", 0.5),
];
const SYS75_TRADES = [
  trade(SYS75, 0, "2026-12-01", 0.75),
  trade(SYS75, 1, "2026-12-01", -0.25),
  trade(SYS75, 2, "2026-12-07", 0.5),
  trade(SYS75, 3, "2026-12-15", -0.5),
  trade(SYS75, 4, "2026-12-15", 1.25),
  trade(SYS75, 5, "2026-12-21", 0.75),
  trade(SYS75, 6, "2026-12-22", -0.25),
  trade(SYS75, 7, "2026-12-23", 0.75),
  trade(SYS75, 8, "2026-12-23", -0.25),
  trade(SYS75, 9, "2026-12-23", 0.75),
  trade(SYS75, 10, "2026-12-24", -0.25),
  trade(SYS75, 11, "2026-12-29", 1.0),
];

// Operaciones demo y del otro sistema que nunca deben contaminar el informe.
const DEMO_TRADES = [
  trade(SYS50, 0, "2026-12-23", 10, { esDemo: true }),
  trade(SYS75, 7, "2026-12-23", -10, { esDemo: true }),
];
const ALL_TRADES = [...SYS50_TRADES, ...SYS75_TRADES, ...DEMO_TRADES];

function build(system, period, anchorDate, trades = ALL_TRADES) {
  return buildSystemPerformanceReport({
    trades,
    system,
    assets: ASSETS,
    period,
    anchorDate,
    now: NOW,
  });
}

function approx(actual, expected, epsilon = 1e-9, message = "") {
  assert.equal(typeof actual, "number", message);
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `${message ? `${message}: ` : ""}${actual} no es ≈ ${expected}`,
  );
}

const EXPECTED = {
  "sys-50": {
    daily: { totalR: 1.0, trades: 3, wins: 2, losses: 1, grossProfit: 1.25, grossLoss: 0.25 },
    weekly: { totalR: 2.25, trades: 6, wins: 4, losses: 2, grossProfit: 2.75, grossLoss: 0.5 },
    monthly: { totalR: 3.5, trades: 13, wins: 8, losses: 5, grossProfit: 5.25, grossLoss: 1.75 },
  },
  "sys-75": {
    daily: { totalR: 1.25, trades: 3, wins: 2, losses: 1, grossProfit: 1.5, grossLoss: 0.25 },
    weekly: { totalR: 1.5, trades: 6, wins: 3, losses: 3, grossProfit: 2.25, grossLoss: 0.75 },
    monthly: { totalR: 4.25, trades: 12, wins: 7, losses: 5, grossProfit: 5.75, grossLoss: 1.5 },
  },
};

/* -------------------------------------------------------------------------- */
/*  Builder: métricas exclusivas en R y sin contaminación de cuentas          */
/* -------------------------------------------------------------------------- */

for (const system of SYSTEMS) {
  test(`consolidado ${system.nombre}: Diario, Semanal y Mensual en R puro`, () => {
    const expected = EXPECTED[system.id];
    for (const period of ["daily", "weekly", "monthly"]) {
      const anchorDate =
        period === "daily" ? "2026-12-23" : period === "weekly" ? "2026-12-23" : "2026-12-15";
      const report = build(system, period, anchorDate);
      const want = expected[period];
      const label = `${system.nombre} · ${period}`;

      assert.equal(report.scope, "system", label);
      assert.equal(report.systemRr, system.rr_objetivo, label);
      assert.equal(report.systemName, system.nombre, label);
      assert.equal(report.accountName, system.nombre, label);
      assert.equal(report.currency, "R", label);
      assert.equal(report.axiSelect, null, `${label}: sin Axi Select`);
      assert.equal(report.propFirm, null, `${label}: sin Prop Firm`);
      assert.equal(report.returnPct, 0, `${label}: sin rendimiento porcentual de cuenta`);
      assert.equal(report.summary.returnPct, 0, label);
      assert.equal(report.summary.totalUsd, 0, `${label}: sin USD`);
      assert.equal(report.summary.grossProfitUsd, 0, label);
      assert.equal(report.summary.grossLossUsd, 0, label);
      assert.equal(report.breakdownLabel, "Por activo y sesión", label);

      // Demo y el otro sistema quedan fuera; todas las fechas del sistema entran.
      approx(report.summary.totalR, want.totalR, 1e-9, `${label}: total R`);
      assert.equal(report.summary.totalTrades, want.trades, `${label}: trades reales`);
      assert.equal(report.summary.wins, want.wins, `${label}: ganados`);
      assert.equal(report.summary.losses, want.losses, `${label}: perdidos`);
      approx(report.summary.grossProfitR, want.grossProfit, 1e-9, label);
      approx(report.summary.grossLossR, want.grossLoss, 1e-9, label);
      approx(
        report.summary.winRatePct,
        (want.wins / want.trades) * 100,
        1e-9,
        `${label}: win rate`,
      );

      // Rejilla / ranking completo: los 12 activos/sesiones, incluso sin trades.
      assert.equal(report.breakdown.length, 12, `${label}: sistema completo`);
      assert.equal(
        report.breakdown.reduce((sum, row) => sum + row.trades, 0),
        want.trades,
        `${label}: trades conciliados en el desglose`,
      );
      approx(
        report.breakdown.reduce((sum, row) => sum + row.resultR, 0),
        want.totalR,
        1e-9,
        `${label}: R conciliado en el desglose`,
      );
      assert.ok(
        report.breakdown.every((row) => row.resultUsd === 0),
        `${label}: el desglose no lleva dinero`,
      );
      for (let index = 1; index < report.breakdown.length; index += 1) {
        const previous = report.breakdown[index - 1];
        const current = report.breakdown[index];
        assert.ok(
          previous.resultR >= current.resultR,
          `${label}: ranking ordenado por R descendente`,
        );
      }

      if (period === "monthly") {
        const monthly = report.monthly;
        assert.ok(monthly, `${label}: analítica mensual`);
        assert.equal(monthly.equity.length, 31, label);
        approx(monthly.equity[30].cumulativeR, want.totalR, 1e-9, label);
        assert.ok(
          monthly.equity.every((point) => point.equityUsd === 0 && point.cumulativeUsd === 0),
          `${label}: la curva no usa dinero`,
        );
        assert.equal(monthly.netReturnPct, null, `${label}: sin retorno porcentual`);
        assert.equal(monthly.maxDrawdownPct, null, `${label}: sin drawdown porcentual`);
        assert.equal(monthly.winningDays + monthly.losingDays + monthly.flatDays, monthly.tradingDays);
        assert.equal(monthly.weeks.length, 5, label);
        approx(
          monthly.weeks.reduce((sum, week) => sum + week.resultR, 0),
          want.totalR,
          1e-9,
          `${label}: semanas conciliadas en R`,
        );
        assert.ok(
          monthly.weeks.every((week) => week.resultUsd === 0 && week.returnPct === 0),
          `${label}: semanas sin dinero ni retorno de cuenta`,
        );
        assert.ok(monthly.bestDay && monthly.worstDay && monthly.bestWinStreak, label);
        assert.ok(monthly.maxDrawdownR >= 0, `${label}: drawdown en R`);
        approx(monthly.profitFactor, want.grossProfit / want.grossLoss, 1e-9, label);
      } else {
        assert.equal(report.monthly, null, label);
      }
    }
  });
}

test("consolidado 1:0.50 · mensual: días, semanas, extremos, racha y drawdown en R", () => {
  const report = build(SYS50, "monthly", "2026-12-15");
  const monthly = report.monthly;
  assert.ok(monthly);

  assert.equal(monthly.winningDays, 5);
  assert.equal(monthly.losingDays, 2);
  assert.equal(monthly.flatDays, 1);
  assert.equal(monthly.tradingDays, 8);

  assert.equal(monthly.bestDay?.date, "2026-12-15");
  approx(monthly.bestDay?.resultR, 1.5);
  assert.equal(monthly.worstDay?.date, "2026-12-07");
  approx(monthly.worstDay?.resultR, -0.5);

  assert.equal(monthly.bestWinStreak?.length, 3);
  assert.equal(monthly.bestWinStreak?.startDate, "2026-12-15");
  assert.equal(monthly.bestWinStreak?.endDate, "2026-12-21");
  approx(monthly.bestWinStreak?.resultR, 2.0);

  approx(monthly.maxDrawdownR, 0.75);
  approx(monthly.weeks[0].resultR, -0.25);
  assert.equal(monthly.weeks[0].trades, 3);
  approx(monthly.weeks[2].resultR, 2.0);
  assert.equal(monthly.weeks[2].trades, 3);
  approx(monthly.weeks[3].resultR, 1.75);
  assert.equal(monthly.weeks[3].trades, 5);
  assert.equal(monthly.weeks[4].trades, 2);
});

test("consolidado 1:0.75 · mensual: drawdown, extremos y racha propios del sistema", () => {
  const report = build(SYS75, "monthly", "2026-12-15");
  const monthly = report.monthly;
  assert.ok(monthly);
  approx(monthly.maxDrawdownR, 0.5);
  approx(monthly.bestDay?.resultR, 1.25);
  assert.equal(monthly.bestDay?.date, "2026-12-23");
  approx(monthly.worstDay?.resultR, -0.25);
  assert.equal(monthly.worstDay?.date, "2026-12-22");
  assert.ok((monthly.bestWinStreak?.length ?? 0) >= 1);
});

test("consolidado: sin trades reales mantiene la rejilla completa y ceros en R", () => {
  const report = buildSystemPerformanceReport({
    trades: DEMO_TRADES,
    system: SYS50,
    assets: ASSETS,
    period: "daily",
    anchorDate: "2026-12-23",
    now: NOW,
  });
  assert.equal(report.hasActivity, false);
  assert.equal(report.summary.totalTrades, 0);
  assert.equal(report.summary.totalR, 0);
  assert.equal(report.summary.winRatePct, null);
  assert.equal(report.breakdown.length, 12);
  assert.ok(report.breakdown.every((row) => row.trades === 0 && row.resultR === 0));
});

test("nombre de archivo consolidado identifica el sistema y el período", () => {
  const daily = build(SYS50, "daily", "2026-12-23");
  const weekly = build(SYS75, "weekly", "2026-12-23");
  const monthly = build(SYS50, "monthly", "2026-12-15");
  assert.match(buildPerformanceReportFilenameForReport(daily), /consolidado-rr-0-5-diario-2026-12-23\.png$/);
  assert.match(
    buildPerformanceReportFilenameForReport(weekly),
    /consolidado-rr-0-75-semanal-2026-12-21_a_2026-12-27\.png$/,
  );
  assert.match(
    buildPerformanceReportFilenameForReport(monthly),
    /consolidado-rr-0-5-mensual-2026-12\.png$/,
  );
});

/* -------------------------------------------------------------------------- */
/*  Infografías: R puro, 12 activos, Día y Noche, Diario/Semanal/Mensual     */
/* -------------------------------------------------------------------------- */

const THEMES = [
  { id: "light", label: "Día" },
  { id: "dark", label: "Noche" },
];

const FORBIDDEN_TEXT = [
  "$",
  "TRM",
  "NETO RETIRABLE",
  "FONDEADA",
  "Axi Select",
  "Prop Firm",
  "PNL CUENTA BASE",
  "CAPITAL ASIGNADO",
  "ACTIVOS OPERADOS",
  "retorno del mes",
];

function assertPureRText(texts, label) {
  const joined = texts.join("\n");
  for (const forbidden of FORBIDDEN_TEXT) {
    assert.ok(
      !joined.includes(forbidden),
      `${label}: no debe contener «${forbidden}»\n${joined}`,
    );
  }
  assert.ok(
    !/\bUSD\b/.test(joined),
    `${label}: no debe hacer referencia a dólares\n${joined}`,
  );
  assert.ok(
    !/\bCOP\b/.test(joined),
    `${label}: no debe hacer referencia a pesos colombianos\n${joined}`,
  );
  assert.ok(
    !/\([+−-]\d[\d.,]*%\)/.test(joined),
    `${label}: no debe mostrar porcentaje de rendimiento de cuenta\n${joined}`,
  );
}

for (const system of SYSTEMS) {
  for (const period of ["daily", "weekly", "monthly"]) {
    for (const theme of THEMES) {
      test(`infografía consolidada ${system.nombre} · ${period} · ${theme.label}`, () => {
        const anchorDate =
          period === "daily" ? "2026-12-23" : period === "weekly" ? "2026-12-23" : "2026-12-15";
        const report = build(system, period, anchorDate);
        const label = `${system.nombre} · ${period} · ${theme.label}`;
        const ctx = createCanvasContextMock();
        const layout = renderPerformanceInfographic(ctx, report, {
          // Aunque la UI o algún consumidor pida dinero/COP, el consolidado es R puro.
          displayMode: "BOTH",
          pixelRatio: 3,
          cop: COP,
          theme: theme.id,
        });

        assert.equal(layout.theme, theme.id, label);
        assert.equal(layout.program, null, `${label}: sin subtarjeta de programa`);
        assert.equal(ctx._calls.save, ctx._calls.restore, `${label}: canvas balanceado`);
        assert.ok(ctx._calls.fillText.length > 20, `${label}: debe pintar texto`);
        assert.ok(ctx._calls.measureText.length > 20, `${label}: debe medir texto`);

        const palette = resolveReportPalette(theme.id);
        assert.equal(
          ctx._calls.fillRect[0].fillStyle,
          palette.background,
          `${label}: fondo del tema`,
        );
        assertPureRText(
          ctx._calls.fillText.map((call) => call.text),
          label,
        );

        if (period === "monthly") {
          assert.equal(layout.kind, "monthly", label);
          assert.equal(layout.width, REPORT_INFOGRAPHIC_MONTHLY_WIDTH, label);
          assert.equal(layout.height, REPORT_INFOGRAPHIC_MONTHLY_HEIGHT, label);
          assert.equal(layout.width, 1600, label);
          assert.equal(layout.height, 900, label);
          assert.ok(layout.scene.chart, `${label}: curva de equity en R`);
          assert.equal(layout.scene.chart.points.length, 31, label);
          assert.ok(
            layout.scene.chart.points.every((point, index) =>
              index === 0
                ? point.equityR === report.monthly.equity[0].cumulativeR
                : point.equityR === report.monthly.equity[index].cumulativeR,
            ),
            `${label}: la curva usa el acumulado en R`,
          );
          assert.equal(layout.scene.chart.hasActivity, true, label);

          const texts = layout.scene.texts.map((item) => item.text);
          const joined = texts.join("\n");
          for (const expected of [
            formatReportR(report.summary.totalR),
            "TOTAL OPERACIONES",
            "WIN RATE",
            "PROFIT FACTOR",
            "MAX DRAWDOWN DEL MES",
            "DÍAS OPERATIVOS",
            "EQUITY ACUMULADA · R",
            "DESGLOSE SEMANAL",
            "Semana 1",
            "Semana 2",
            "Semana 3",
            "Semana 4",
            "Semana 5",
            "RANKING POR ACTIVO / SESIÓN · R",
            "MEJOR DÍA",
            "PEOR DÍA",
            "MEJOR RACHA GANADORA",
            "CONSOLIDADO · 12 ACTIVOS / SESIONES",
          ]) {
            assert.ok(joined.includes(expected), `${label}: falta «${expected}»`);
          }
          assert.ok(
            texts.some((text) => text.startsWith("MAX DRAWDOWN") === false && /R$/.test(text)),
            `${label}: métricas en R`,
          );
          assert.ok(
            texts.includes(formatReportR(-Math.abs(report.monthly.maxDrawdownR))),
            `${label}: drawdown del mes en R`,
          );

          // Ranking completo: los 12 activos/sesiones y su R en la columna derecha.
          for (const row of report.breakdown) {
            assert.ok(joined.includes(row.label), `${label}: falta el activo «${row.label}»`);
          }

          // Todo el contenido cabe en la lámina 1600×900.
          for (const panel of layout.scene.panels) {
            assert.ok(panel.x >= 0 && panel.y >= 0, `${label}: panel fuera del lienzo`);
            assert.ok(panel.x + panel.width <= layout.width + 0.01, label);
            assert.ok(panel.y + panel.height <= layout.height + 0.01, label);
          }
          for (const item of layout.scene.texts) {
            assert.ok(item.x >= 0 && item.x <= layout.width + 0.01, label);
            assert.ok(item.y >= 0 && item.y + item.size <= layout.height + 0.01, label);
          }
        } else {
          assert.equal(layout.kind, "portrait", label);
          assert.equal(layout.heroSystemSubtitleText, "CONSOLIDADO · 12 ACTIVOS / SESIONES", label);
          assert.equal(layout.heroReturnPctText, "", `${label}: sin porcentaje de cuenta`);
          assert.equal(layout.rows.length, 12, `${label}: los 12 activos/sesiones`);
          assert.deepEqual(
            layout.kpiItems.map((item) => item.label),
            ["TRADES", "GANADOS", "PERDIDOS", "WIN RATE"],
            label,
          );

          // Rejilla holgada: filas de 50 px lógicos y 10 px de aire.
          for (const row of layout.rows) {
            assert.equal(row.height, 50, label);
            assert.ok(row.x >= 0 && row.x + row.width <= layout.width + 0.01, label);
            assert.ok(row.y >= 0 && row.y + row.height <= layout.height + 0.01, label);
          }
          if (layout.rows.length >= 2) {
            assert.equal(layout.rows[0].y, layout.rows[1].y, `${label}: dos columnas`);
            assert.ok(
              layout.rows[1].x - (layout.rows[0].x + layout.rows[0].width) >= 10,
              `${label}: aire horizontal`,
            );
          }
          if (layout.rows.length > 2) {
            const first = layout.rows[0];
            const secondRow = layout.rows[2];
            assert.ok(
              secondRow.y - (first.y + first.height) >= 10,
              `${label}: aire vertical entre filas`,
            );
          }

          const painted = ctx._calls.fillText.map((call) => call.text);
          assert.ok(
            painted.includes(formatReportR(report.summary.totalR)),
            `${label}: PnL neto en R pintado`,
          );
          assert.ok(
            painted.includes("CONSOLIDADO · 12 ACTIVOS / SESIONES"),
            `${label}: subtítulo del sistema pintado`,
          );
          for (const row of report.breakdown) {
            assert.ok(
              painted.some((text) => text.includes(formatReportR(row.resultR))),
              `${label}: R de «${row.label}» pintado`,
            );
          }
        }
      });
    }
  }
}

test("consolidado: Día y Noche cambian de paleta manteniendo la misma geometría", () => {
  for (const period of ["daily", "weekly", "monthly"]) {
    const anchorDate =
      period === "daily" ? "2026-12-23" : period === "weekly" ? "2026-12-23" : "2026-12-15";
    const report = build(SYS75, period, anchorDate);
    const lightCtx = createCanvasContextMock();
    const darkCtx = createCanvasContextMock();
    const light = renderPerformanceInfographic(lightCtx, report, {
      displayMode: "R",
      pixelRatio: 2,
      cop: COP,
      theme: "light",
    });
    const dark = renderPerformanceInfographic(darkCtx, report, {
      displayMode: "R",
      pixelRatio: 2,
      cop: COP,
      theme: "dark",
    });
    assert.equal(light.width, dark.width, period);
    assert.equal(light.height, dark.height, period);
    assert.notEqual(
      lightCtx._calls.fillRect[0].fillStyle,
      darkCtx._calls.fillRect[0].fillStyle,
      `${period}: las paletas deben diferir`,
    );
    if (period === "monthly") {
      assert.equal(light.scene.texts.length, dark.scene.texts.length, period);
    } else {
      assert.equal(light.rows.length, dark.rows.length, period);
      assert.deepEqual(light.rows.map((row) => row.y), dark.rows.map((row) => row.y), period);
    }
  }
});
