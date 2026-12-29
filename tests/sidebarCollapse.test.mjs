import test from "node:test";
import assert from "node:assert/strict";
import {
  DESKTOP_SIDEBAR_MEDIA_QUERY,
  SIDEBAR_COLLAPSED_WIDTH_PX,
  SIDEBAR_EXPANDED_WIDTH_PX,
  isReportsPath,
  shouldRestoreSidebarOnNavigation,
  sidebarCollapsedForReportPeriod,
  sidebarWidthFor,
} from "../src/lib/sidebar.ts";

/* -------------------------------------------------------------------------- */
/*  Colapso automático de /informes por período                               */
/* -------------------------------------------------------------------------- */

test("rail automático: Mensual colapsa en escritorio y Diario/Semanal restauran", () => {
  assert.equal(sidebarCollapsedForReportPeriod("monthly", true), true);
  assert.equal(sidebarCollapsedForReportPeriod("daily", true), false);
  assert.equal(sidebarCollapsedForReportPeriod("weekly", true), false);
});

test("rail automático: en móvil nunca se toca el estado de la barra", () => {
  for (const period of ["monthly", "daily", "weekly", null]) {
    assert.equal(
      sidebarCollapsedForReportPeriod(period, false),
      null,
      `móvil + ${String(period)} no debe pedir cambios`,
    );
  }
  assert.equal(sidebarCollapsedForReportPeriod(null, true), null);
});

test("restauración al navegar: abandonar /informes siempre vuelve a ancho completo", () => {
  assert.equal(isReportsPath("/informes"), true);
  assert.equal(isReportsPath("/informes/"), true);
  assert.equal(isReportsPath("/informes/2026-12"), true);
  assert.equal(isReportsPath("/informe"), false);
  assert.equal(isReportsPath("/"), false);
  assert.equal(isReportsPath(null), false);

  assert.equal(shouldRestoreSidebarOnNavigation("/informes", "/bitacora"), true);
  assert.equal(shouldRestoreSidebarOnNavigation("/informes", "/"), true);
  assert.equal(shouldRestoreSidebarOnNavigation("/informes/2026-12", "/cuentas"), true);

  assert.equal(shouldRestoreSidebarOnNavigation("/bitacora", "/informes"), false);
  assert.equal(shouldRestoreSidebarOnNavigation("/informes", "/informes"), false);
  assert.equal(shouldRestoreSidebarOnNavigation("/informes", "/informes/2026-12"), false);
  assert.equal(shouldRestoreSidebarOnNavigation("/bitacora", "/calendario"), false);
  assert.equal(shouldRestoreSidebarOnNavigation(null, "/informes"), false);
  assert.equal(shouldRestoreSidebarOnNavigation("/informes", null), true);
});

/* -------------------------------------------------------------------------- */
/*  Geometría del rail                                                        */
/* -------------------------------------------------------------------------- */

test("geometría del rail: 72 px compacto y 254 px completo, breakpoint lg", () => {
  assert.equal(SIDEBAR_COLLAPSED_WIDTH_PX, 72);
  assert.equal(SIDEBAR_EXPANDED_WIDTH_PX, 254);
  assert.equal(sidebarWidthFor(true), 72);
  assert.equal(sidebarWidthFor(false), 254);
  assert.equal(DESKTOP_SIDEBAR_MEDIA_QUERY, "(min-width: 1024px)");
});
