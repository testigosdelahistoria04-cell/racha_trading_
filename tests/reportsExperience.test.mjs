import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  REPORT_LIGHTBOX_PIXEL_RATIO,
  REPORT_LIGHTBOX_ZOOM,
  reportLightboxMonthLabel,
} from "../src/lib/reportLightbox.ts";
import { reportInfographicBaseSize } from "../src/lib/reportInfographicCanvas.ts";
import { monthLabelEs } from "../src/lib/calendar.ts";

function readSource(relativePath) {
  return readFileSync(new URL(`../${relativePath}`, import.meta.url), "utf8");
}

/* -------------------------------------------------------------------------- */
/*  Visor mensual: etiqueta y resolución                                      */
/* -------------------------------------------------------------------------- */

test("visor mensual: etiqueta «Diciembre 2026» y render a 3× (1600×900 → 4800×2700)", () => {
  assert.equal(reportLightboxMonthLabel("2026-12-01"), "Diciembre 2026");
  assert.equal(reportLightboxMonthLabel("2026-01-01"), "Enero 2026");
  assert.equal(reportLightboxMonthLabel("2027-02-01"), "Febrero 2027");
  assert.equal(reportLightboxMonthLabel("2026-12"), "Diciembre 2026");
  assert.equal(reportLightboxMonthLabel("2026-12-01"), monthLabelEs("2026-12"));

  assert.equal(REPORT_LIGHTBOX_PIXEL_RATIO, 3);
  assert.equal(REPORT_LIGHTBOX_ZOOM, 1.6);
  const base = reportInfographicBaseSize("monthly");
  assert.deepEqual(base, { width: 1600, height: 900 });
  assert.equal(base.width * REPORT_LIGHTBOX_PIXEL_RATIO, 4800);
  assert.equal(base.height * REPORT_LIGHTBOX_PIXEL_RATIO, 2700);
});

/* -------------------------------------------------------------------------- */
/*  Layout uniforme: sin rail compacto automático ni reglas solo de Mensual   */
/* -------------------------------------------------------------------------- */

test("AppShell conserva el rail estándar de 254 px sin colapso automático", () => {
  const shell = readSource("src/components/layout/AppShell.tsx");
  assert.match(shell, /w-\[254px\]/, "el aside de escritorio debe medir 254 px");
  assert.match(shell, /lg:pl-\[254px\]/, "el contenido debe reservar el ancho del rail normal");
  assert.match(shell, /max-w-\[1320px\]/, "el contenido debe conservar el ancho estándar");

  for (const token of [
    "SidebarContext",
    "useSidebar",
    "SidebarProvider",
    "reportsMonthlyLayout",
    "collapsed",
    "toggleCollapsed",
    "Colapsar menú",
    "Expandir menú",
    "max-w-[1680px]",
    "lg:pl-[72px]",
    "w-[72px]",
  ]) {
    assert.equal(shell.includes(token), false, `AppShell no debe contener «${token}»`);
  }
});

test("Informes: mismo grid y misma vista previa para Diario, Semanal y Mensual", () => {
  const view = readSource("src/components/reports/ReportsPageView.tsx");
  assert.match(
    view,
    /mt-4 grid items-start gap-6 xl:mt-5 xl:grid-cols-\[minmax\(0,390px\)_minmax\(0,450px\)\] xl:justify-center xl:gap-9/,
    "los tres períodos deben compartir el grid estándar",
  );
  assert.match(
    view,
    /data-report-preview className="mx-auto w-full max-w-\[450px\]"/,
    "los tres períodos deben compartir el contenedor de vista previa",
  );
  for (const token of [
    "compact={isMonthly}",
    "max-w-[980px]",
    "xl:grid-cols-[minmax(0,340px)_minmax(0,1fr)]",
    "xl:grid-cols-[minmax(0,290px)_minmax(0,1fr)]",
    'isMonthly && "',
    "lg:p-3.5",
    "useSidebar",
    "sidebarCollapsedForReportPeriod",
    "reportsMonthlyLayout",
  ]) {
    assert.equal(view.includes(token), false, `ReportsPageView no debe contener «${token}»`);
  }

  const canvas = readSource("src/components/reports/ReportInfographicCanvas.tsx");
  assert.match(canvas, /<figure[\s\S]*?className="mx-auto w-full max-w-\[450px\]"/);
  assert.equal(canvas.includes('isMonthly ? "max-w-none"'), false);
  assert.equal(canvas.includes("R, USD o Ambos"), false);
});

/* -------------------------------------------------------------------------- */
/*  Sin selector de resultados: Ambos para cuenta activa, R puro consolidado   */
/* -------------------------------------------------------------------------- */

test("Informes: sin selector RESULTADOS PRINCIPALES y modo Ambos fijo en cuenta activa", () => {
  const view = readSource("src/components/reports/ReportsPageView.tsx");
  for (const token of [
    "Resultados principales",
    "RESULTADOS PRINCIPALES",
    "Formato de los resultados principales",
    "DISPLAY_MODES",
    "setDisplayMode",
    "useState<PerformanceReportDisplayMode>",
  ]) {
    assert.equal(view.includes(token), false, `ReportsPageView no debe contener «${token}»`);
  }
  assert.match(
    view,
    /const effectiveDisplayMode: PerformanceReportDisplayMode = isConsolidated \? "R" : "BOTH";/,
    "cuenta activa → Ambos; consolidado por sistema → R puro",
  );
  assert.ok(
    view.includes("report.scope === \"system\"") || view.includes('scope === "system"'),
    "el alcance consolidado debe seguir existiendo",
  );
});

/* -------------------------------------------------------------------------- */
/*  Botón Ampliar y Lightbox                                                   */
/* -------------------------------------------------------------------------- */

test("Informes: el botón Ampliar aparece justo debajo de la vista previa solo en Mensual", () => {
  const view = readSource("src/components/reports/ReportsPageView.tsx");
  const boundaryClose = view.indexOf("</ReportPreviewBoundary>");
  const expandIndex = view.indexOf("data-report-expand");
  assert.ok(boundaryClose > 0 && expandIndex > boundaryClose, "el botón debe ir después de la vista previa");
  assert.match(
    view,
    /\{isMonthly \? \(\s*<button\s+ref=\{lightboxTriggerRef\}/,
    "el botón debe estar condicionado al período Mensual",
  );
  assert.match(view, /<Maximize2/, "el botón debe llevar icono de expandir");
  assert.match(view, />\s*Ampliar a pantalla completa\s*</, "el botón debe etiquetarse Ampliar a pantalla completa");
  assert.match(view, /<ReportMonthlyLightbox/, "el visor debe montarse desde Informes");
  assert.match(view, /onPreviousMonth=\{\(\) => goToAnchor\(-1\)\}/);
  assert.match(view, /onNextMonth=\{\(\) => goToAnchor\(1\)\}/);
});

test("Lightbox mensual: overlay fijo, Escape, flechas, indicador de mes y cierre accesible", () => {
  const lightbox = readSource("src/components/reports/ReportMonthlyLightbox.tsx");
  for (const token of [
    'role="dialog"',
    'aria-modal="true"',
    "fixed inset-0 z-50",
    "report-lightbox",
    "bg-[var(--lightbox-backdrop)]",
    "event.key === \"Escape\"",
    "event.key === \"ArrowLeft\"",
    "event.key === \"ArrowRight\"",
    "Mes anterior",
    "Mes siguiente",
    "Volver a vista normal",
    "data-lightbox-controls",
    "data-lightbox-month",
    "document.body.style.overflow",
    "createPortal",
    "REPORT_LIGHTBOX_PIXEL_RATIO",
    "reportLightboxMonthLabel",
    "resolvedTheme",
    "ensureReportFonts",
    "renderPerformanceReportToCanvas",
    "max-h-[calc(100dvh-52px)]",
    "max-w-[98vw]",
    "object-contain",
    "p-1 sm:p-2",
    "h-[var(--lightbox-bar-height)]",
    "data-lightbox-zoomed",
    "data-lightbox-pan-x",
    "REPORT_LIGHTBOX_ZOOM",
    "onPointerDown={handleCanvasPointerDown}",
    "onPointerUp={handleCanvasPointerUp}",
    "DOUBLE_TAP_WINDOW_MS",
    "Arrastra para mover",
    "Anterior",
    "Siguiente",
    "Vista normal",
    "Cerrar",
  ]) {
    assert.ok(lightbox.includes(token), `ReportMonthlyLightbox debe incluir «${token}»`);
  }
  for (const token of [
    "max-w-[760px]",
    "p-3 pb-2 sm:p-6 sm:pb-3",
    "max-h-full w-auto max-w-full",
    "pb-[calc(env(safe-area-inset-bottom)+0.75rem)]",
  ]) {
    assert.equal(lightbox.includes(token), false, `el visor no debe conservar «${token}»`);
  }
  assert.match(
    lightbox,
    /const effectiveDisplayMode: PerformanceReportDisplayMode = consolidated \? "R" : displayMode;/,
    "el visor respeta R puro en consolidado y Ambos en cuenta activa",
  );
});

test("visor mensual compacto: barra de 44 px y gesto de zoom definidos en globals.css", () => {
  const css = readSource("src/app/globals.css");
  assert.match(css, /--lightbox-bar-height:\s*2\.75rem;/);
  assert.match(css, /--lightbox-zoom-transition:\s*180ms/);
  assert.match(css, /\.report-lightbox\s*\{[\s\S]*?overscroll-behavior:\s*contain;/);

  const lightbox = readSource("src/components/reports/ReportMonthlyLightbox.tsx");
  assert.match(lightbox, /const DOUBLE_TAP_WINDOW_MS = 400;/);
  assert.match(lightbox, /const DOUBLE_TAP_DISTANCE_PX = 32;/);
  assert.match(lightbox, /const DRAG_THRESHOLD_PX = 6;/);
  assert.match(lightbox, /scale\(\$\{\s*zoomed \? REPORT_LIGHTBOX_ZOOM : 1\s*\}\)/);
  assert.match(lightbox, /clampPan\(/);
});
