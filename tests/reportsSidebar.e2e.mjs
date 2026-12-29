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
 * Rail compacto de /informes en Chrome real con Supabase simulado local.
 *
 * Cubre el contrato del modo compacto:
 *   · Diario/Semanal usan la barra completa de 254 px.
 *   · Mensual en escritorio la colapsa a 72 px, desplaza CONFIGURA TU INFORME
 *     a la izquierda y ensancha la vista previa de la infografía.
 *   · El usuario puede expandir/colapsar manualmente en cualquier momento.
 *   · Al salir de /informes la barra se restaura automáticamente.
 *   · En móvil la navegación inferior no cambia y el rail no se muestra.
 */

const chromeExecutable = findChromeExecutable();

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

async function waitForSidebarState(page, collapsed) {
  await page.waitForFunction(
    (expected) =>
      document.querySelector("#app-sidebar")?.getAttribute("data-collapsed") === expected,
    collapsed ? "true" : "false",
    { timeout: 20_000 },
  );
  await settle(page);
}

function readMetrics(page) {
  return page.evaluate(() => {
    const aside = document.querySelector("#app-sidebar");
    const main = document.querySelector("#contenido-principal");
    const config = document.querySelector("[data-report-config]");
    const preview = document.querySelector("[data-report-preview]");
    const canvas = preview?.querySelector("canvas") ?? null;
    const mobileNav = document.querySelector(".mobile-nav");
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
    return {
      asideDisplay: aside ? getComputedStyle(aside).display : null,
      asideWidth: aside ? aside.getBoundingClientRect().width : null,
      asideCollapsed: aside?.getAttribute("data-collapsed") ?? null,
      asideBackground: aside ? getComputedStyle(aside).backgroundColor : null,
      main: box(main),
      config: box(config),
      preview: box(preview),
      canvas: box(canvas),
      mobileNavDisplay: mobileNav ? getComputedStyle(mobileNav).display : null,
      mobileNavLinks: mobileNav ? mobileNav.querySelectorAll("a").length : 0,
      theme: document.documentElement.getAttribute("data-theme"),
      viewport: { width: window.innerWidth, height: window.innerHeight },
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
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
  await settle(page);
}

test(
  "barra lateral: Mensual colapsa el rail y Diario/Semanal o salir de /informes lo restauran",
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

      await t.test("escritorio 1600x900: colapso automático, rail compacto y restauración", async () => {
        const context = await browser.newContext({
          viewport: { width: 1600, height: 900 },
          locale: "es-CO",
        });
        await context.addCookies([cookie]);
        const page = await context.newPage();
        const pageErrors = [];
        let step = "carga inicial";
        page.on("pageerror", (error) =>
          pageErrors.push(`[${step}] ${error.stack ?? String(error)}`),
        );

        try {
          await openReports(page, nextDev.baseUrl);
          const sidebar = page.locator("#app-sidebar");
          const railNav = sidebar.locator('nav[aria-label="Navegación principal"]');
          const dailyTab = page.getByRole("tab", { name: "Diario", exact: true });
          const weeklyTab = page.getByRole("tab", { name: "Semanal", exact: true });
          const monthlyTab = page.getByRole("tab", { name: "Mensual", exact: true });

          // 1) Estado inicial en Diario: barra completa de 254 px.
          await waitForSidebarState(page, false);
          const initial = await readMetrics(page);
          assert.equal(initial.asideDisplay, "flex");
          assert.equal(Math.round(initial.asideWidth), 254);
          assert.equal(initial.asideCollapsed, "false");
          assert.ok(
            initial.main.left >= 254,
            "el contenido debe empezar después de la barra completa",
          );
          assert.ok(initial.config, "debe existir la tarjeta CONFIGURA TU INFORME");
          assert.ok(initial.preview, "debe existir el contenedor de la vista previa");
          assert.equal(await dailyTab.getAttribute("aria-selected"), "true");
          assert.equal(initial.overflowX, 0);

          // 2) Mensual en escritorio: rail de 72 px, configuración a la izquierda
          //    y vista previa más ancha ocupando el espacio ganado.
          step = "seleccionar mensual";
          await monthlyTab.click();
          await waitForSidebarState(page, true);
          const monthly = await readMetrics(page);
          assert.equal(Math.round(monthly.asideWidth), 72);
          assert.equal(monthly.asideCollapsed, "true");
          assert.equal(Math.round(monthly.main.left), 72);
          assert.ok(
            Math.abs(monthly.main.width - (1600 - 72)) <= 1,
            `Mensual debe ocupar todo el ancho disponible: ${monthly.main.width}`,
          );
          assert.ok(
            Math.abs(monthly.main.right - 1600) <= 1,
            "el contenedor Mensual debe pegarse al borde derecho",
          );
          assert.ok(
            monthly.config.width >= 285 && monthly.config.width <= 300,
            `CONFIGURA TU INFORME debe medir 285–300 px en Mensual: ${monthly.config.width}`,
          );
          assert.ok(
            monthly.config.left <= initial.config.left - 150,
            `CONFIGURA TU INFORME debe desplazarse a la izquierda: ${initial.config.left} → ${monthly.config.left}`,
          );
          assert.ok(
            monthly.config.left - monthly.main.left <= 20,
            `la tarjeta debe quedar pegada al rail con margen mínimo: ${monthly.config.left - monthly.main.left}`,
          );
          assert.ok(
            monthly.preview.width >= initial.preview.width + 700,
            `la vista previa debe ensancharse: ${initial.preview.width} → ${monthly.preview.width}`,
          );
          assert.ok(
            monthly.preview.width >= 1180,
            `la vista previa Mensual debe superar los 1180 px: ${monthly.preview.width}`,
          );
          assert.ok(
            monthly.preview.left < initial.preview.left,
            "la vista previa debe empezar más a la izquierda",
          );
          assert.ok(
            initial.preview.top - monthly.preview.top >= 120,
            `el espacio vertical superior debe compactarse: ${initial.preview.top} → ${monthly.preview.top}`,
          );
          assert.ok(monthly.canvas, "el canvas de la infografía debe seguir visible");
          assert.ok(
            monthly.canvas.height >= 620,
            `la infografía Mensual debe ganar altura: ${monthly.canvas.height}`,
          );
          assert.equal(monthly.overflowX, 0);
          assert.equal(monthly.theme, "dark");

          // 3) Contenido del rail: isotipo r., iconos con tooltip, badge SIM,
          //    botón + de registrar trade y botón Expandir menú.
          step = "inspeccionar rail";
          const brand = sidebar.locator('a[aria-label="Racha — ir al inicio"]');
          assert.match((await brand.textContent()) ?? "", /r\./);
          assert.equal(await brand.isVisible(), true);

          const railItems = [
            ["Panel", "Panel"],
            ["Bitácora", "Bitácora"],
            ["Calendario", "Calendario"],
            ["Cuentas", "Cuentas"],
            ["Análisis", "Análisis"],
            ["Informes", "Informes"],
            ["Simulador Fondeo", "Simulador Fondeo · SIM"],
            ["Ajustes", "Ajustes"],
          ];
          for (const [name, tooltip] of railItems) {
            const link = railNav.getByRole("link", { name, exact: true });
            assert.equal(await link.isVisible(), true, `el icono de ${name} debe ser visible`);
            assert.equal(await link.getAttribute("title"), tooltip);
          }
          assert.equal(await railNav.locator("a").count(), railItems.length);
          const fondeoLink = railNav.getByRole("link", {
            name: "Simulador Fondeo",
            exact: true,
          });
          assert.match((await fondeoLink.textContent()) ?? "", /SIM/);
          assert.equal(await sidebar.getByText("Espacio de trabajo", { exact: true }).count(), 0);

          const quickTrade = sidebar.getByRole("button", {
            name: "Registrar trade",
            exact: true,
          });
          assert.equal(await quickTrade.isVisible(), true);
          assert.equal(await quickTrade.getAttribute("title"), "Registrar trade");
          const expandButton = sidebar.getByRole("button", {
            name: "Expandir menú",
            exact: true,
          });
          assert.equal(await expandButton.isVisible(), true);

          // 4) Control manual: expandir en Mensual no se revierte solo; se
          //    puede volver a colapsar manualmente en cualquier momento.
          step = "expandir manualmente";
          await expandButton.click();
          await waitForSidebarState(page, false);
          const manualExpanded = await readMetrics(page);
          assert.equal(Math.round(manualExpanded.asideWidth), 254);
          assert.ok(
            manualExpanded.config.left >= monthly.config.left + 150,
            "al expandir manualmente, CONFIGURA TU INFORME vuelve a la derecha",
          );
          assert.ok(
            manualExpanded.preview.width <= monthly.preview.width - 150,
            "al expandir manualmente, la vista previa recupera el ancho de la barra completa",
          );
          await settle(page);
          assert.equal(
            await sidebar.getAttribute("data-collapsed"),
            "false",
            "el colapso manual no debe revertirse mientras siga Mensual",
          );
          const collapseButton = sidebar.getByRole("button", {
            name: "Colapsar menú",
            exact: true,
          });
          assert.equal(await collapseButton.isVisible(), true);
          step = "colapsar manualmente";
          await collapseButton.click();
          await waitForSidebarState(page, true);
          assert.equal(Math.round((await readMetrics(page)).asideWidth), 72);

          // 5) Diario y Semanal restauran automáticamente la barra completa.
          step = "volver a diario";
          await dailyTab.click();
          await waitForSidebarState(page, false);
          const backToDaily = await readMetrics(page);
          assert.equal(Math.round(backToDaily.asideWidth), 254);
          assert.ok(backToDaily.preview.width <= initial.preview.width + 1);
          assert.ok(Math.abs(backToDaily.config.width - initial.config.width) <= 1);

          step = "mensual desde diario";
          await monthlyTab.click();
          await waitForSidebarState(page, true);
          assert.equal(Math.round((await readMetrics(page)).asideWidth), 72);
          step = "seleccionar semanal";
          await weeklyTab.click();
          await waitForSidebarState(page, false);
          const backToWeekly = await readMetrics(page);
          assert.equal(Math.round(backToWeekly.asideWidth), 254);
          assert.ok(backToWeekly.preview.width <= initial.preview.width + 1);
          assert.ok(Math.abs(backToWeekly.config.width - initial.config.width) <= 1);

          // 6) Navegar fuera de /informes restaura la barra completa.
          step = "mensual antes de salir";
          await monthlyTab.click();
          await waitForSidebarState(page, true);
          step = "navegar a bitacora";
          await railNav.getByRole("link", { name: "Bitácora", exact: true }).click();
          await page.waitForURL("**/bitacora", { timeout: 30_000 });
          await waitForSidebarState(page, false);
          const away = await readMetrics(page);
          assert.equal(Math.round(away.asideWidth), 254);
          assert.equal(away.asideCollapsed, "false");

          // 7) Volver a /informes entra en Diario con la barra completa.
          step = "volver a informes";
          await page
            .locator('#app-sidebar nav[aria-label="Navegación principal"]')
            .getByRole("link", { name: "Informes", exact: true })
            .click();
          await page.waitForURL("**/informes", { timeout: 30_000 });
          await dailyTab.waitFor({ state: "visible", timeout: 30_000 });
          await settle(page);
          const returned = await readMetrics(page);
          assert.equal(returned.asideCollapsed, "false");
          assert.equal(Math.round(returned.asideWidth), 254);
          assert.equal(await dailyTab.getAttribute("aria-selected"), "true");
          assert.equal(returned.overflowX, 0);

          // 8) Tema Día/Noche: el rail compacto conserva geometría y tokens.
          //    Se prueba al final para no encadenar tema y navegación cliente.
          step = "alternar tema";
          await monthlyTab.click();
          await waitForSidebarState(page, true);
          const darkMonthly = await readMetrics(page);
          const darkBackground = darkMonthly.asideBackground;
          await sidebar.getByRole("button", { name: /Cambiar a modo/ }).click();
          await page.waitForFunction(
            () => document.documentElement.getAttribute("data-theme") === "light",
          );
          await settle(page);
          const light = await readMetrics(page);
          assert.equal(light.theme, "light");
          assert.equal(Math.round(light.asideWidth), 72);
          assert.equal(light.asideCollapsed, "true");
          assert.notEqual(light.asideBackground, darkBackground);
          assert.equal(light.overflowX, 0);
          await sidebar.getByRole("button", { name: /Cambiar a modo/ }).click();
          await page.waitForFunction(
            () => document.documentElement.getAttribute("data-theme") === "dark",
          );
          await settle(page);

          assert.deepEqual(pageErrors, [], "La página no debe lanzar errores de JavaScript");
        } finally {
          await context.close();
        }
      });

      await t.test("escritorio 1920x1080: sin límite centrado y vista previa máxima", async () => {
        const context = await browser.newContext({
          viewport: { width: 1920, height: 1080 },
          locale: "es-CO",
        });
        await context.addCookies([cookie]);
        const page = await context.newPage();
        const pageErrors = [];
        page.on("pageerror", (error) => pageErrors.push(error.stack ?? String(error)));

        try {
          await openReports(page, nextDev.baseUrl);
          const dailyTab = page.getByRole("tab", { name: "Diario", exact: true });
          const monthlyTab = page.getByRole("tab", { name: "Mensual", exact: true });
          await waitForSidebarState(page, false);
          const initial = await readMetrics(page);

          await monthlyTab.click();
          await waitForSidebarState(page, true);
          const monthly = await readMetrics(page);
          assert.equal(Math.round(monthly.asideWidth), 72);
          assert.ok(
            Math.abs(monthly.main.left - 72) <= 1,
            `el contenido debe empezar tras el rail: ${monthly.main.left}`,
          );
          assert.ok(
            Math.abs(monthly.main.right - 1920) <= 1,
            `Mensual no debe dejar margen centrado a la derecha: ${monthly.main.right}`,
          );
          assert.ok(
            Math.abs(monthly.main.width - (1920 - 72)) <= 1,
            `Mensual debe ocupar el ancho completo disponible: ${monthly.main.width}`,
          );
          assert.ok(
            monthly.config.width >= 285 && monthly.config.width <= 300,
            `la columna izquierda debe medir 285–300 px: ${monthly.config.width}`,
          );
          assert.ok(
            monthly.config.left - monthly.main.left <= 20,
            "la columna izquierda debe quedar junto al rail",
          );
          assert.ok(
            monthly.preview.width >= 1400,
            `la vista previa debe aprovechar el ancho completo: ${monthly.preview.width}`,
          );
          assert.ok(
            monthly.canvas.height >= 760,
            `la infografía debe ganar altura: ${monthly.canvas.height}`,
          );
          assert.ok(
            initial.preview.top - monthly.preview.top >= 100,
            `el espacio vertical superior debe compactarse: ${initial.preview.top} → ${monthly.preview.top}`,
          );
          assert.equal(monthly.overflowX, 0);

          await dailyTab.click();
          await waitForSidebarState(page, false);
          const backToDaily = await readMetrics(page);
          assert.ok(backToDaily.preview.width <= initial.preview.width + 1);
          assert.ok(Math.abs(backToDaily.config.width - initial.config.width) <= 1);
          assert.ok(Math.abs(backToDaily.main.width - initial.main.width) <= 1);
          assert.equal(backToDaily.overflowX, 0);
          assert.deepEqual(pageErrors, [], "La página no debe lanzar errores de JavaScript");
        } finally {
          await context.close();
        }
      });

      await t.test("móvil 390x844: sin rail ni cambios en la navegación inferior", async () => {
        const context = await browser.newContext({
          viewport: { width: 390, height: 844 },
          locale: "es-CO",
        });
        await context.addCookies([cookie]);
        const page = await context.newPage();
        const pageErrors = [];
        page.on("pageerror", (error) => pageErrors.push(error.stack ?? String(error)));

        try {
          await openReports(page, nextDev.baseUrl);
          const dailyTab = page.getByRole("tab", { name: "Diario", exact: true });
          const monthlyTab = page.getByRole("tab", { name: "Mensual", exact: true });
          await settle(page);

          const daily = await readMetrics(page);
          assert.equal(daily.asideDisplay, "none", "el rail de escritorio no debe mostrarse");
          assert.notEqual(daily.mobileNavDisplay, "none");
          assert.equal(daily.mobileNavLinks, 5, "la barra inferior conserva sus 5 accesos");
          assert.equal(Math.round(daily.main.left), 0);
          assert.equal(daily.asideCollapsed, "false");
          assert.equal(await dailyTab.getAttribute("aria-selected"), "true");

          await monthlyTab.click();
          await settle(page);
          const monthly = await readMetrics(page);
          assert.equal(monthly.asideDisplay, "none");
          assert.notEqual(monthly.mobileNavDisplay, "none");
          assert.equal(monthly.mobileNavLinks, 5);
          assert.equal(Math.round(monthly.main.left), 0);
          assert.equal(monthly.asideCollapsed, "false");
          assert.equal(await monthlyTab.getAttribute("aria-selected"), "true");
          assert.ok(
            Math.abs(monthly.config.width - daily.config.width) <= 1,
            "en móvil la tarjeta de configuración debe conservar su ancho",
          );
          assert.ok(
            Math.abs(monthly.preview.width - daily.preview.width) <= 1,
            "en móvil la vista previa debe conservar su ancho",
          );
          assert.equal(monthly.overflowX, 0);

          assert.deepEqual(pageErrors, [], "La página no debe lanzar errores de JavaScript");
        } finally {
          await context.close();
        }
      });
    } finally {
      await browser?.close();
      await nextDev?.stop();
      await fakeSupabase.close();
    }
  },
);
