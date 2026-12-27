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
 * Regresión visual del modal de Crear / Editar Cuenta (/cuentas).
 *
 * Se ejecuta contra la app real en Chrome (headless) con un Supabase local
 * simulado: abre el modal, baja hasta «Interés compuesto», alterna Sí/No
 * varias veces y comprueba que el cuerpo desplazable no salta ni queda en
 * blanco. También cubre los demás selectores internos del modal.
 */

const VIEWPORTS = [
  { name: "escritorio", width: 1280, height: 800 },
  { name: "móvil", width: 390, height: 844 },
];

const chromeExecutable = findChromeExecutable();

/** Estado del modal medido en el navegador: scroll, geometría y controles. */
function readModalState(page, anchorText) {
  return page.evaluate((label) => {
    const dialog = document.querySelector("dialog[open]");
    if (!dialog) return { open: false };

    const scrollers = [...dialog.querySelectorAll("div")].filter((element) => {
      const overflowY = getComputedStyle(element).overflowY;
      return (
        (overflowY === "auto" || overflowY === "scroll") &&
        element.clientHeight > 0 &&
        element.scrollHeight > element.clientHeight + 1
      );
    });
    const scroller = scrollers.sort((a, b) => b.scrollHeight - a.scrollHeight)[0] ?? null;

    const rect = (element) => {
      if (!element) return null;
      const box = element.getBoundingClientRect();
      return {
        top: box.top,
        bottom: box.bottom,
        left: box.left,
        right: box.right,
        height: box.height,
        width: box.width,
      };
    };

    const anchor = [...dialog.querySelectorAll("legend, p, span, h3, h4")].find(
      (element) => element.textContent.trim() === label,
    );
    const group = anchor?.closest("fieldset, section, [role='group']") ?? anchor?.parentElement ?? null;

    // ¿Hay contenido real pintado dentro del área visible del scroller?
    let visibleContent = false;
    if (scroller) {
      const viewport = scroller.getBoundingClientRect();
      const controls = [...scroller.querySelectorAll("button, input, select, legend, label")];
      visibleContent = controls.some((element) => {
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          box.width > 1 &&
          box.height > 1 &&
          box.bottom > viewport.top + 1 &&
          box.top < viewport.bottom - 1
        );
      });
    }

    return {
      open: true,
      scrollTop: scroller?.scrollTop ?? null,
      scrollHeight: scroller?.scrollHeight ?? null,
      clientHeight: scroller?.clientHeight ?? null,
      scroller: rect(scroller),
      dialogScrollTop: dialog.scrollTop,
      anchor: rect(anchor),
      group: rect(group),
      dialog: rect(dialog),
      viewport: { width: window.innerWidth, height: window.innerHeight },
      visibleContent,
      active: group
        ? {
            checked: [...group.querySelectorAll("input[type='radio']")].find((input) => input.checked)
              ?.value ?? null,
            pressed: [...group.querySelectorAll("button")].map((button) => ({
              text: button.textContent.trim(),
              pressed: button.getAttribute("aria-pressed"),
              type: button.getAttribute("type"),
            })),
          }
        : null,
    };
  }, anchorText);
}

/** Baja el cuerpo del modal hasta dejar el grupo `anchorText` visible. */
function scrollToAnchor(page, anchorText) {
  return page.evaluate((label) => {
    const dialog = document.querySelector("dialog[open]");
    const scroller = [...dialog.querySelectorAll("div")]
      .filter((element) => {
        const overflowY = getComputedStyle(element).overflowY;
        return (
          (overflowY === "auto" || overflowY === "scroll") &&
          element.clientHeight > 0 &&
          element.scrollHeight > element.clientHeight + 1
        );
      })
      .sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
    if (!scroller) throw new Error("No se encontró el cuerpo desplazable del modal");

    const anchor = [...dialog.querySelectorAll("legend, p, span, h3, h4")].find(
      (element) => element.textContent.trim() === label,
    );
    if (!anchor) throw new Error(`No se encontró el texto «${label}» dentro del modal`);

    const group = anchor.closest("fieldset, section, [role='group']") ?? anchor.parentElement;
    const scrollerBox = scroller.getBoundingClientRect();
    const groupBox = group.getBoundingClientRect();
    const target =
      scroller.scrollTop +
      (groupBox.top - scrollerBox.top) -
      Math.max(16, (scroller.clientHeight - groupBox.height) / 3);
    scroller.scrollTop = Math.max(0, target);
    return scroller.scrollTop;
  }, anchorText);
}

async function settle(page) {
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(null)));
      }),
  );
}

function assertModalHealthy(state, context) {
  assert.equal(state.open, true, `${context}: el modal debe seguir abierto`);
  assert.ok(state.scroller, `${context}: debe existir el cuerpo desplazable`);
  assert.ok(state.clientHeight > 0, `${context}: el cuerpo debe tener altura visible`);
  assert.equal(
    state.dialogScrollTop,
    0,
    `${context}: el <dialog> se desplazó por dentro (scrollTop=${state.dialogScrollTop})`,
  );
  assert.ok(
    state.scrollTop >= 0 && state.scrollTop <= state.scrollHeight - state.clientHeight + 1,
    `${context}: scrollTop fuera de rango (${state.scrollTop} de ${state.scrollHeight}/${state.clientHeight})`,
  );
  const { scroller, viewport, dialog } = state;
  assert.ok(
    scroller.top >= -1 && scroller.bottom <= viewport.height + 1,
    `${context}: el cuerpo desplazable quedó fuera del viewport (${JSON.stringify(scroller)} / ${JSON.stringify(viewport)})`,
  );
  assert.ok(
    dialog.top >= -1 && dialog.bottom <= viewport.height + 1,
    `${context}: la caja del modal quedó fuera del viewport (${JSON.stringify(dialog)})`,
  );
  assert.equal(
    state.visibleContent,
    true,
    `${context}: el cuerpo del modal quedó en blanco (scrollTop=${state.scrollTop})`,
  );
}

function assertAnchorVisible(state, context) {
  const { scroller, group, anchor } = state;
  assert.ok(group && anchor, `${context}: no se midió el grupo de controles`);
  assert.ok(
    group.bottom > scroller.top + 1 && group.top < scroller.bottom - 1,
    `${context}: el grupo salió del área visible (grupo=${JSON.stringify(group)}, scroller=${JSON.stringify(scroller)})`,
  );
  assert.ok(
    anchor.bottom > scroller.top + 1 && anchor.top < scroller.bottom - 1,
    `${context}: el ancla salió del área visible (anchor=${JSON.stringify(anchor)}, scroller=${JSON.stringify(scroller)})`,
  );
}

async function clickAndSettle(locator) {
  await locator.click();
  await settle(locator.page());
}

test(
  "modal de cuenta: Interés compuesto y selectores internos no saltan ni dejan el modal en blanco",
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

    const fakeSupabase = await startFakeSupabase();
    let nextDev;
    let browser;
    try {
      nextDev = await startNextDev({ supabaseUrl: fakeSupabase.url });
      browser = await chromium.launch({ executablePath: chrome, headless: true });

      for (const viewport of VIEWPORTS) {
        await t.test(`${viewport.name} ${viewport.width}x${viewport.height}`, async () => {
          const context = await browser.newContext({
            viewport: { width: viewport.width, height: viewport.height },
            locale: "es-CO",
          });
          await context.addCookies([buildSessionCookie(fakeSupabase.url, nextDev.baseUrl)]);
          const page = await context.newPage();
          const pageErrors = [];
          page.on("pageerror", (error) => pageErrors.push(String(error)));

          try {
            await page.goto(`${nextDev.baseUrl}/cuentas`, { waitUntil: "domcontentloaded" });
            await page
              .getByRole("button", { name: "Nueva cuenta", exact: true })
              .first()
              .click();
            const dialog = page.locator("dialog[open]");
            await dialog.getByRole("heading", { name: "Abre una nueva cuenta" }).waitFor({
              state: "visible",
              timeout: 30_000,
            });

            // 1) Estructura: cabecera fija, un único cuerpo desplazable con
            //    overflow-anchor: none y pie fijo fuera del scroller.
            const structure = await dialog.evaluate((dialogElement) => {
              const scroller = [...dialogElement.querySelectorAll("div")]
                .filter((element) => {
                  const overflowY = getComputedStyle(element).overflowY;
                  return (
                    (overflowY === "auto" || overflowY === "scroll") &&
                    element.clientHeight > 0 &&
                    element.scrollHeight > element.clientHeight + 1
                  );
                })
                .sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
              const submit = dialogElement.querySelector("button[type='submit']");
              return {
                scrollerFound: Boolean(scroller),
                overflowAnchor: scroller ? getComputedStyle(scroller).overflowAnchor : null,
                overscrollY: scroller ? getComputedStyle(scroller).overscrollBehaviorY : null,
                submitInsideScroller:
                  scroller && submit ? scroller.contains(submit) : null,
                stickyInsideScroller: scroller
                  ? [...scroller.querySelectorAll("*")].some(
                      (element) => getComputedStyle(element).position === "sticky",
                    )
                  : null,
                hiddenControls: scroller
                  ? scroller.querySelectorAll(
                      "input.sr-only, select.sr-only, textarea.sr-only, button.sr-only",
                    ).length
                  : null,
                dialogOverflow: getComputedStyle(dialogElement).overflow,
              };
            });
            assert.equal(structure.scrollerFound, true, "Debe existir el cuerpo desplazable del modal");
            assert.equal(
              structure.overflowAnchor,
              "none",
              "El cuerpo del modal debe tener overflow-anchor: none",
            );
            assert.equal(
              structure.overscrollY,
              "contain",
              "El cuerpo del modal debe tener overscroll-behavior: contain",
            );
            assert.equal(
              structure.submitInsideScroller,
              false,
              "El pie con el botón de guardar no debe vivir dentro del área desplazable",
            );
            assert.equal(
              structure.stickyInsideScroller,
              false,
              "El cuerpo del modal no debe usar position: sticky",
            );
            assert.equal(
              structure.hiddenControls,
              0,
              "No debe haber controles sr-only (radios ocultos) dentro del cuerpo del modal",
            );
            assert.equal(
              structure.dialogOverflow,
              "clip",
              "El <dialog> no debe ser un contenedor de scroll propio",
            );

            // Todos los botones del cuerpo desplazable deben ser type="button"
            // (el único submit es el botón del pie, fuera del scroller).
            const bodyButtons = await dialog
              .locator("form > div.overflow-y-auto button")
              .evaluateAll((buttons) =>
                buttons.map((button) => ({
                  text: button.textContent.trim(),
                  type: button.getAttribute("type"),
                })),
              );
            for (const button of bodyButtons) {
              assert.equal(
                button.type,
                "button",
                `El botón «${button.text}» del cuerpo debe ser type="button"`,
              );
            }

            // 2) Interés compuesto: bajar hasta el bloque y alternar Sí/No.
            await scrollToAnchor(page, "Interés compuesto");
            await settle(page);
            let state = await readModalState(page, "Interés compuesto");
            assertModalHealthy(state, "Interés compuesto (inicio)");
            assertAnchorVisible(state, "Interés compuesto (inicio)");
            const compoundTop = state.scrollTop;
            const compoundHeight = state.group.height;

            const compound = dialog.locator("fieldset", {
              has: page.locator("legend", { hasText: /^Interés compuesto$/ }),
            });
            for (const label of ["No", "Sí", "No", "Sí", "No", "Sí"]) {
              await clickAndSettle(compound.getByText(label, { exact: true }));
              state = await readModalState(page, "Interés compuesto");
              assertModalHealthy(state, `Interés compuesto (${label})`);
              assertAnchorVisible(state, `Interés compuesto (${label})`);
              assert.ok(
                Math.abs(state.scrollTop - compoundTop) <= 1,
                `Interés compuesto (${label}): el scroll saltó de ${compoundTop} a ${state.scrollTop}`,
              );
              assert.ok(
                Math.abs(state.group.height - compoundHeight) <= 1,
                `Interés compuesto (${label}): el bloque cambió de altura (${compoundHeight} → ${state.group.height})`,
              );
            }

            // 3) Tipo de drawdown total (Estático / Trailing).
            await scrollToAnchor(page, "Tipo de drawdown total");
            await settle(page);
            state = await readModalState(page, "Tipo de drawdown total");
            assertModalHealthy(state, "Tipo de drawdown total (inicio)");
            assertAnchorVisible(state, "Tipo de drawdown total (inicio)");
            const ddTop = state.scrollTop;
            const ddHeight = state.group.height;

            const ddType = dialog.locator("fieldset", {
              has: page.locator("legend", { hasText: /^Tipo de drawdown total$/ }),
            });
            for (const label of ["Trailing", "Estático", "Trailing", "Estático"]) {
              await clickAndSettle(ddType.getByText(label, { exact: true }));
              state = await readModalState(page, "Tipo de drawdown total");
              assertModalHealthy(state, `Tipo de drawdown total (${label})`);
              assertAnchorVisible(state, `Tipo de drawdown total (${label})`);
              assert.ok(
                Math.abs(state.scrollTop - ddTop) <= 1,
                `Tipo de drawdown total (${label}): el scroll saltó de ${ddTop} a ${state.scrollTop}`,
              );
              assert.ok(
                Math.abs(state.group.height - ddHeight) <= 1,
                `Tipo de drawdown total (${label}): el bloque cambió de altura (${ddHeight} → ${state.group.height})`,
              );
            }

            // 4) Tipo de cuenta: alternar entre Estándar, Axi y Fondeo desde
            //    una posición desplazada sin que el modal quede en blanco.
            await scrollToAnchor(page, "Tipo de cuenta");
            await settle(page);
            state = await readModalState(page, "Tipo de cuenta");
            assertModalHealthy(state, "Tipo de cuenta (inicio)");
            const typeTop = state.scrollTop;

            const accountType = dialog.locator("fieldset", {
              has: page.locator("legend", { hasText: /^Tipo de cuenta$/ }),
            });
            for (const label of ["Axi Select", "Cuenta de Fondeo", "Estándar / Personal"]) {
              await clickAndSettle(accountType.getByText(label, { exact: true }));
              state = await readModalState(page, "Tipo de cuenta");
              assertModalHealthy(state, `Tipo de cuenta (${label})`);
              assert.ok(
                Math.abs(state.scrollTop - typeTop) <= 1,
                `Tipo de cuenta (${label}): el scroll saltó de ${typeTop} a ${state.scrollTop}`,
              );
            }

            // 5) Cuenta de Fondeo: Etapa actual (y Tipo de DD) deben alternar
            //    sin mover el scroll ni vaciar el modal.
            await clickAndSettle(accountType.getByText("Cuenta de Fondeo", { exact: true }));
            await scrollToAnchor(page, "Etapa actual");
            await settle(page);
            state = await readModalState(page, "Etapa actual");
            assertModalHealthy(state, "Etapa actual (inicio)");
            assertAnchorVisible(state, "Etapa actual (inicio)");
            const stageTop = state.scrollTop;

            const stage = dialog.locator("[aria-labelledby='pf-prop-stage-label']");
            for (const label of ["Fase 2", "Fase 1", "Fase 2", "Fase 1"]) {
              await clickAndSettle(stage.getByText(label, { exact: true }));
              state = await readModalState(page, "Etapa actual");
              assertModalHealthy(state, `Etapa actual (${label})`);
              assertAnchorVisible(state, `Etapa actual (${label})`);
              assert.ok(
                Math.abs(state.scrollTop - stageTop) <= 1,
                `Etapa actual (${label}): el scroll saltó de ${stageTop} a ${state.scrollTop}`,
              );
            }

            assert.deepEqual(pageErrors, [], "La página no debe lanzar errores de JavaScript");
          } finally {
            await context.close();
          }
        });
      }
    } finally {
      await browser?.close();
      await nextDev?.stop();
      await fakeSupabase.close();
    }
  },
);
