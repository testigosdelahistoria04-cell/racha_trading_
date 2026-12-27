import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPerformanceReport,
  formatReportMoney,
  formatReportR,
  formatReportSignedPercent,
} from "../src/lib/performanceReport.ts";
import {
  computeReportInfographicLayout,
  renderPerformanceInfographic,
  REPORT_INFOGRAPHIC_BOTTOM_PADDING,
  REPORT_INFOGRAPHIC_HORIZONTAL_PADDING,
  REPORT_INFOGRAPHIC_MONTHLY_HEIGHT,
  REPORT_INFOGRAPHIC_MONTHLY_WIDTH,
  REPORT_INFOGRAPHIC_SECTION_GAP,
  REPORT_INFOGRAPHIC_WIDTH,
  resolveReportPalette,
} from "../src/lib/reportInfographicCanvas.ts";

/* -------------------------------------------------------------------------- */
/*  Fixtures: 21/12/2026 con Axi Select (el caso que dejaba la vista vacía)   */
/* -------------------------------------------------------------------------- */

const NOW = "2026-12-27T15:00:00.000Z"; // 27 dic 2026, 10:00 en Bogotá
const COP = { enabled: true, trm: 3427 };

const AXI_PORTFOLIO = {
  nombre: "Cuenta Principal",
  capital_base: 3816,
  riesgo_por_operacion: 0.005,
  interes_compuesto: true,
  moneda: "USD",
  es_axi_select: true,
  axi_fase: "Seed",
  axi_multiplicador: 25,
  axi_profit_share: 0.5,
};

const PROP_FIRM_PORTFOLIO = {
  nombre: "Cuenta Fondeada",
  capital_base: 1000,
  riesgo_por_operacion: 0.01,
  interes_compuesto: false,
  moneda: "USD",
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
};

let sequence = 0;
function trade(date, resultR, { symbol = "XAUUSD", session = "Noche", order = 1, systemAssetId = order } = {}) {
  sequence += 1;
  return {
    id: `canvas-trade-${String(sequence).padStart(4, "0")}`,
    system_asset_id: systemAssetId,
    fecha_operativa: date,
    resultado_r: resultR,
    created_at: `${date}T12:00:${String(sequence % 60).padStart(2, "0")}.000Z`,
    sesion: session,
    asset: { simbolo: symbol, orden_intradia: order },
  };
}

const TRADES = [
  trade("2026-12-21", 0.5, { symbol: "XAUUSD", session: "Noche", order: 1, systemAssetId: 1 }),
  trade("2026-12-22", -0.25, { symbol: "UK100", session: "Día (Europa/NY)", order: 1, systemAssetId: 2 }),
  trade("2026-12-23", 1.25, { symbol: "XAUUSD", session: "Día", order: 2, systemAssetId: 3 }),
];

function buildReport({
  period = "daily",
  anchorDate = "2026-12-21",
  trades = TRADES,
  portfolio = AXI_PORTFOLIO,
} = {}) {
  return buildPerformanceReport({
    trades,
    portfolio,
    period,
    anchorDate,
    now: NOW,
  });
}

const SCENARIOS = [
  { name: "Diario 21/12/2026 (Axi Select)", period: "daily", anchorDate: "2026-12-21", kind: "portrait" },
  { name: "Diario 22/12/2026 (Axi Select)", period: "daily", anchorDate: "2026-12-22", kind: "portrait" },
  { name: "Semanal 21–27/12/2026 (Axi Select)", period: "weekly", anchorDate: "2026-12-23", kind: "portrait" },
  { name: "Mensual diciembre 2026 (Axi Select)", period: "monthly", anchorDate: "2026-12-15", kind: "monthly" },
];

const THEMES = [
  { id: "light", label: "Día" },
  { id: "dark", label: "Noche" },
];

const DISPLAY_MODES = ["R", "USD", "BOTH"];

/* -------------------------------------------------------------------------- */
/*  Mock completo de CanvasRenderingContext2D                                 */
/* -------------------------------------------------------------------------- */

function assertFinite(value, name) {
  assert.equal(typeof value, "number", `${name} debe ser numérico (recibido: ${typeof value})`);
  assert.ok(Number.isFinite(value), `${name} debe ser finito (recibido: ${value})`);
}

function styleFont(size, weight, family, tracking) {
  const familyCss =
    family === "mono"
      ? '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace'
      : '"Manrope Variable", "Manrope", ui-sans-serif, system-ui, sans-serif';
  return {
    font: `${weight} ${size}px ${familyCss}`,
    letterSpacing: tracking ? `${tracking}px` : "0px",
  };
}

function measureWidth(ctx, text, { size, weight = 650, family = "sans", tracking = 0 }) {
  const style = styleFont(size, weight, family, tracking);
  ctx.font = style.font;
  ctx.letterSpacing = style.letterSpacing;
  return ctx.measureText(text).width;
}

/**
 * Contexto 2D sintético y exigente: implementa todas las operaciones que usa
 * el renderizador (estado, trazados, degradados, texto, arcos, curvas, etc.) y
 * falla si algún ancho/radio es negativo, cero o no finito.
 */
function createCanvasContextMock() {
  const calls = {
    fillText: [],
    measureText: [],
    fillRect: [],
    clearRect: [],
    setTransform: [],
    arcTo: [],
    arc: [],
    roundRect: [],
    fill: 0,
    stroke: 0,
    save: 0,
    restore: 0,
    gradients: 0,
    setLineDash: [],
  };

  const parseFontSize = (font) => {
    const match = /(\d+(?:\.\d+)?)px/.exec(String(font));
    return match ? Number(match[1]) : 10;
  };

  const makeGradient = (kind, args) => {
    calls.gradients += 1;
    for (const value of args) assertFinite(value, `${kind}.argumento`);
    if (kind === "radial") {
      assert.ok(args[2] >= 0, `radio inicial del degradado radial negativo: ${args[2]}`);
      assert.ok(args[5] >= 0, `radio final del degradado radial negativo: ${args[5]}`);
    }
    const stops = [];
    return {
      stops,
      addColorStop(offset, color) {
        assert.ok(
          Number.isFinite(offset) && offset >= 0 && offset <= 1,
          `color stop fuera de rango: ${offset}`,
        );
        assert.equal(typeof color, "string");
        assert.ok(color.length > 0, "color stop vacío");
        stops.push({ offset, color });
      },
    };
  };

  const gradientLike = (value) =>
    value !== null && typeof value === "object" && typeof value.addColorStop === "function";

  const stack = [];
  const STATE_KEYS = [
    "font",
    "fillStyle",
    "strokeStyle",
    "lineWidth",
    "globalAlpha",
    "globalCompositeOperation",
    "letterSpacing",
    "textAlign",
    "textBaseline",
    "lineJoin",
    "lineCap",
  ];

  const ctx = {
    font: "10px sans-serif",
    fillStyle: "#000000",
    strokeStyle: "#000000",
    lineWidth: 1,
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    letterSpacing: "0px",
    textAlign: "left",
    textBaseline: "top",
    lineJoin: "miter",
    lineCap: "butt",
    _calls: calls,

    save() {
      calls.save += 1;
      const snapshot = {};
      for (const key of STATE_KEYS) snapshot[key] = ctx[key];
      stack.push(snapshot);
    },
    restore() {
      calls.restore += 1;
      const snapshot = stack.pop();
      if (!snapshot) return;
      for (const key of STATE_KEYS) ctx[key] = snapshot[key];
    },
    setTransform(a, b, c, d, e, f) {
      for (const [name, value] of Object.entries({ a, b, c, d, e, f })) {
        assertFinite(value, `setTransform.${name}`);
      }
      calls.setTransform.push([a, b, c, d, e, f]);
    },
    clearRect(x, y, width, height) {
      for (const [name, value] of Object.entries({ x, y, width, height })) {
        assertFinite(value, `clearRect.${name}`);
      }
      calls.clearRect.push({ x, y, width, height });
    },
    fillRect(x, y, width, height) {
      for (const [name, value] of Object.entries({ x, y, width, height })) {
        assertFinite(value, `fillRect.${name}`);
      }
      calls.fillRect.push({ x, y, width, height, fillStyle: ctx.fillStyle });
    },
    createLinearGradient(x0, y0, x1, y1) {
      return makeGradient("linear", [x0, y0, x1, y1]);
    },
    createRadialGradient(x0, y0, r0, x1, y1, r1) {
      return makeGradient("radial", [x0, y0, r0, x1, y1, r1]);
    },
    beginPath() {},
    closePath() {},
    moveTo(x, y) {
      assertFinite(x, "moveTo.x");
      assertFinite(y, "moveTo.y");
    },
    lineTo(x, y) {
      assertFinite(x, "lineTo.x");
      assertFinite(y, "lineTo.y");
    },
    rect(x, y, width, height) {
      for (const [name, value] of Object.entries({ x, y, width, height })) {
        assertFinite(value, `rect.${name}`);
      }
    },
    arcTo(x1, y1, x2, y2, radius) {
      for (const [name, value] of Object.entries({ x1, y1, x2, y2, radius })) {
        assertFinite(value, `arcTo.${name}`);
      }
      assert.ok(radius >= 0, `arcTo con radio negativo: ${radius}`);
      calls.arcTo.push({ x1, y1, x2, y2, radius });
    },
    arc(x, y, radius, startAngle, endAngle, counterclockwise = false) {
      for (const [name, value] of Object.entries({ x, y, radius, startAngle, endAngle })) {
        assertFinite(value, `arc.${name}`);
      }
      assert.ok(radius >= 0, `arc con radio negativo: ${radius}`);
      calls.arc.push({ x, y, radius, startAngle, endAngle, counterclockwise });
    },
    ellipse(x, y, radiusX, radiusY, rotation, startAngle, endAngle) {
      for (const [name, value] of Object.entries({ x, y, radiusX, radiusY, rotation, startAngle, endAngle })) {
        assertFinite(value, `ellipse.${name}`);
      }
      assert.ok(radiusX >= 0 && radiusY >= 0, "ellipse con radios negativos");
    },
    roundRect(x, y, width, height, radii = 0) {
      for (const [name, value] of Object.entries({ x, y, width, height })) {
        assertFinite(value, `roundRect.${name}`);
      }
      assert.ok(width > 0, `roundRect con ancho no positivo: ${width}`);
      assert.ok(height > 0, `roundRect con alto no positivo: ${height}`);
      const list = Array.isArray(radii) ? radii : [radii];
      for (const radius of list) {
        assertFinite(radius, "roundRect.radii");
        assert.ok(radius >= 0, `roundRect con radio negativo: ${radius}`);
      }
      calls.roundRect.push({ x, y, width, height, radii });
    },
    fill() {
      assert.ok(
        typeof ctx.fillStyle === "string" || gradientLike(ctx.fillStyle),
        "fillStyle inválido antes de fill()",
      );
      calls.fill += 1;
    },
    stroke() {
      assert.ok(typeof ctx.strokeStyle === "string" && ctx.strokeStyle.length > 0);
      assert.ok(Number.isFinite(ctx.lineWidth) && ctx.lineWidth > 0);
      calls.stroke += 1;
    },
    setLineDash(segments) {
      assert.ok(Array.isArray(segments), "setLineDash espera un array");
      for (const segment of segments) assertFinite(segment, "setLineDash.segmento");
      calls.setLineDash.push([...segments]);
    },
    fillText(text, x, y, maxWidth) {
      assert.equal(typeof text, "string");
      assertFinite(x, "fillText.x");
      assertFinite(y, "fillText.y");
      if (maxWidth !== undefined) {
        assertFinite(maxWidth, "fillText.maxWidth");
        assert.ok(maxWidth > 0, `fillText.maxWidth debe ser > 0 (recibido ${maxWidth} para «${text}»)`);
      }
      calls.fillText.push({
        text,
        x,
        y,
        maxWidth,
        font: ctx.font,
        fillStyle: ctx.fillStyle,
        textAlign: ctx.textAlign,
        textBaseline: ctx.textBaseline,
        letterSpacing: ctx.letterSpacing,
      });
    },
    measureText(text) {
      const source = String(text);
      const size = parseFontSize(ctx.font);
      const mono = /JetBrains|Mono/.test(ctx.font);
      const weight = Number(String(ctx.font).split(" ")[0]) || 400;
      let width = 0;
      for (const character of source) {
        width += (mono ? 0.61 : 0.55) * size * (character === " " ? 0.55 : 1);
      }
      if (weight >= 650) width *= 1.03;
      if (ctx.letterSpacing !== "0px") {
        width += Number.parseFloat(ctx.letterSpacing) * source.length;
      }
      assert.ok(Number.isFinite(width) && width >= 0, `measureText devolvió un ancho inválido: ${width}`);
      calls.measureText.push({ text: source, width, font: ctx.font, letterSpacing: ctx.letterSpacing });
      return { width };
    },
  };

  return ctx;
}

/* -------------------------------------------------------------------------- */
/*  Matriz de render real (mock completo): Diario 21 y 22, Semanal y Mensual  */
/* -------------------------------------------------------------------------- */

for (const scenario of SCENARIOS) {
  test(`renderPerformanceInfographic · ${scenario.name} · Día y Noche × R/USD/Ambos`, () => {
    const report = buildReport({ period: scenario.period, anchorDate: scenario.anchorDate });
    assert.equal(report.period, scenario.period);

    for (const theme of THEMES) {
      for (const displayMode of DISPLAY_MODES) {
        const label = `${scenario.name} · ${theme.label} · ${displayMode}`;
        const ctx = createCanvasContextMock();
        const layout = renderPerformanceInfographic(ctx, report, {
          displayMode,
          pixelRatio: 3,
          cop: COP,
          theme: theme.id,
        });

        assert.equal(layout.theme, theme.id, label);
        assert.ok(ctx._calls.fillText.length > 20, `${label}: debe pintar texto`);
        assert.ok(ctx._calls.measureText.length > 20, `${label}: debe medir texto`);
        assert.ok(ctx._calls.fill > 10, `${label}: debe pintar paneles`);
        assert.ok(ctx._calls.stroke > 0, `${label}: debe pintar bordes`);
        assert.ok(ctx._calls.gradients >= 2, `${label}: debe crear degradados`);
        assert.equal(ctx._calls.save, ctx._calls.restore, `${label}: estado de canvas desbalanceado`);

        // La paleta activa se aplica de verdad en cada tema.
        const palette = resolveReportPalette(theme.id);
        assert.equal(ctx._calls.fillRect[0].fillStyle, palette.background, `${label}: fondo del tema`);
        assert.equal(ctx._calls.fillRect[0].width, layout.width, `${label}: ancho de fondo`);
        assert.equal(ctx._calls.fillRect[0].height, layout.height, `${label}: alto de fondo`);

        // Ningún fillText/roundRect/arcTo/arc/gradiente recibió un ancho o radio inválido
        // (el propio mock lanza si ocurre). Comprobamos también los maxWidth usados.
        for (const call of ctx._calls.fillText) {
          assert.ok(call.maxWidth === undefined || call.maxWidth > 0, `${label}: maxWidth inválido`);
        }
        const widthCalls = ctx._calls.fillText.filter((call) => call.maxWidth !== undefined);
        if (scenario.kind === "portrait") {
          assert.ok(widthCalls.length > 0, `${label}: el Hero debe limitar el ancho del texto`);
        }
        assert.ok(ctx._calls.measureText.every((call) => Number.isFinite(call.width) && call.width >= 0));

        if (scenario.kind === "portrait") {
          assert.ok(layout.kind === "portrait");
          assert.equal(layout.width, REPORT_INFOGRAPHIC_WIDTH, label);
          assert.ok(layout.width >= 440 && layout.width <= 460, label);
          assert.equal(layout.width * 3, 1350, label);
          assert.ok(layout.height >= 560 && layout.height <= 720, `${label}: alto ${layout.height}`);
          assert.ok(Number.isFinite(layout.height) && layout.height > 0);

          // Márgenes exteriores e interiores más generosos.
          assert.equal(REPORT_INFOGRAPHIC_HORIZONTAL_PADDING, 24);
          assert.equal(layout.heroPadX, 16);
          assert.ok(layout.heroTop + layout.heroHeight <= layout.kpiTop);

          // Separación limpia de 20–26 px lógicos entre las secciones.
          const headerBottom = layout.dateY + layout.dateLines.length * layout.dateLineHeight;
          const lastRow = layout.rows.at(-1);
          const contentBottom = lastRow ? lastRow.y + lastRow.height : layout.empty.y + layout.empty.height;
          const gaps = {
            "cabecera→Hero": layout.heroTop - headerBottom,
            "Hero→KPIs": layout.kpiTop - (layout.heroTop + layout.heroHeight),
            "KPIs→DESGLOSE": layout.sectionTitleY - (layout.kpiTop + layout.kpiHeight),
            "desglose→pie": layout.footerTop - contentBottom,
          };
          for (const [name, gap] of Object.entries(gaps)) {
            assert.ok(gap >= 20 && gap <= 26, `${label}: separación ${name} = ${gap}`);
          }
          assert.equal(REPORT_INFOGRAPHIC_SECTION_GAP, 22);

          // Pie: divisoria, resumen, marca/estado y TRM con aire creciente.
          assert.ok(layout.footerSummaryY > layout.footerTop, `${label}: resumen bajo la divisoria`);
          assert.ok(layout.brandTop > layout.footerSummaryY + layout.footerSummarySize, `${label}: marca tras eficiencia`);
          assert.ok(layout.trmNoteY !== null, `${label}: TRM presente`);
          assert.ok(
            layout.trmNoteY > layout.brandTop + Math.max(layout.footerBrandMarkSize, layout.statusPill.height),
            `${label}: TRM separada de la marca`,
          );
          const footerBottom =
            layout.trmNoteY + layout.trmNoteLines.length * layout.trmNoteLineHeight;
          assert.ok(
            footerBottom + REPORT_INFOGRAPHIC_BOTTOM_PADDING <= layout.height + 0.5,
            `${label}: margen inferior del pie`,
          );

          // KPIs y filas con más padding/alto.
          assert.equal(layout.kpiHeight, 64);
          assert.equal(layout.kpiGap, 8);
          assert.equal(layout.rows.length > 0, true, label);
          for (const row of layout.rows) {
            assert.equal(row.height, displayMode === "BOTH" ? 46 : 42, label);
            assert.ok(row.height >= 42);
            assert.ok(row.width > 0);
          }
          if (layout.rows.length >= 3) {
            const [first, , third] = layout.rows;
            assert.ok(third.y - (first.y + first.height) >= 9, `${label}: aire entre filas de la rejilla`);
            assert.ok(layout.rows[1].x - (layout.rows[0].x + layout.rows[0].width) >= 9);
          }

          // Hero: la columna izquierda es positiva y el porcentaje cabe dentro.
          assert.ok(layout.heroLeftWidth > 0, `${label}: ancho de columna izquierda`);
          assert.ok(layout.heroMainSize > 0 && layout.heroReturnPctSize > 0, `${label}: tamaños de fuente`);
          const pctWidth = measureWidth(ctx, layout.heroReturnPctText, {
            size: layout.heroReturnPctSize,
            weight: 650,
            family: "sans",
            tracking: -0.2,
          });
          assert.ok(pctWidth > 0 && Number.isFinite(pctWidth), `${label}: ancho del porcentaje`);
          assert.ok(
            layout.heroReturnPctX >= layout.heroLeftX - 0.01,
            `${label}: el porcentaje no puede salir por la izquierda`,
          );
          assert.ok(
            layout.heroReturnPctX + pctWidth <= layout.heroLeftX + layout.heroLeftWidth + 0.01,
            `${label}: el porcentaje (${pctWidth}) se sale de la columna izquierda ` +
              `(${layout.heroReturnPctX} + ${pctWidth} > ${layout.heroLeftX + layout.heroLeftWidth})`,
          );
          assert.ok(
            layout.heroReturnPctY >= layout.heroTop &&
              layout.heroReturnPctY + layout.heroReturnPctSize <= layout.heroTop + layout.heroHeight + 0.01,
            `${label}: el porcentaje debe vivir dentro del Hero`,
          );
          assert.ok(
            ctx._calls.fillText.some(
              (call) =>
                call.text === layout.heroReturnPctText &&
                call.maxWidth === layout.heroLeftWidth &&
                call.font.includes(`650 ${layout.heroReturnPctSize}px`),
            ),
            `${label}: el porcentaje debe pintarse con auto-fit y maxWidth positivo`,
          );

          if (layout.program) {
            assert.ok(layout.program.width > 0 && layout.program.height > 0, label);
            assert.ok(layout.program.x >= layout.heroLeftX + layout.heroLeftWidth, `${label}: gap Hero`);
            assert.ok(
              layout.program.x - (layout.heroLeftX + layout.heroLeftWidth) >= 16,
              `${label}: separación columna izquierda ↔ subtarjeta`,
            );
            assert.ok(
              layout.heroReturnPctX + pctWidth <= layout.program.x,
              `${label}: el porcentaje no debe invadir la subtarjeta`,
            );
            assert.ok(
              layout.program.x + layout.program.width <= layout.width - REPORT_INFOGRAPHIC_HORIZONTAL_PADDING + 0.01,
              label,
            );
            for (const cell of layout.program.cells) {
              assert.ok(cell.width > 0 && cell.height > 0, `${label}: celda de programa`);
              assert.ok(cell.labelSize > 0 && cell.valueSize > 0, `${label}: fuentes del programa`);
              if (cell.copValue) assert.ok(cell.copSize > 0, `${label}: COP del programa`);
            }
            assert.ok(
              layout.program.y >= layout.heroTop &&
                layout.program.y + layout.program.height <= layout.heroTop + layout.heroHeight + 0.01,
              `${label}: subtarjeta dentro del Hero`,
            );
          }

          // Aire vertical del Hero respecto a ACTIVOS OPERADOS.
          const assetsBottom =
            layout.heroAssetsY + layout.heroAssetLines.length * layout.heroAssetLineHeight;
          assert.ok(layout.heroEyebrowY - layout.heroTop >= 18, `${label}: padding superior del Hero`);
          assert.ok(
            layout.heroTop + layout.heroHeight - assetsBottom >= 18,
            `${label}: padding inferior del Hero respecto a ACTIVOS OPERADOS`,
          );
        } else {
          assert.ok(layout.kind === "monthly");
          assert.equal(layout.width, REPORT_INFOGRAPHIC_MONTHLY_WIDTH);
          assert.equal(layout.height, REPORT_INFOGRAPHIC_MONTHLY_HEIGHT);
          assert.equal(layout.width, 1600);
          assert.equal(layout.height, 900);
          assert.ok(layout.scene.chart, `${label}: debe incluir la curva de equity`);
          const expectedPct = `(${formatReportSignedPercent(report.returnPct)})`;
          assert.ok(
            layout.scene.texts.some((item) => item.text === expectedPct),
            `${label}: el Hero mensual debe incluir su porcentaje`,
          );
          assert.ok(
            ctx._calls.fillText.some((call) => call.text === expectedPct),
            `${label}: el porcentaje mensual debe haberse pintado`,
          );
        }
      }
    }

    // Día y Noche deben cambiar de verdad la paleta, no solo el parámetro.
    const lightCtx = createCanvasContextMock();
    const darkCtx = createCanvasContextMock();
    renderPerformanceInfographic(lightCtx, report, {
      displayMode: "BOTH",
      pixelRatio: 3,
      cop: COP,
      theme: "light",
    });
    renderPerformanceInfographic(darkCtx, report, {
      displayMode: "BOTH",
      pixelRatio: 3,
      cop: COP,
      theme: "dark",
    });
    assert.notEqual(lightCtx._calls.fillRect[0].fillStyle, darkCtx._calls.fillRect[0].fillStyle, scenario.name);
  });
}

/* -------------------------------------------------------------------------- */
/*  Regresiones concretas                                                     */
/* -------------------------------------------------------------------------- */

test("regresión 21/12/2026 · Axi Select + Ambos: (+0,25%) cabe, el Hero respira y no hay anchos <= 0", () => {
  const report = buildReport({ period: "daily", anchorDate: "2026-12-21" });
  assert.ok(report.axiSelect, "el fixture debe llevar subtarjeta Axi Select");
  assert.equal(formatReportR(report.summary.totalR), "+0,50 R");
  assert.equal(formatReportMoney(report.summary.totalUsd, report.currency), "+$9,54");
  assert.equal(report.returnPct, 0.25);

  for (const theme of THEMES) {
    const ctx = createCanvasContextMock();
    const layout = renderPerformanceInfographic(ctx, report, {
      displayMode: "BOTH",
      pixelRatio: 3,
      cop: COP,
      theme: theme.id,
    });
    assert.equal(layout.kind, "portrait");
    assert.equal(layout.heroReturnPctText, "(+0,25%)");
    assert.ok(layout.program, "debe existir la subtarjeta de programa");
    assert.ok(layout.heroLeftWidth > 0);
    assert.ok(layout.heroReturnPctSize > 0);
    assert.ok(layout.program.width > 0 && layout.program.height > 0);

    const pctWidth = measureWidth(ctx, layout.heroReturnPctText, {
      size: layout.heroReturnPctSize,
      weight: 650,
      family: "sans",
      tracking: -0.2,
    });
    assert.ok(pctWidth > 0);
    assert.ok(pctWidth <= layout.heroLeftWidth);
    assert.ok(layout.heroReturnPctX + pctWidth <= layout.heroLeftX + layout.heroLeftWidth + 0.01);
    assert.ok(layout.heroReturnPctX + pctWidth <= layout.program.x);
    assert.ok(layout.program.x - (layout.heroLeftX + layout.heroLeftWidth) >= 16);

    // Todo fillText con maxWidth recibió un ancho estrictamente positivo.
    const bounded = ctx._calls.fillText.filter((call) => call.maxWidth !== undefined);
    assert.ok(bounded.length >= 5, "el Hero debe acotar sus textos con maxWidth");
    assert.ok(bounded.every((call) => Number.isFinite(call.maxWidth) && call.maxWidth > 0));
    assert.ok(ctx._calls.arcTo.every((call) => call.radius >= 0));
    assert.ok(ctx._calls.arc.every((call) => call.radius >= 0));

    // Más aire arriba/abajo del Hero y bajo ACTIVOS OPERADOS.
    const assetsBottom = layout.heroAssetsY + layout.heroAssetLines.length * layout.heroAssetLineHeight;
    assert.ok(layout.heroEyebrowY - layout.heroTop >= 18);
    assert.ok(layout.heroTop + layout.heroHeight - assetsBottom >= 18);
    assert.ok(layout.kpiTop - (layout.heroTop + layout.heroHeight) === REPORT_INFOGRAPHIC_SECTION_GAP);
    assert.ok(layout.kpiTop - (layout.heroTop + layout.heroHeight) >= 20);
    assert.ok(layout.kpiTop - (layout.heroTop + layout.heroHeight) <= 26);

    // La subtarjeta queda centrada con su propio aire interior.
    assert.ok(layout.program.y - layout.heroTop >= 18);
    assert.ok(
      layout.heroTop + layout.heroHeight - (layout.program.y + layout.program.height) >= 18,
    );
  }
});

test("Prop Firm + Ambos: el porcentaje también se auto-ajusta dentro del Hero (Día y Noche)", () => {
  const report = buildReport({
    period: "daily",
    anchorDate: "2026-12-21",
    portfolio: PROP_FIRM_PORTFOLIO,
  });
  assert.ok(report.propFirm, "el fixture debe llevar subtarjeta Prop Firm");

  for (const theme of THEMES) {
    const ctx = createCanvasContextMock();
    const layout = renderPerformanceInfographic(ctx, report, {
      displayMode: "BOTH",
      pixelRatio: 3,
      cop: COP,
      theme: theme.id,
    });
    assert.equal(layout.kind, "portrait");
    assert.ok(layout.program);
    assert.ok(layout.heroLeftWidth > 0);
    assert.ok(layout.heroReturnPctSize > 0);
    const pctWidth = measureWidth(ctx, layout.heroReturnPctText, {
      size: layout.heroReturnPctSize,
      weight: 650,
      family: "sans",
      tracking: -0.2,
    });
    assert.ok(pctWidth > 0);
    assert.ok(layout.heroReturnPctX >= layout.heroLeftX);
    assert.ok(layout.heroReturnPctX + pctWidth <= layout.heroLeftX + layout.heroLeftWidth + 0.01);
    assert.ok(layout.heroReturnPctX + pctWidth <= layout.program.x);
    assert.ok(ctx._calls.fillText.every((call) => call.maxWidth === undefined || call.maxWidth > 0));
  }
});

test("auto-fit del porcentaje: con montos largos reduce la fuente y nunca usa maxWidth <= 0", () => {
  // Interés compuesto con capital medio: el importe en USD ocupa casi toda la
  // columna y obliga a auto-ajustar el porcentaje de la línea secundaria.
  const bigPortfolio = {
    ...AXI_PORTFOLIO,
    capital_base: 100000,
    riesgo_por_operacion: 0.01,
    interes_compuesto: false,
  };
  const report = buildReport({
    period: "daily",
    anchorDate: "2026-12-21",
    portfolio: bigPortfolio,
    trades: [trade("2026-12-21", 0.5, { session: "Noche" })],
  });
  for (const theme of THEMES) {
    for (const displayMode of DISPLAY_MODES) {
      const ctx = createCanvasContextMock();
      const layout = renderPerformanceInfographic(ctx, report, {
        displayMode,
        pixelRatio: 3,
        cop: { enabled: true, trm: 3427 },
        theme: theme.id,
      });
      assert.equal(layout.kind, "portrait");
      assert.ok(layout.heroReturnPctSize > 0, `${theme.id}/${displayMode}`);
      assert.ok(layout.program);
      if (displayMode === "BOTH") {
        // El importe en USD deja poco hueco junto al número principal: el
        // porcentaje se reduce respecto a su tamaño preferido (auto-fit).
        assert.ok(layout.heroSecondarySize !== null);
        const preferredPctSize = Math.max(9.5, Math.min(12.5, layout.heroSecondarySize * 0.62));
        assert.ok(
          layout.heroReturnPctSize < preferredPctSize,
          `${theme.id}/${displayMode}: debe auto-ajustarse (${layout.heroReturnPctSize} < ${preferredPctSize})`,
        );
        assert.ok(layout.heroReturnPctSize >= 8);
      }
      const pctWidth = measureWidth(ctx, layout.heroReturnPctText, {
        size: layout.heroReturnPctSize,
        weight: 650,
        family: "sans",
        tracking: -0.2,
      });
      assert.ok(pctWidth > 0);
      assert.ok(
        layout.heroReturnPctX + pctWidth <= layout.heroLeftX + layout.heroLeftWidth + 0.01,
        `${theme.id}/${displayMode}: el texto auto-ajustado debe caber`,
      );
      assert.ok(layout.heroReturnPctX + pctWidth <= layout.program.x);
      assert.ok(ctx._calls.fillText.every((call) => call.maxWidth === undefined || call.maxWidth > 0));
    }
  }
});

test("computeReportInfographicLayout no depende del dibujo y mantiene las dimensiones base", () => {
  const report = buildReport({ period: "daily", anchorDate: "2026-12-21" });
  const ctx = createCanvasContextMock();
  const layout = computeReportInfographicLayout(ctx, report, {
    displayMode: "BOTH",
    cop: COP,
    theme: "dark",
  });
  assert.equal(layout.width, REPORT_INFOGRAPHIC_WIDTH);
  assert.equal(layout.heroLeftWidth, 132);
  assert.equal(layout.program?.x, 190);
  assert.equal(layout.program?.width, 220);
  assert.ok(ctx._calls.fillText.length === 0, "medir no debe pintar texto");
});

// Mantiene el mock honesto: si el renderizador cambia y empieza a usar una
// primitiva nueva, estas pruebas avisan en lugar de asumir que existe.
test("el mock cubre todas las claves de texto/medida usadas por el renderizador", () => {
  const ctx = createCanvasContextMock();
  for (const method of [
    "save",
    "restore",
    "setTransform",
    "clearRect",
    "fillRect",
    "createLinearGradient",
    "createRadialGradient",
    "beginPath",
    "closePath",
    "moveTo",
    "lineTo",
    "arcTo",
    "arc",
    "roundRect",
    "fill",
    "stroke",
    "setLineDash",
    "fillText",
    "measureText",
  ]) {
    assert.equal(typeof ctx[method], "function", `falta ${method} en el mock`);
  }
  for (const property of [
    "font",
    "fillStyle",
    "strokeStyle",
    "lineWidth",
    "globalAlpha",
    "globalCompositeOperation",
    "letterSpacing",
    "textAlign",
    "textBaseline",
    "lineJoin",
    "lineCap",
  ]) {
    assert.ok(property in ctx, `falta ${property} en el mock`);
  }
});
