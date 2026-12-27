import assert from "node:assert/strict";

/* Mock reutilizable de CanvasRenderingContext2D para las pruebas de infografías. */

export function assertFinite(value, name) {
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

export function measureWidth(ctx, text, { size, weight = 650, family = "sans", tracking = 0 }) {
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
export function createCanvasContextMock() {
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
    drawImage: [],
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
    drawImage(source, dx, dy, dWidth, dHeight) {
      assert.ok(source && typeof source === "object", "drawImage espera un canvas de origen");
      assert.ok(source.width > 0 && source.height > 0, "el canvas de origen debe tener dimensiones > 0");
      assertFinite(dx, "drawImage.dx");
      assertFinite(dy, "drawImage.dy");
      if (dWidth !== undefined) assertFinite(dWidth, "drawImage.dWidth");
      if (dHeight !== undefined) assertFinite(dHeight, "drawImage.dHeight");
      calls.drawImage.push({ source, dx, dy, dWidth, dHeight });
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
