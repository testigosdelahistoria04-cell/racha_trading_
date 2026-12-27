import test from "node:test";
import assert from "node:assert/strict";
import { buildPerformanceReport } from "../src/lib/performanceReport.ts";
import {
  presentReportPreviewFrame,
  renderReportPreviewFrame,
} from "../src/components/reports/ReportInfographicCanvas.tsx";
import { createCanvasContextMock } from "./helpers/canvasContextMock.mjs";

/* -------------------------------------------------------------------------- */
/*  Fixtures                                                                  */
/* -------------------------------------------------------------------------- */

const NOW = "2026-12-27T15:00:00.000Z";
const COP = { enabled: true, trm: 3427 };
const PORTFOLIO = {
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

let sequence = 0;
function trade(date, resultR, { symbol = "XAUUSD", session = "Noche", order = 1 } = {}) {
  sequence += 1;
  return {
    id: `preview-trade-${String(sequence).padStart(4, "0")}`,
    system_asset_id: order,
    fecha_operativa: date,
    resultado_r: resultR,
    created_at: `${date}T12:00:${String(sequence % 60).padStart(2, "0")}.000Z`,
    sesion: session,
    asset: { simbolo: symbol, orden_intradia: order },
  };
}

const TRADES = [
  trade("2026-12-21", 0.5, { session: "Noche" }),
  trade("2026-12-22", -0.25, { symbol: "UK100", session: "Día (Europa/NY)" }),
  trade("2026-12-23", 1.25, { symbol: "XAUUSD", session: "Día", order: 2 }),
];

function buildReport(period, anchorDate) {
  return buildPerformanceReport({
    trades: TRADES,
    portfolio: PORTFOLIO,
    period,
    anchorDate,
    now: NOW,
  });
}

/* -------------------------------------------------------------------------- */
/*  DOM mínimo: canvas falsos con un contexto 2D completo                     */
/* -------------------------------------------------------------------------- */

function createFakeCanvas(label) {
  const context = createCanvasContextMock();
  let contextRequested = 0;
  return {
    label,
    width: 300,
    height: 150,
    _context: context,
    getContext(kind) {
      assert.equal(kind, "2d", "solo se usa el contexto 2D");
      contextRequested += 1;
      assert.ok(contextRequested >= 1);
      return context;
    },
    toDataURL() {
      throw new Error("esta prueba no debe codificar data URLs");
    },
    toBlob() {
      throw new Error("esta prueba no debe codificar blobs");
    },
  };
}

function installFakeDocument() {
  const created = [];
  const fakeDocument = {
    createElement(tagName) {
      assert.equal(tagName, "canvas", "el renderizador solo crea canvas");
      const canvas = createFakeCanvas(`offscreen-${created.length + 1}`);
      created.push(canvas);
      return canvas;
    },
  };
  const previousDocument = globalThis.document;
  globalThis.document = fakeDocument;
  return {
    created,
    restore() {
      if (previousDocument === undefined) delete globalThis.document;
      else globalThis.document = previousDocument;
    },
  };
}

/** Cola manual de requestAnimationFrame: demuestra en qué frame ocurre cada volcado. */
function createFrameScheduler() {
  const queue = new Map();
  let nextId = 1;
  return {
    requestFrame(callback) {
      const id = nextId;
      nextId += 1;
      queue.set(id, callback);
      return id;
    },
    cancelFrame(id) {
      queue.delete(id);
    },
    get pending() {
      return queue.size;
    },
    flushOne() {
      const next = queue.entries().next();
      if (next.done) return false;
      const [id, callback] = next.value;
      queue.delete(id);
      callback(0);
      return true;
    },
    flushAll(limit = 50) {
      let frames = 0;
      while (queue.size > 0) {
        frames += 1;
        assert.ok(frames <= limit, "demasiados rAF encadenados: posible bucle");
        this.flushOne();
      }
      return frames;
    },
  };
}

/* -------------------------------------------------------------------------- */
/*  Regresión: cambios consecutivos de altura, período y escala               */
/* -------------------------------------------------------------------------- */

test("vista previa: 1×→3× y Diario→Mensual→Diario dejan siempre el canvas visible dibujado y con dimensiones no nulas", () => {
  const fakeDocument = installFakeDocument();
  try {
    const dailyReport = buildReport("daily", "2026-12-21");
    const monthlyReport = buildReport("monthly", "2026-12-15");
    const targetCanvas = createFakeCanvas("visible");
    const targetContext = targetCanvas.getContext("2d");
    const scheduler = createFrameScheduler();

    const stages = [
      { name: "Diario 1×", report: dailyReport, pixelRatio: 1 },
      { name: "Diario 3×", report: dailyReport, pixelRatio: 3 },
      { name: "Mensual 3×", report: monthlyReport, pixelRatio: 3 },
      { name: "Diario 3× (regreso)", report: dailyReport, pixelRatio: 3 },
      { name: "Diario 1× (regreso)", report: dailyReport, pixelRatio: 1 },
    ];

    const seen = [];
    const drawCounts = [];

    for (const stage of stages) {
      const frame = renderReportPreviewFrame(stage.report, {
        displayMode: "BOTH",
        pixelRatio: stage.pixelRatio,
        cop: COP,
        theme: "dark",
      });

      // El frame se pinta en un canvas nuevo, nunca en el nodo visible.
      assert.notEqual(frame.canvas, targetCanvas, `${stage.name}: debe usar un canvas offscreen`);
      assert.equal(frame.pixelRatio, stage.pixelRatio);
      assert.ok(frame.layout.width > 0 && frame.layout.height > 0, `${stage.name}: layout lógico`);
      assert.equal(
        frame.canvas.width,
        Math.round(frame.layout.width * stage.pixelRatio),
        `${stage.name}: ancho físico del offscreen`,
      );
      assert.equal(
        frame.canvas.height,
        Math.round(frame.layout.height * stage.pixelRatio),
        `${stage.name}: alto físico del offscreen`,
      );
      assert.ok(frame.canvas.width > 0 && frame.canvas.height > 0, `${stage.name}: offscreen no nulo`);
      assert.ok(
        frame.canvas._context._calls.fillText.length > 20,
        `${stage.name}: el offscreen debe quedar realmente dibujado`,
      );
      assert.ok(
        frame.canvas._context._calls.fill > 10,
        `${stage.name}: el offscreen debe tener paneles pintados`,
      );

      const drawsBefore = targetContext._calls.drawImage.length;
      const clearsBefore = targetContext._calls.clearRect.length;
      let presented = 0;
      const errors = [];

      const cancel = presentReportPreviewFrame(
        targetCanvas,
        frame,
        {
          onPresented() {
            presented += 1;
          },
          onError(error) {
            errors.push(error);
          },
        },
        scheduler,
      );

      // Antes de los rAF el nodo visible permanece intacto.
      assert.equal(scheduler.pending, 1, `${stage.name}: primer rAF programado`);
      assert.equal(targetContext._calls.drawImage.length, drawsBefore, `${stage.name}: aún sin volcar`);
      assert.equal(presented, 0);

      // Primer rAF: fija width/height y hace el primer drawImage.
      assert.equal(scheduler.flushOne(), true);
      assert.equal(targetCanvas.width, frame.canvas.width, `${stage.name}: ancho visible tras resize`);
      assert.equal(targetCanvas.height, frame.canvas.height, `${stage.name}: alto visible tras resize`);
      assert.equal(targetContext._calls.drawImage.length, drawsBefore + 1);
      assert.equal(presented, 0, `${stage.name}: todavía falta la segunda pasada`);
      assert.equal(scheduler.pending, 1);

      // Segundo rAF: repite clearRect + drawImage (por si Chrome limpió el buffer).
      assert.equal(scheduler.flushOne(), true);
      assert.equal(targetContext._calls.drawImage.length, drawsBefore + 2);
      assert.ok(targetContext._calls.clearRect.length >= clearsBefore + 2);
      assert.equal(presented, 1, `${stage.name}: debe confirmarse tras la segunda pasada`);
      assert.deepEqual(errors, [], `${stage.name}: sin errores de presentación`);
      assert.equal(scheduler.pending, 0);
      assert.ok(targetCanvas.width > 0 && targetCanvas.height > 0, `${stage.name}: salida no nula`);

      const lastDraw = targetContext._calls.drawImage.at(-1);
      assert.equal(lastDraw.source, frame.canvas, `${stage.name}: se vuelca el frame más reciente`);
      assert.equal(lastDraw.source.width, targetCanvas.width);
      assert.equal(lastDraw.source.height, targetCanvas.height);
      assert.equal(lastDraw.dx, 0);
      assert.equal(lastDraw.dy, 0);

      cancel();
      seen.push({ ...stage, width: targetCanvas.width, height: targetCanvas.height });
      drawCounts.push(targetContext._calls.drawImage.length);
    }

    // Diario 1× → 3×: misma altura lógica, el triple de píxeles.
    assert.equal(seen[0].width, 450);
    assert.ok(seen[0].height > 0);
    assert.equal(seen[1].width, seen[0].width * 3);
    assert.equal(seen[1].height, seen[0].height * 3);
    assert.ok(seen[1].width > seen[0].width && seen[1].height > seen[0].height);

    // Diario 3× → Mensual 3×: cambia el período y la orientación completa.
    assert.equal(seen[2].width, 1600 * 3);
    assert.equal(seen[2].height, 900 * 3);
    assert.notEqual(seen[2].width, seen[1].width);
    assert.notEqual(seen[2].height, seen[1].height);

    // Mensual 3× → Diario 3× → Diario 1×: vuelve al alto vertical sin quedar en blanco.
    assert.equal(seen[3].width, 450 * 3);
    assert.equal(seen[3].height, seen[1].height);
    assert.ok(seen[3].height < seen[2].height);
    assert.equal(seen[4].width, 450);
    assert.equal(seen[4].height, seen[0].height);

    // Cada cambio dejó dos drawImage nuevos sobre el canvas visible; nunca se
    // dibujó texto directamente sobre él (todo llegó desde el canvas offscreen).
    for (let index = 1; index < drawCounts.length; index += 1) {
      assert.equal(drawCounts[index], drawCounts[index - 1] + 2, `etapa ${index}: doble volcado`);
    }
    assert.equal(targetContext._calls.fillText.length, 0, "el nodo visible solo recibe drawImage");
    assert.equal(targetContext._calls.stroke, 0, "el nodo visible no se usa como superficie de dibujo");
    // Los canvas offscreen creados por la prueba: 2 por frame (medida + pintura).
    assert.ok(fakeDocument.created.length >= stages.length * 2);
  } finally {
    fakeDocument.restore();
  }
});

test("vista previa: un frame obsoleto cancelado no pisa el último informe válido", () => {
  const fakeDocument = installFakeDocument();
  try {
    const dailyFrame = renderReportPreviewFrame(buildReport("daily", "2026-12-21"), {
      displayMode: "BOTH",
      pixelRatio: 1,
      cop: COP,
      theme: "dark",
    });
    const monthlyFrame = renderReportPreviewFrame(buildReport("monthly", "2026-12-15"), {
      displayMode: "BOTH",
      pixelRatio: 3,
      cop: COP,
      theme: "dark",
    });
    const targetCanvas = createFakeCanvas("visible");
    const targetContext = targetCanvas.getContext("2d");
    const scheduler = createFrameScheduler();

    // 1) El render viejo se cancela antes de su primer rAF: no debe pintar nada.
    let dailyPresented = 0;
    let monthlyPresented = 0;
    const cancelDailyBefore = presentReportPreviewFrame(
      targetCanvas,
      dailyFrame,
      { onPresented: () => { dailyPresented += 1; } },
      scheduler,
    );
    assert.equal(scheduler.pending, 1);
    cancelDailyBefore();
    assert.equal(scheduler.pending, 0);
    assert.equal(targetContext._calls.drawImage.length, 0);

    const cancelMonthlyFirst = presentReportPreviewFrame(
      targetCanvas,
      monthlyFrame,
      { onPresented: () => { monthlyPresented += 1; } },
      scheduler,
    );
    scheduler.flushAll();
    assert.equal(targetCanvas.width, monthlyFrame.canvas.width);
    assert.equal(targetCanvas.height, monthlyFrame.canvas.height);
    assert.equal(targetContext._calls.drawImage.at(-1).source, monthlyFrame.canvas);
    assert.equal(dailyPresented, 0, "el Diario obsoleto nunca se presentó");
    assert.equal(monthlyPresented, 1);

    // 2) El render viejo alcanza el primer rAF y luego llega el nuevo: el
    //    segundo rAF (confirmación) del viejo se cancela y gana el Mensual.
    const cancelDailyMidFlight = presentReportPreviewFrame(
      targetCanvas,
      dailyFrame,
      { onPresented: () => { dailyPresented += 1; } },
      scheduler,
    );
    assert.equal(scheduler.flushOne(), true);
    assert.equal(targetCanvas.width, dailyFrame.canvas.width, "primer rAF transitorio del Diario");
    cancelDailyMidFlight();
    assert.equal(scheduler.pending, 0, "el segundo rAF del Diario quedó cancelado");
    assert.equal(dailyPresented, 0, "el Diario cancelado no se confirma");

    const cancelMonthlySecond = presentReportPreviewFrame(
      targetCanvas,
      monthlyFrame,
      { onPresented: () => { monthlyPresented += 1; } },
      scheduler,
    );
    scheduler.flushAll();
    assert.equal(targetCanvas.width, monthlyFrame.canvas.width);
    assert.equal(targetCanvas.height, monthlyFrame.canvas.height);
    assert.equal(targetContext._calls.drawImage.at(-1).source, monthlyFrame.canvas);
    assert.equal(dailyPresented, 0);
    assert.equal(monthlyPresented, 2);

    cancelMonthlyFirst();
    cancelMonthlySecond();
    assert.equal(scheduler.pending, 0);
  } finally {
    fakeDocument.restore();
  }
});
