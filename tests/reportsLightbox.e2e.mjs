import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright-core";
import {
  buildSessionCookie,
  findChromeExecutable,
  startFakeSupabase,
  startNextDev,
} from "./e2e/support.mjs";

/**
 * /informes en Chrome real con Supabase simulado local.
 *
 * Contrato verificado:
 *   · Diario, Semanal y Mensual comparten la misma estructura: rail completo
 *     de 254 px, mismo grid de configuración + vista previa y mismos anchos.
 *   · No existe el selector RESULTADOS PRINCIPALES (R / USD / Ambos).
 *   · Cuenta activa genera la infografía en Ambos (R + USD + COP activo).
 *   · Consolidado por Sistema se mantiene en R puro (sin USD ni COP).
 *   · Mensual ofrece «Ampliar a pantalla completa» debajo de la vista previa.
 *   · El visor es un diálogo fijo z-50 a pantalla completa, con canvas 3×
 *     (4800×2700), navegación de meses, Escape y «Volver a vista normal».
 *   · Funciona en Día/Noche y en móvil (barra táctil, sin overflow).
 */

const chromeExecutable = findChromeExecutable();

const MONTH_NAMES_ES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

function bogotaToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type) => parts.find((entry) => entry.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function shiftMonthKey(monthKey, delta) {
  const [year, month] = monthKey.split("-").map(Number);
  const total = year * 12 + (month - 1) + delta;
  const nextYear = Math.floor(total / 12);
  const nextMonth = ((total % 12) + 12) % 12 + 1;
  return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}`;
}

function monthLabelFromKey(monthKey) {
  const [year, month] = monthKey.split("-").map(Number);
  return `${MONTH_NAMES_ES[month - 1]} ${year}`;
}

function buildReportFixtures() {
  const today = bogotaToday();
  const [year, month] = today.split("-").map(Number);
  const currentMonth = today.slice(0, 7);
  const previousMonth =
    month === 1
      ? `${year - 1}-12`
      : `${year}-${String(month - 1).padStart(2, "0")}`;
  const currentStart = `${currentMonth}-01`;
  const previousStart = `${previousMonth}-01`;

  const system = {
    id: "sys-1",
    nombre: "Sistema 1:0.5",
    rr_objetivo: 0.5,
    activo: true,
  };
  const asset = { id: 1, simbolo: "XAUUSD" };
  const configuredSession = {
    id: 1,
    sesion: "Única",
    desplazamiento_dia: 0,
    orden_intradia: 1,
  };

  function trade(id, date, resultR, createdAt) {
    return {
      id,
      system_id: "sys-1",
      asset_id: 1,
      system_asset_id: 1,
      fecha_operativa: date,
      resultado_r: resultR,
      rr_planificado: 0.5,
      etiqueta_ejecucion: null,
      notas: null,
      created_at: createdAt,
      es_demo: false,
      asset,
      system,
      system_asset: configuredSession,
    };
  }

  return {
    portfolios: [
      {
        id: "p-e2e",
        nombre: "Cuenta E2E",
        capital_base: 10000,
        riesgo_por_operacion: 0.01,
        interes_compuesto: false,
        moneda: "USD",
        max_daily_dd_pct: null,
        max_total_dd_pct: null,
        tipo_dd_total: "estatico",
        es_demo: false,
        fecha_inicio: null,
        es_axi_select: false,
        axi_fase: null,
        axi_multiplicador: 1,
        axi_profit_share: 1,
        es_prop_firm: false,
        created_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    portfolio_rules: [
      {
        id: 1,
        portfolio_id: "p-e2e",
        system_id: "sys-1",
        asset_id: 1,
        system_asset_id: 1,
        incluido_en_simulacion: true,
        created_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    trades: [
      trade(
        "e2e-report-trade-1",
        previousStart,
        0.5,
        `${previousStart}T12:00:00.000Z`,
      ),
      trade(
        "e2e-report-trade-2",
        currentStart,
        1.5,
        `${currentStart}T12:00:01.000Z`,
      ),
      trade(
        "e2e-report-trade-3",
        currentStart,
        -0.5,
        `${currentStart}T12:00:02.000Z`,
      ),
    ],
  };
}

async function settle(page) {
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(null)));
      }),
  );
}

async function waitForPreview(page) {
  await page.waitForFunction(
    () =>
      document
        .querySelector("[data-report-preview] figure")
        ?.getAttribute("aria-busy") === "false",
    undefined,
    { timeout: 60_000 },
  );
  await settle(page);
}

async function waitForLightboxFrame(page, monthAnchor, frameFragment = "") {
  await page.waitForFunction(
    ({ anchor, fragment }) => {
      const canvas = document.querySelector("[data-report-lightbox] canvas");
      if (!canvas) return false;
      const frame = canvas.getAttribute("data-report-lightbox-frame") ?? "";
      return (
        canvas.getAttribute("aria-busy") === "false" &&
        frame.includes(`:${anchor}:`) &&
        frame.includes(fragment)
      );
    },
    { anchor: monthAnchor, fragment: frameFragment },
    { timeout: 60_000 },
  );
  await settle(page);
}

async function openReports(page, baseUrl) {
  await page.goto(`${baseUrl}/informes`, { waitUntil: "domcontentloaded" });
  await page
    .getByRole("tab", { name: "Mensual", exact: true })
    .waitFor({ state: "visible", timeout: 90_000 });
  await page
    .locator("[data-report-preview] canvas")
    .first()
    .waitFor({ state: "visible", timeout: 60_000 });
  await waitForPreview(page);
}

function readState(page) {
  return page.evaluate(() => {
    const box = (element) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      };
    };
    const aside = document.querySelector("aside");
    const main = document.querySelector("#contenido-principal");
    const config = document.querySelector("[data-report-config]");
    const preview = document.querySelector("[data-report-preview]");
    const previewFigure = preview?.querySelector("figure") ?? null;
    const previewCanvas = preview?.querySelector("canvas") ?? null;
    const expand = document.querySelector("[data-report-expand]");
    const summary = document.querySelector('[aria-label="Resumen del período"]');
    const mobileNav = document.querySelector(".mobile-nav");
    const lightbox = document.querySelector("[data-report-lightbox]");
    const lightboxStyle = lightbox ? getComputedStyle(lightbox) : null;
    const lightboxStage = lightbox?.querySelector("[data-lightbox-stage]") ?? null;
    const lightboxCanvas = lightbox?.querySelector("canvas") ?? null;
    const controls = lightbox?.querySelector("[data-lightbox-controls]") ?? null;
    const buttons = lightbox
      ? Array.from(lightbox.querySelectorAll("button")).map((button) => ({
          name: button.getAttribute("aria-label") || button.textContent?.trim() || "",
          disabled: button.disabled,
          box: box(button),
        }))
      : [];
    const active = document.activeElement;

    return {
      asideDisplay: aside ? getComputedStyle(aside).display : null,
      asideWidth: aside ? aside.getBoundingClientRect().width : null,
      main: box(main),
      config: box(config),
      preview: box(preview),
      previewFigure: box(previewFigure),
      previewCanvas: box(previewCanvas),
      canvasText: previewCanvas?.textContent ?? "",
      figureBusy: previewFigure?.getAttribute("aria-busy") ?? null,
      expand: box(expand),
      expandText: expand?.textContent?.trim() ?? null,
      expandIcons: expand ? expand.querySelectorAll("svg").length : 0,
      summaryText: summary?.textContent?.trim() ?? null,
      lightbox:
        lightbox && lightboxStyle
          ? {
              role: lightbox.getAttribute("role"),
              ariaModal: lightbox.getAttribute("aria-modal"),
              position: lightboxStyle.position,
              zIndex: lightboxStyle.zIndex,
              background: lightboxStyle.backgroundColor,
              box: box(lightbox),
              month:
                lightbox.querySelector("[data-lightbox-month]")?.textContent?.trim() ?? "",
              bodyOverflow: document.body.style.overflow,
              controls: box(controls),
              stage: box(lightboxStage),
              buttons,
              canvas: lightboxCanvas
                ? {
                    intrinsicWidth: lightboxCanvas.width,
                    intrinsicHeight: lightboxCanvas.height,
                    box: box(lightboxCanvas),
                    busy: lightboxCanvas.getAttribute("aria-busy"),
                    frame: lightboxCanvas.getAttribute("data-report-lightbox-frame"),
                    zoomed: lightboxCanvas.getAttribute("data-lightbox-zoomed"),
                    zoomLevel: Number(lightboxCanvas.getAttribute("data-lightbox-zoom")),
                    panX: Number(lightboxCanvas.getAttribute("data-lightbox-pan-x")),
                    panY: Number(lightboxCanvas.getAttribute("data-lightbox-pan-y")),
                    transform: getComputedStyle(lightboxCanvas).transform,
                  }
                : null,
            }
          : null,
      mobileNavDisplay: mobileNav ? getComputedStyle(mobileNav).display : null,
      mobileNavLinks: mobileNav ? mobileNav.querySelectorAll("a").length : 0,
      theme: document.documentElement.getAttribute("data-theme"),
      viewport: { width: window.innerWidth, height: window.innerHeight },
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      activeElement: active
        ? {
            tag: active.tagName,
            expand: active.hasAttribute?.("data-report-expand") ?? false,
            ariaLabel: active.getAttribute?.("aria-label") ?? null,
            text: active.textContent?.trim() ?? "",
          }
        : null,
    };
  });
}

function sampleLightboxPixel(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector("[data-report-lightbox] canvas");
    if (!canvas) return null;
    const context = canvas.getContext("2d");
    return Array.from(context.getImageData(8, 8, 1, 1).data);
  });
}

function assertUniformLayout(state, reference, label) {
  assert.equal(Math.round(state.asideWidth), 254, `${label}: barra lateral normal de 254 px`);
  assert.ok(
    Math.abs(state.main.left - reference.main.left) <= 1,
    `${label}: el contenido debe empezar tras el mismo rail (${reference.main.left} → ${state.main.left})`,
  );
  assert.ok(
    Math.abs(state.main.width - reference.main.width) <= 1,
    `${label}: mismo ancho de contenido (${reference.main.width} → ${state.main.width})`,
  );
  assert.ok(
    Math.abs(state.config.width - reference.config.width) <= 1,
    `${label}: la tarjeta de configuración debe conservar su ancho (${reference.config.width} → ${state.config.width})`,
  );
  assert.ok(
    Math.abs(state.config.left - reference.config.left) <= 1,
    `${label}: la tarjeta debe conservar su posición`,
  );
  assert.ok(
    Math.abs(state.config.top - reference.config.top) <= 2,
    `${label}: la cabecera debe conservar su altura (${reference.config.top} → ${state.config.top})`,
  );
  assert.ok(
    Math.abs(state.previewFigure.width - reference.previewFigure.width) <= 1,
    `${label}: la vista previa debe medir igual (${reference.previewFigure.width} → ${state.previewFigure.width})`,
  );
  assert.ok(
    Math.abs(state.previewFigure.top - reference.previewFigure.top) <= 2,
    `${label}: la vista previa debe alinearse igual (${reference.previewFigure.top} → ${state.previewFigure.top})`,
  );
  assert.equal(state.overflowX, 0, `${label}: sin overflow horizontal`);
}

function assertDarkTranslucentBackground(color) {
  let alpha = null;
  let dark = false;
  const rgbaMatch = /^rgba?\(([^)]+)\)$/.exec(color);
  if (rgbaMatch) {
    const parts = rgbaMatch[1].split(",").map((part) => Number(part.trim()));
    if (parts.length >= 3) {
      alpha = parts.length === 4 ? parts[3] : 1;
      dark = parts[0] < 50 && parts[1] < 50 && parts[2] < 50;
    }
  } else {
    const slashAlpha = /\/\s*([0-9.]+)\s*\)/.exec(color);
    const oklabLightness = /^oklab\(\s*([0-9.]+)/.exec(color);
    if (slashAlpha) alpha = Number(slashAlpha[1]);
    if (oklabLightness) dark = Number(oklabLightness[1]) < 0.2;
  }
  assert.ok(
    alpha !== null && alpha >= 0.8 && alpha < 1,
    `el fondo debe ser translúcido (alfa entre 0,8 y 1): ${color}`,
  );
  assert.ok(dark, `el fondo debe ser oscuro: ${color}`);
}

test(
  "Informes: layout uniforme, modo Ambos fijo, R consolidado y Lightbox mensual con navegación",
  {
    timeout: 300_000,
    skip: chromeExecutable
      ? false
      : "Chrome/Chromium no instalado (define CHROME_PATH para ejecutar la prueba E2E)",
  },
  async (t) => {
    const chrome = chromeExecutable;
    assert.ok(
      chrome,
      "Se necesita Chrome/Chromium instalado (o CHROME_PATH) para la prueba E2E real",
    );

    const fakeSupabase = await startFakeSupabase(buildReportFixtures());
    let nextDev;
    let browser;
    try {
      nextDev = await startNextDev({ supabaseUrl: fakeSupabase.url });
      browser = await chromium.launch({ executablePath: chrome, headless: true });
      const cookie = buildSessionCookie(fakeSupabase.url, nextDev.baseUrl);

      await t.test(
        "escritorio 1600x900: layout uniforme, sin selector, Ambos/R y lightbox completo",
        async () => {
          const context = await browser.newContext({
            viewport: { width: 1600, height: 900 },
            locale: "es-CO",
          });
          await context.addCookies([cookie]);
          const page = await context.newPage();
          const pageErrors = [];
          page.on("pageerror", (error) => pageErrors.push(error.stack ?? String(error)));
          let step = "carga inicial";

          try {
            await openReports(page, nextDev.baseUrl);
            const dailyTab = page.getByRole("tab", { name: "Diario", exact: true });
            const weeklyTab = page.getByRole("tab", { name: "Semanal", exact: true });
            const monthlyTab = page.getByRole("tab", { name: "Mensual", exact: true });
            const expandButton = page.locator("[data-report-expand]");
            const lightbox = page.locator("[data-report-lightbox]");

            const currentMonthKey = bogotaToday().slice(0, 7);
            const previousMonthKey = shiftMonthKey(currentMonthKey, -1);
            const currentMonthLabel = monthLabelFromKey(currentMonthKey);
            const previousMonthLabel = monthLabelFromKey(previousMonthKey);

            // 1) Diario: rail normal, sin colapso automático ni selector de formato.
            await settle(page);
            const daily = await readState(page);
            assert.equal(daily.asideDisplay, "flex");
            assert.equal(Math.round(daily.asideWidth), 254);
            assert.ok(daily.main.left >= 254, "el contenido empieza después de la barra completa");
            assert.equal(daily.expand, null, "Diario no debe mostrar el botón Ampliar");
            assert.equal(daily.lightbox, null);
            assert.ok(daily.config && daily.previewFigure);
            assert.equal(await dailyTab.getAttribute("aria-selected"), "true");
            assert.equal(
              await page.getByRole("button", { name: "Colapsar menú", exact: true }).count(),
              0,
            );
            assert.equal(
              await page.getByRole("button", { name: "Expandir menú", exact: true }).count(),
              0,
            );
            assert.equal(
              await page.getByText("Resultados principales", { exact: true }).count(),
              0,
              "no debe existir el título RESULTADOS PRINCIPALES",
            );
            assert.equal(
              await page
                .getByRole("group", { name: "Formato de los resultados principales" })
                .count(),
              0,
              "no debe existir el selector R / USD / Ambos",
            );
            assert.equal(await page.getByRole("button", { name: "Ambos", exact: true }).count(), 0);
            assert.match(daily.canvasText, /Resultado neto/);
            assert.match(daily.canvasText, /\d,\d{2} R/, "cuenta activa debe mostrar R");
            assert.match(daily.canvasText, /COP/, "cuenta activa debe mostrar el equivalente COP");

            // 2) Semanal: exactamente la misma estructura que Diario.
            step = "semanal";
            await weeklyTab.click();
            await waitForPreview(page);
            const weekly = await readState(page);
            assert.equal(await weeklyTab.getAttribute("aria-selected"), "true");
            assertUniformLayout(weekly, daily, "Semanal");
            assert.equal(weekly.expand, null, "Semanal no debe mostrar el botón Ampliar");

            // 3) Mensual: misma estructura (sin colapso ni columnas especiales).
            step = "mensual";
            await monthlyTab.click();
            await waitForPreview(page);
            await expandButton.waitFor({ state: "visible", timeout: 30_000 });
            await settle(page);
            const monthly = await readState(page);
            assert.equal(await monthlyTab.getAttribute("aria-selected"), "true");
            assertUniformLayout(monthly, daily, "Mensual");
            assert.ok(monthly.expand, "Mensual debe mostrar el botón Ampliar");
            assert.match(monthly.expandText, /Ampliar a pantalla completa/);
            assert.ok(monthly.expandIcons >= 1, "el botón debe incluir un icono de expandir");
            assert.ok(
              monthly.expand.top >= monthly.previewFigure.bottom - 1,
              "el botón debe quedar justo debajo de la vista previa",
            );
            assert.ok(
              Math.abs(monthly.expand.width - monthly.previewFigure.width) <= 2,
              "el botón debe alinearse con el ancho de la vista previa",
            );
            assert.ok(monthly.canvasText.includes("+1,00 R"), "cuenta activa en R");
            assert.ok(monthly.canvasText.includes("+$100,00"), "cuenta activa en USD");
            assert.ok(
              monthly.canvasText.includes("$385.000 COP"),
              "cuenta activa con equivalente COP activo",
            );
            assert.equal(
              await page.getByText("Resultados principales", { exact: true }).count(),
              0,
            );

            // 4) Abrir el visor a pantalla completa.
            step = "abrir lightbox";
            await expandButton.click();
            await lightbox.waitFor({ state: "visible", timeout: 30_000 });
            await waitForLightboxFrame(page, `${currentMonthKey}-01`);
            const opened = await readState(page);
            assert.ok(opened.lightbox, "debe existir el diálogo a pantalla completa");
            assert.equal(opened.lightbox.role, "dialog");
            assert.equal(opened.lightbox.ariaModal, "true");
            assert.equal(opened.lightbox.position, "fixed");
            assert.equal(opened.lightbox.zIndex, "50");
            assert.ok(opened.lightbox.box.left <= 0.5 && opened.lightbox.box.top <= 0.5);
            assert.ok(
              Math.abs(opened.lightbox.box.width - opened.viewport.width) <= 1,
              "el visor debe cubrir todo el ancho",
            );
            assert.ok(
              Math.abs(opened.lightbox.box.height - opened.viewport.height) <= 1,
              "el visor debe cubrir toda la altura",
            );
            assertDarkTranslucentBackground(opened.lightbox.background);
            assert.equal(opened.lightbox.bodyOverflow, "hidden");
            assert.equal(opened.lightbox.month, currentMonthLabel);
            assert.equal(opened.lightbox.canvas.intrinsicWidth, 4800, "render 3× de 1600 px");
            assert.equal(opened.lightbox.canvas.intrinsicHeight, 2700, "render 3× de 900 px");

            const canvasBox = opened.lightbox.canvas.box;
            assert.ok(
              Math.abs(canvasBox.width / canvasBox.height - 16 / 9) < 0.02,
              "la infografía debe conservar la proporción 1600×900",
            );
            assert.ok(
              canvasBox.width <= opened.viewport.width &&
                canvasBox.height <= opened.viewport.height,
              "la infografía debe caber en la pantalla",
            );
            assert.ok(
              canvasBox.width >= 1200,
              `la infografía debe ocupar el ancho disponible: ${canvasBox.width}`,
            );
            assert.ok(
              canvasBox.height >= 650,
              `la infografía debe ocupar la altura disponible: ${canvasBox.height}`,
            );
            assert.ok(
              Math.max(
                canvasBox.width / opened.viewport.width,
                canvasBox.height / opened.viewport.height,
              ) >= 0.8,
              "la infografía debe aprovechar el espacio disponible",
            );
            assert.ok(
              canvasBox.width / opened.viewport.width >= 0.92,
              `la infografía debe ocupar ≥ 92 % del ancho del viewport: ${(canvasBox.width / opened.viewport.width * 100).toFixed(1)} %`,
            );
            assert.ok(
              canvasBox.height / opened.viewport.height >= 0.92,
              `la infografía debe ocupar ≥ 92 % de la altura del viewport: ${(canvasBox.height / opened.viewport.height * 100).toFixed(1)} %`,
            );

            const previousButton = opened.lightbox.buttons.find((button) =>
              button.name.includes("Mes anterior"),
            );
            const nextButton = opened.lightbox.buttons.find((button) =>
              button.name.includes("Mes siguiente"),
            );
            const closeButton = opened.lightbox.buttons.find((button) =>
              button.name.includes("Volver a vista normal"),
            );
            assert.ok(previousButton && nextButton && closeButton);
            assert.equal(previousButton.disabled, false);
            assert.equal(nextButton.disabled, true, "en el mes actual no se puede avanzar");
            for (const control of [previousButton, nextButton, closeButton]) {
              assert.ok(
                control.box.height >= 44,
                `el control «${control.name}» debe ser táctil (≥ 44 px)`,
              );
            }
            const controlsBox = opened.lightbox.controls;
            assert.ok(
              Math.abs(
                controlsBox.left + controlsBox.width / 2 - opened.viewport.width / 2,
              ) <= 2,
              "la barra de controles debe estar centrada",
            );
            assert.ok(
              opened.viewport.height - controlsBox.bottom <= 40,
              "la barra de controles debe quedar en la parte inferior",
            );
            assert.ok(
              Math.abs(controlsBox.height - 44) <= 2,
              `la barra de controles debe medir ~44 px: ${controlsBox.height}`,
            );
            assert.ok(
              opened.viewport.height - controlsBox.bottom <= 1,
              "no debe quedar espacio muerto debajo de la barra",
            );
            assert.ok(
              controlsBox.top >= canvasBox.bottom - 1,
              "la barra de controles debe quedar debajo de la infografía",
            );
            assert.equal(opened.overflowX, 0);

            // 4b) Zoom de inspección 1,6× con doble clic y desplazamiento arrastrando.
            step = "zoom con doble clic";
            assert.equal(opened.lightbox.canvas.zoomed, "false");
            assert.equal(opened.lightbox.canvas.zoomLevel, 1.6);
            const lightboxCanvas = page.locator("[data-report-lightbox] canvas");
            await lightboxCanvas.dblclick();
            await page.waitForFunction(
              () => {
                const canvas = document.querySelector("[data-report-lightbox] canvas");
                if (!canvas || canvas.getAttribute("data-lightbox-zoomed") !== "true") {
                  return false;
                }
                const matrix = new DOMMatrixReadOnly(getComputedStyle(canvas).transform);
                return Math.abs(matrix.a - 1.6) < 0.02;
              },
              undefined,
              { timeout: 5_000 },
            );
            await page.waitForTimeout(250);
            const zoomed = await readState(page);
            assert.equal(zoomed.lightbox.canvas.zoomed, "true");
            assert.ok(
              zoomed.lightbox.canvas.box.width >= canvasBox.width * 1.55,
              `el ancho debe ampliarse 1,6×: ${canvasBox.width} → ${zoomed.lightbox.canvas.box.width}`,
            );
            assert.ok(
              zoomed.lightbox.canvas.box.height >= canvasBox.height * 1.55,
              `la altura debe ampliarse 1,6×: ${canvasBox.height} → ${zoomed.lightbox.canvas.box.height}`,
            );
            assert.ok(
              await page.locator("[data-lightbox-zoom-badge]").isVisible(),
              "debe mostrarse el indicador de zoom con la pista de arrastre",
            );
            assert.equal(
              await page.locator("[data-report-lightbox]").evaluate((dialog) =>
                dialog.textContent?.includes("Arrastra para mover"),
              ),
              true,
            );

            step = "arrastrar infografía ampliada";
            const centerX = opened.viewport.width / 2;
            const centerY = opened.viewport.height / 2;
            await page.mouse.move(centerX, centerY);
            await page.mouse.down();
            await page.mouse.move(centerX - 140, centerY - 90, { steps: 8 });
            await page.mouse.up();
            await settle(page);
            const panned = await readState(page);
            assert.ok(
              Math.abs(panned.lightbox.canvas.panX) >= 100 &&
                Math.abs(panned.lightbox.canvas.panY) >= 60,
              `el arrastre debe desplazar la infografía: (${panned.lightbox.canvas.panX}, ${panned.lightbox.canvas.panY})`,
            );
            assert.ok(
              Math.abs(
                panned.lightbox.canvas.box.left -
                  zoomed.lightbox.canvas.box.left -
                  panned.lightbox.canvas.panX,
              ) <= 2,
              "el lienzo debe seguir al puntero al arrastrar",
            );

            step = "volver a 1× con doble clic";
            await page.mouse.dblclick(centerX, centerY);
            await page.waitForFunction(
              () => {
                const canvas = document.querySelector("[data-report-lightbox] canvas");
                if (!canvas || canvas.getAttribute("data-lightbox-zoomed") !== "false") {
                  return false;
                }
                const matrix = new DOMMatrixReadOnly(getComputedStyle(canvas).transform);
                return Math.abs(matrix.a - 1) < 0.02;
              },
              undefined,
              { timeout: 5_000 },
            );
            await page.waitForTimeout(250);
            await settle(page);
            const unzoomed = await readState(page);
            assert.equal(unzoomed.lightbox.canvas.zoomed, "false");
            assert.ok(
              Math.abs(unzoomed.lightbox.canvas.box.width - canvasBox.width) <= 1,
              "el doble clic debe restaurar la vista ajustada",
            );
            assert.equal(unzoomed.lightbox.canvas.panX, 0);
            assert.equal(unzoomed.lightbox.canvas.panY, 0);

            // 5) Navegar meses desde el visor: botón, teclado y botón siguiente.
            step = "mes anterior";
            await lightbox.getByRole("button", { name: "Mes anterior" }).click();
            await waitForLightboxFrame(page, `${previousMonthKey}-01`);
            const previousState = await readState(page);
            assert.equal(previousState.lightbox.month, previousMonthLabel);
            assert.ok(
              previousState.summaryText?.includes(previousMonthLabel.split(" ")[0]),
              "la configuración de fondo debe reflejar el mes navegado",
            );
            assert.equal(
              previousState.lightbox.buttons.find((button) =>
                button.name.includes("Mes siguiente"),
              ).disabled,
              false,
              "desde un mes anterior se puede avanzar",
            );
            assert.equal(previousState.lightbox.canvas.intrinsicWidth, 4800);

            step = "flecha derecha";
            await page.keyboard.press("ArrowRight");
            await waitForLightboxFrame(page, `${currentMonthKey}-01`);
            const afterArrowRight = await readState(page);
            assert.equal(afterArrowRight.lightbox.month, currentMonthLabel);
            assert.equal(
              afterArrowRight.lightbox.buttons.find((button) =>
                button.name.includes("Mes siguiente"),
              ).disabled,
              true,
            );

            step = "flecha izquierda";
            await page.keyboard.press("ArrowLeft");
            await waitForLightboxFrame(page, `${previousMonthKey}-01`);
            assert.equal((await readState(page)).lightbox.month, previousMonthLabel);

            step = "mes siguiente";
            await lightbox.getByRole("button", { name: "Mes siguiente" }).click();
            await waitForLightboxFrame(page, `${currentMonthKey}-01`);
            assert.equal((await readState(page)).lightbox.month, currentMonthLabel);

            // 6) Escape cierra y devuelve el foco al botón Ampliar.
            step = "escape";
            await page.keyboard.press("Escape");
            await lightbox.waitFor({ state: "detached", timeout: 10_000 });
            await settle(page);
            const closed = await readState(page);
            assert.equal(closed.lightbox, null);
            assert.equal(Math.round(closed.asideWidth), 254);
            assert.equal(
              closed.activeElement.expand,
              true,
              "al cerrar, el foco debe volver al botón Ampliar",
            );

            // 7) «Volver a vista normal» cierra el visor.
            step = "volver a vista normal";
            await expandButton.click();
            await lightbox.waitFor({ state: "visible", timeout: 30_000 });
            await waitForLightboxFrame(page, `${currentMonthKey}-01`);
            await lightbox.getByRole("button", { name: "Volver a vista normal" }).click();
            await lightbox.waitFor({ state: "detached", timeout: 10_000 });
            await settle(page);
            assert.equal((await readState(page)).lightbox, null);

            // 8) Consolidado por Sistema: R puro, sin USD/COP, también en el visor.
            step = "consolidado por sistema";
            await page
              .getByRole("button", { name: "Consolidado por Sistema", exact: true })
              .click();
            await page.waitForFunction(
              () =>
                (document.querySelector("[data-report-preview] canvas")?.textContent ?? "")
                  .includes("métricas exclusivamente en R"),
              undefined,
              { timeout: 30_000 },
            );
            await page.waitForTimeout(200);
            await waitForPreview(page);
            const consolidatedPreview = await readState(page);
            assert.equal(
              await page.getByText("Resultados principales", { exact: true }).count(),
              0,
            );
            assert.ok(
              await page.getByText("Métrica exclusiva", { exact: true }).first().isVisible(),
              "el consolidado conserva su indicador de métrica exclusiva en R",
            );
            assert.ok(consolidatedPreview.canvasText.includes("métricas exclusivamente en R"));
            assert.doesNotMatch(consolidatedPreview.canvasText, /COP|TRM|\bUSD\b|\$/);

            await expandButton.click();
            await lightbox.waitFor({ state: "visible", timeout: 30_000 });
            await waitForLightboxFrame(page, `${currentMonthKey}-01`, "system:monthly:");
            const consolidatedLightbox = await readState(page);
            const consolidatedLightboxText = await page
              .locator("[data-report-lightbox] canvas")
              .evaluate((canvas) => canvas.textContent ?? "");
            assert.ok(
              consolidatedLightboxText.includes("métricas exclusivamente en R"),
              "el visor consolidado debe mantenerse en R puro",
            );
            assert.doesNotMatch(consolidatedLightboxText, /COP|TRM|\bUSD\b|\$/);
            assert.equal(consolidatedLightbox.lightbox.month, currentMonthLabel);
            await page.keyboard.press("Escape");
            await lightbox.waitFor({ state: "detached", timeout: 10_000 });

            // 9) Tema Día/Noche: mismo visor, misma resolución y paleta adaptada.
            step = "volver a cuenta activa";
            await page.getByRole("button", { name: "Cuenta activa", exact: true }).click();
            await page.waitForFunction(
              () =>
                (document.querySelector("[data-report-preview] canvas")?.textContent ?? "")
                  .includes("$385.000 COP"),
              undefined,
              { timeout: 30_000 },
            );
            await page.waitForTimeout(200);
            await waitForPreview(page);

            step = "muestra tema noche";
            await expandButton.click();
            await lightbox.waitFor({ state: "visible", timeout: 30_000 });
            await waitForLightboxFrame(page, `${currentMonthKey}-01`, ":dark:");
            const darkSample = await sampleLightboxPixel(page);
            assert.ok(Array.isArray(darkSample) && darkSample[3] > 0);
            await page.keyboard.press("Escape");
            await lightbox.waitFor({ state: "detached", timeout: 10_000 });
            await settle(page);

            step = "cambiar a modo día";
            await page
              .locator('aside button[aria-label^="Cambiar a modo"]')
              .click();
            await page.waitForFunction(
              () => document.documentElement.getAttribute("data-theme") === "light",
              undefined,
              { timeout: 15_000 },
            );
            await page.waitForTimeout(300);
            await waitForPreview(page);
            const lightLayout = await readState(page);
            assert.equal(lightLayout.theme, "light");
            assert.equal(Math.round(lightLayout.asideWidth), 254);
            assert.ok(lightLayout.expand, "el botón Ampliar sigue disponible en modo Día");

            await expandButton.click();
            await lightbox.waitFor({ state: "visible", timeout: 30_000 });
            await waitForLightboxFrame(page, `${currentMonthKey}-01`, ":light:");
            const lightState = await readState(page);
            assert.equal(lightState.theme, "light");
            assert.equal(lightState.lightbox.month, currentMonthLabel);
            assert.equal(lightState.lightbox.canvas.intrinsicWidth, 4800);
            assert.equal(lightState.lightbox.canvas.intrinsicHeight, 2700);
            assert.equal(
              lightState.lightbox.buttons.find((button) =>
                button.name.includes("Mes siguiente"),
              ).disabled,
              true,
            );
            const lightSample = await sampleLightboxPixel(page);
            assert.notDeepEqual(
              lightSample,
              darkSample,
              "la paleta de la infografía debe cambiar entre Noche y Día",
            );
            await lightbox.getByRole("button", { name: "Volver a vista normal" }).click();
            await lightbox.waitFor({ state: "detached", timeout: 10_000 });

            assert.deepEqual(pageErrors, [], "La página no debe lanzar errores de JavaScript");
          } catch (error) {
            error.message = `[${step}] ${error.message}`;
            throw error;
          } finally {
            await context.close();
          }
        },
      );

      await t.test(
        "móvil 390x844: layout uniforme y visor táctil a pantalla completa",
        async () => {
          const context = await browser.newContext({
            viewport: { width: 390, height: 844 },
            locale: "es-CO",
          });
          await context.addCookies([cookie]);
          const page = await context.newPage();
          const pageErrors = [];
          page.on("pageerror", (error) => pageErrors.push(error.stack ?? String(error)));
          let step = "carga inicial";

          try {
            await openReports(page, nextDev.baseUrl);

          const dailyTab = page.getByRole("tab", { name: "Diario", exact: true });
          const monthlyTab = page.getByRole("tab", { name: "Mensual", exact: true });
          const expandButton = page.locator("[data-report-expand]");
          const lightbox = page.locator("[data-report-lightbox]");
          const currentMonthKey = bogotaToday().slice(0, 7);
          const previousMonthKey = shiftMonthKey(currentMonthKey, -1);
          const currentMonthLabel = monthLabelFromKey(currentMonthKey);
          const previousMonthLabel = monthLabelFromKey(previousMonthKey);

            await settle(page);
            const daily = await readState(page);
            assert.equal(daily.asideDisplay, "none", "el rail de escritorio no debe mostrarse");
            assert.notEqual(daily.mobileNavDisplay, "none");
            assert.equal(daily.mobileNavLinks, 5, "la barra inferior conserva sus 5 accesos");
            assert.equal(Math.round(daily.main.left), 0);
            assert.equal(daily.expand, null);
            assert.equal(await dailyTab.getAttribute("aria-selected"), "true");

            await monthlyTab.click();
            await waitForPreview(page);
            await expandButton.waitFor({ state: "visible", timeout: 30_000 });
            await settle(page);
            const monthly = await readState(page);
            assert.equal(monthly.asideDisplay, "none");
            assert.notEqual(monthly.mobileNavDisplay, "none");
            assert.equal(monthly.mobileNavLinks, 5);
            assert.equal(Math.round(monthly.main.left), 0);
            assert.ok(
              Math.abs(monthly.config.width - daily.config.width) <= 1,
              "en móvil la tarjeta de configuración conserva su ancho",
            );
            assert.ok(
              Math.abs(monthly.previewFigure.width - daily.previewFigure.width) <= 1,
              "en móvil la vista previa conserva su ancho",
            );
            assert.ok(
              monthly.expand.top >= monthly.previewFigure.bottom - 1,
              "el botón Ampliar queda debajo de la vista previa",
            );
            assert.ok(
              Math.abs(monthly.expand.width - monthly.previewFigure.width) <= 2,
              "el botón Ampliar ocupa el ancho de la vista previa",
            );
            assert.equal(monthly.overflowX, 0);

            step = "abrir visor móvil";
            await expandButton.click();
            await lightbox.waitFor({ state: "visible", timeout: 30_000 });
            await waitForLightboxFrame(page, `${currentMonthKey}-01`);
            const opened = await readState(page);
            assert.equal(opened.lightbox.role, "dialog");
            assert.equal(opened.lightbox.position, "fixed");
            assert.equal(opened.lightbox.zIndex, "50");
            assert.equal(Math.round(opened.lightbox.box.width), 390);
            assert.equal(Math.round(opened.lightbox.box.height), 844);
            assert.equal(opened.lightbox.bodyOverflow, "hidden");
            assert.equal(opened.lightbox.month, currentMonthLabel);
            assert.equal(opened.lightbox.canvas.intrinsicWidth, 4800);
            assert.equal(opened.lightbox.canvas.intrinsicHeight, 2700);

            const box = opened.lightbox.canvas.box;
            assert.ok(box.width <= 390 && box.height <= 844, "la infografía cabe en el móvil");
            assert.ok(box.width >= 340, `la infografía ocupa el ancho disponible: ${box.width}`);
            assert.ok(
              Math.abs(box.width / box.height - 16 / 9) < 0.02,
              "la proporción 1600×900 se conserva",
            );
            assert.ok(
              Math.abs(
                opened.lightbox.controls.left +
                  opened.lightbox.controls.width / 2 -
                  195,
              ) <= 2,
              "la barra de controles está centrada",
            );
            assert.ok(
              844 - opened.lightbox.controls.bottom <= 40,
              "la barra de controles está en la parte inferior",
            );
            assert.ok(
              Math.abs(opened.lightbox.controls.height - 44) <= 2,
              `la barra compacta debe medir ~44 px: ${opened.lightbox.controls.height}`,
            );
            assert.ok(
              844 - opened.lightbox.controls.bottom <= 1,
              "sin espacio muerto debajo de la barra en móvil",
            );
            assert.ok(
              opened.lightbox.controls.top >= box.bottom - 1,
              "la barra queda debajo de la infografía",
            );

            const previousButton = opened.lightbox.buttons.find((button) =>
              button.name.includes("Mes anterior"),
            );
            const nextButton = opened.lightbox.buttons.find((button) =>
              button.name.includes("Mes siguiente"),
            );
            const closeButton = opened.lightbox.buttons.find((button) =>
              button.name.includes("Volver a vista normal"),
            );
            assert.ok(previousButton && nextButton && closeButton);
            for (const control of [previousButton, nextButton, closeButton]) {
              assert.ok(control.box.height >= 44, `«${control.name}» debe ser táctil (alto)`);
              assert.ok(control.box.width >= 44, `«${control.name}» debe ser táctil (ancho)`);
            }
            assert.equal(nextButton.disabled, true);
            assert.equal(opened.overflowX, 0);

            step = "navegar mes en móvil";
            await lightbox.getByRole("button", { name: "Mes anterior" }).click();
            await waitForLightboxFrame(page, `${previousMonthKey}-01`);
            const navigated = await readState(page);
            assert.equal(navigated.lightbox.month, previousMonthLabel);
            assert.equal(
              navigated.lightbox.buttons.find((button) =>
                button.name.includes("Mes siguiente"),
              ).disabled,
              false,
            );

            step = "volver a vista normal en móvil";
            await lightbox.getByRole("button", { name: "Volver a vista normal" }).click();
            await lightbox.waitFor({ state: "detached", timeout: 10_000 });
            await settle(page);
            const closed = await readState(page);
            assert.equal(closed.lightbox, null);
            assert.equal(closed.mobileNavLinks, 5);
            assert.equal(closed.overflowX, 0);

            step = "escape en móvil";
            await expandButton.click();
            await lightbox.waitFor({ state: "visible", timeout: 30_000 });
            await waitForLightboxFrame(page, `${previousMonthKey}-01`);
            await page.keyboard.press("Escape");
            await lightbox.waitFor({ state: "detached", timeout: 10_000 });

            assert.deepEqual(pageErrors, [], "La página no debe lanzar errores de JavaScript");
          } catch (error) {
            error.message = `[${step}] ${error.message}`;
            throw error;
          } finally {
            await context.close();
          }
        },
      );

      await t.test(
        "móvil horizontal 844x390: infografía al máximo, barra de 44 px y doble toque con zoom",
        async () => {
          const context = await browser.newContext({
            viewport: { width: 844, height: 390 },
            locale: "es-CO",
            hasTouch: true,
            isMobile: true,
          });
          await context.addCookies([cookie]);
          const page = await context.newPage();
          const pageErrors = [];
          page.on("pageerror", (error) => pageErrors.push(error.stack ?? String(error)));
          let step = "carga inicial";

          try {
            await openReports(page, nextDev.baseUrl);
            const monthlyTab = page.getByRole("tab", { name: "Mensual", exact: true });
            const expandButton = page.locator("[data-report-expand]");
            const lightbox = page.locator("[data-report-lightbox]");
            const currentMonthKey = bogotaToday().slice(0, 7);
            const currentMonthLabel = monthLabelFromKey(currentMonthKey);

            await monthlyTab.click();
            await waitForPreview(page);
            await expandButton.waitFor({ state: "visible", timeout: 30_000 });
            await expandButton.click();
            await lightbox.waitFor({ state: "visible", timeout: 30_000 });
            await waitForLightboxFrame(page, `${currentMonthKey}-01`);
            const opened = await readState(page);
            assert.equal(opened.lightbox.position, "fixed");
            assert.equal(opened.lightbox.zIndex, "50");
            assert.equal(Math.round(opened.lightbox.box.width), 844);
            assert.equal(Math.round(opened.lightbox.box.height), 390);
            assert.equal(opened.lightbox.canvas.intrinsicWidth, 4800);
            assert.equal(opened.lightbox.canvas.intrinsicHeight, 2700);
            assert.equal(opened.lightbox.month, currentMonthLabel);

            const controlsBox = opened.lightbox.controls;
            assert.ok(
              Math.abs(controlsBox.height - 44) <= 2,
              `la barra compacta debe medir ~44 px: ${controlsBox.height}`,
            );
            assert.ok(
              390 - controlsBox.bottom <= 1,
              "sin espacio muerto debajo de la barra en horizontal",
            );
            assert.ok(
              Math.abs(controlsBox.left + controlsBox.width / 2 - 422) <= 2,
              "la barra de controles debe estar centrada",
            );
            assert.ok(
              opened.lightbox.stage &&
                Math.abs(opened.lightbox.stage.height - (390 - 44)) <= 2,
              "el área de la infografía debe ser el viewport menos la barra de 44 px",
            );

            const box = opened.lightbox.canvas.box;
            assert.ok(box.width <= 844 && box.height <= 390, "la infografía cabe en horizontal");
            assert.ok(
              Math.abs(box.width / box.height - 16 / 9) < 0.02,
              "la proporción 1600×900 se conserva",
            );
            assert.ok(
              box.height >= 330,
              `la infografía debe llenar la altura útil horizontal: ${box.height}`,
            );
            assert.ok(
              box.width >= 590,
              `la infografía debe ganar todo el ancho posible en horizontal: ${box.width}`,
            );
            assert.ok(
              box.height / (opened.viewport.height - controlsBox.height) >= 0.97,
              `la infografía debe llenar casi toda la altura libre: ${box.height} de ${
                opened.viewport.height - controlsBox.height
              }`,
            );
            assert.equal(opened.overflowX, 0);

            const previousButton = opened.lightbox.buttons.find((button) =>
              button.name.includes("Mes anterior"),
            );
            const nextButton = opened.lightbox.buttons.find((button) =>
              button.name.includes("Mes siguiente"),
            );
            const closeButton = opened.lightbox.buttons.find((button) =>
              button.name.includes("Volver a vista normal"),
            );
            assert.ok(previousButton && nextButton && closeButton);
            for (const control of [previousButton, nextButton, closeButton]) {
              assert.ok(control.box.height >= 44, `«${control.name}» debe ser táctil (alto)`);
              assert.ok(control.box.width >= 44, `«${control.name}» debe ser táctil (ancho)`);
            }
            assert.equal(nextButton.disabled, true);

            step = "doble toque para zoom en horizontal";
            const tapX = opened.viewport.width / 2;
            const tapY = opened.lightbox.stage.top + opened.lightbox.stage.height / 2;
            await page.touchscreen.tap(tapX, tapY);
            await page.touchscreen.tap(tapX, tapY);
            await page.waitForFunction(
              () => {
                const canvas = document.querySelector("[data-report-lightbox] canvas");
                if (!canvas || canvas.getAttribute("data-lightbox-zoomed") !== "true") {
                  return false;
                }
                const matrix = new DOMMatrixReadOnly(getComputedStyle(canvas).transform);
                return Math.abs(matrix.a - 1.6) < 0.02;
              },
              undefined,
              { timeout: 5_000 },
            );
            await page.waitForTimeout(250);
            const zoomed = await readState(page);
            assert.equal(zoomed.lightbox.canvas.zoomed, "true");
            assert.ok(
              zoomed.lightbox.canvas.box.width >= box.width * 1.55,
              `el ancho debe ampliarse 1,6×: ${box.width} → ${zoomed.lightbox.canvas.box.width}`,
            );
            assert.ok(
              zoomed.lightbox.canvas.box.height >= box.height * 1.55,
              `la altura debe ampliarse 1,6×: ${box.height} → ${zoomed.lightbox.canvas.box.height}`,
            );
            assert.ok(
              await page.locator("[data-lightbox-zoom-badge]").isVisible(),
              "debe mostrarse el indicador de zoom con la pista de arrastre",
            );

            step = "arrastrar en horizontal";
            await page.mouse.move(tapX, tapY);
            await page.mouse.down();
            await page.mouse.move(tapX - 60, tapY - 40, { steps: 6 });
            await page.mouse.up();
            await settle(page);
            const panned = await readState(page);
            assert.ok(
              Math.abs(panned.lightbox.canvas.panX) >= 40,
              `el arrastre horizontal debe desplazar la infografía: ${panned.lightbox.canvas.panX}`,
            );
            assert.ok(
              Math.abs(panned.lightbox.canvas.panY) >= 30,
              `el arrastre vertical debe desplazar la infografía: ${panned.lightbox.canvas.panY}`,
            );
            assert.ok(
              panned.lightbox.canvas.box.left <= 1 &&
                panned.lightbox.canvas.box.right >= opened.viewport.width - 1,
              "el desplazamiento no debe dejar huecos vacíos en los bordes horizontales",
            );
            assert.ok(
              panned.lightbox.canvas.box.top <= opened.lightbox.stage.top + 1 &&
                panned.lightbox.canvas.box.bottom >=
                  opened.lightbox.stage.top + opened.lightbox.stage.height - 1,
              "el desplazamiento no debe dejar huecos vacíos en los bordes verticales",
            );

            step = "doble toque para volver a 1×";
            await page.touchscreen.tap(tapX, tapY);
            await page.touchscreen.tap(tapX, tapY);
            await page.waitForFunction(
              () => {
                const canvas = document.querySelector("[data-report-lightbox] canvas");
                if (!canvas || canvas.getAttribute("data-lightbox-zoomed") !== "false") {
                  return false;
                }
                const matrix = new DOMMatrixReadOnly(getComputedStyle(canvas).transform);
                return Math.abs(matrix.a - 1) < 0.02;
              },
              undefined,
              { timeout: 5_000 },
            );
            await page.waitForTimeout(250);
            const unzoomed = await readState(page);
            assert.equal(unzoomed.lightbox.canvas.zoomed, "false");
            assert.ok(
              Math.abs(unzoomed.lightbox.canvas.box.height - box.height) <= 1,
              "el doble toque debe restaurar la vista ajustada",
            );

            step = "escape en horizontal";
            await page.keyboard.press("Escape");
            await lightbox.waitFor({ state: "detached", timeout: 10_000 });
            assert.equal((await readState(page)).lightbox, null);

            assert.deepEqual(pageErrors, [], "La página no debe lanzar errores de JavaScript");
          } catch (error) {
            error.message = `[${step}] ${error.message}`;
            throw error;
          } finally {
            await context.close();
          }
        },
      );
    } finally {
      await browser?.close();
      await nextDev?.stop();
      await fakeSupabase.close();
    }
  },
);
