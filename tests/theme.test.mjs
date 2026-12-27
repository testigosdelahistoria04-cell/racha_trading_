import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_THEME,
  THEME_COLORS,
  THEME_INIT_SCRIPT,
  THEME_PREFERENCES,
  THEME_STATUS_BAR_STYLES,
  THEME_STORAGE_KEY,
  isThemePreference,
  parseThemePreference,
  resolveTheme,
  themeColorFor,
} from "../src/lib/theme.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

test("preferencia de tema: valores válidos y oscuro por defecto", () => {
  assert.equal(DEFAULT_THEME, "dark");
  assert.deepEqual([...THEME_PREFERENCES], ["dark", "light", "system"]);

  for (const value of THEME_PREFERENCES) {
    assert.equal(isThemePreference(value), true);
    assert.equal(parseThemePreference(value), value);
  }

  for (const invalid of [null, undefined, "", "Dark", "sepia", "auto", "true"]) {
    assert.equal(isThemePreference(invalid), false);
    assert.equal(parseThemePreference(invalid), "dark");
  }
});

test("resolución del tema: oscuro, claro y automático (sistema)", () => {
  assert.equal(resolveTheme("dark", true), "dark");
  assert.equal(resolveTheme("dark", false), "dark");
  assert.equal(resolveTheme("light", true), "light");
  assert.equal(resolveTheme("light", false), "light");
  assert.equal(resolveTheme("system", true), "dark");
  assert.equal(resolveTheme("system", false), "light");
});

test("colores de la barra de estado por tema resuelto", () => {
  assert.equal(themeColorFor("dark"), "#050806");
  assert.equal(themeColorFor("light"), "#f2f5f0");
  assert.equal(THEME_STATUS_BAR_STYLES.dark, "black-translucent");
  assert.equal(THEME_STATUS_BAR_STYLES.light, "default");
  assert.match(THEME_INIT_SCRIPT, new RegExp(THEME_STORAGE_KEY));
  assert.match(THEME_INIT_SCRIPT, /localStorage\.getItem/);
  assert.match(THEME_INIT_SCRIPT, /data-theme/);
  assert.match(THEME_INIT_SCRIPT, /theme-color/);
});

/** Ejecuta el script inline del layout con un DOM mínimo y devuelve el resultado. */
function runInitScript({ stored = null, prefersDark = true, existingMetas = {}, storageThrows = false } = {}) {
  const metas = new Map();
  function makeMeta(name, content) {
    return {
      attributes: { name, content },
      setAttribute(key, value) {
        this.attributes[key] = String(value);
      },
      getAttribute(key) {
        return this.attributes[key];
      },
    };
  }
  for (const [name, content] of Object.entries(existingMetas)) {
    metas.set(name, makeMeta(name, content));
  }

  const created = [];
  const head = {
    appendChild(node) {
      const name = node.attributes.name;
      if (name) metas.set(name, node);
      created.push(node);
    },
  };
  const documentElement = {
    attributes: {},
    style: {},
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
  };
  const document = {
    documentElement,
    head,
    querySelector(selector) {
      const match = /^meta\[name="([^"]+)"\]$/.exec(selector);
      return match ? (metas.get(match[1]) ?? null) : null;
    },
    querySelectorAll(selector) {
      const match = /^meta\[name="([^"]+)"\]$/.exec(selector);
      if (!match) return [];
      const meta = metas.get(match[1]);
      return meta ? [meta] : [];
    },
    createElement() {
      return makeMeta(undefined, undefined);
    },
  };
  const window = {
    localStorage: {
      getItem(key) {
        if (storageThrows) throw new Error("bloqueado");
        return key === THEME_STORAGE_KEY ? stored : null;
      },
    },
    matchMedia(query) {
      assert.equal(query, "(prefers-color-scheme: dark)");
      return { matches: prefersDark };
    },
  };

  vm.runInNewContext(THEME_INIT_SCRIPT, { window, document });

  return {
    theme: documentElement.attributes["data-theme"],
    colorScheme: documentElement.style.colorScheme,
    themeColor: metas.get("theme-color")?.attributes.content,
    statusBarStyle: metas.get("apple-mobile-web-app-status-bar-style")?.attributes.content,
    created,
  };
}

test("script anti-flash: aplica el tema guardado antes de pintar", () => {
  const light = runInitScript({ stored: "light", prefersDark: true });
  assert.equal(light.theme, "light");
  assert.equal(light.colorScheme, "light");
  assert.equal(light.themeColor, THEME_COLORS.light);
  assert.equal(light.statusBarStyle, "default");

  const dark = runInitScript({ stored: "dark", prefersDark: false });
  assert.equal(dark.theme, "dark");
  assert.equal(dark.colorScheme, "dark");
  assert.equal(dark.themeColor, THEME_COLORS.dark);
  assert.equal(dark.statusBarStyle, "black-translucent");
});

test("script anti-flash: automático sigue al sistema y lo inválido cae a oscuro", () => {
  const autoDark = runInitScript({ stored: "system", prefersDark: true });
  assert.equal(autoDark.theme, "dark");

  const autoLight = runInitScript({ stored: "system", prefersDark: false });
  assert.equal(autoLight.theme, "light");
  assert.equal(autoLight.themeColor, THEME_COLORS.light);

  // Sin preferencia guardada (primera visita) el tema por defecto es oscuro.
  const firstVisit = runInitScript({ stored: null, prefersDark: false });
  assert.equal(firstVisit.theme, "dark");
  assert.equal(firstVisit.themeColor, THEME_COLORS.dark);

  const corrupted = runInitScript({ stored: "neon-verde", prefersDark: false });
  assert.equal(corrupted.theme, "dark");
});

test("script anti-flash: actualiza los metas existentes y no falla si localStorage está bloqueado", () => {
  const updated = runInitScript({
    stored: "light",
    existingMetas: {
      "theme-color": "#050806",
      "apple-mobile-web-app-status-bar-style": "black-translucent",
    },
  });
  assert.equal(updated.created.length, 0, "no debe duplicar metas existentes");
  assert.equal(updated.themeColor, "#f2f5f0");
  assert.equal(updated.statusBarStyle, "default");

  const blocked = runInitScript({ storageThrows: true });
  assert.equal(blocked.theme, "dark");
  assert.equal(blocked.themeColor, THEME_COLORS.dark);
});

/* ------------------------------------------------------------------ */
/*  Paleta: contraste WCAG y ausencia de colores fijos en las vistas   */
/* ------------------------------------------------------------------ */

function luminance(hex) {
  const clean = hex.replace("#", "");
  const channels = [0, 2, 4].map((offset) => parseInt(clean.slice(offset, offset + 2), 16) / 255);
  const linear = channels.map((value) =>
    value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4),
  );
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(foreground, background) {
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function parseTokens(block) {
  const tokens = {};
  for (const match of block.matchAll(/--racha-([a-z0-9-]+):\s*([^;]+);/g)) {
    tokens[match[1]] = match[2].trim();
  }
  return tokens;
}

const css = readFileSync(join(ROOT, "src/app/globals.css"), "utf8");
const darkBlock = /(?:^|\n):root\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
const lightBlock = /html\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
const darkTokens = parseTokens(darkBlock);
const lightTokens = parseTokens(lightBlock);

test("paleta: los colores de la barra de estado coinciden con --racha-bg", () => {
  assert.equal(darkTokens.bg, THEME_COLORS.dark);
  assert.equal(lightTokens.bg, THEME_COLORS.light);
});

test("paleta clara: textos, métricas y estados financieros superan 4.5:1", () => {
  assert.ok(Object.keys(lightTokens).length > 20, "bloque claro con tokens semánticos");

  const textTokens = ["ink", "mist", "dim", "faint", "mint", "coral", "gold", "sky"];
  const backgrounds = ["surface", "bg", "inset"];

  for (const fg of textTokens) {
    for (const bg of backgrounds) {
      const ratio = contrast(lightTokens[fg], lightTokens[bg]);
      assert.ok(
        ratio >= 4.5,
        `Contraste insuficiente en claro: --racha-${fg} (${lightTokens[fg]}) sobre --racha-${bg} (${lightTokens[bg]}) = ${ratio.toFixed(2)}:1`,
      );
    }
  }

  assert.ok(
    contrast(lightTokens["on-mint"], lightTokens.mint) >= 4.5,
    "El texto sobre botones mint debe superar 4.5:1 en claro",
  );
});

test("paleta oscura: métricas y estados mantienen alto contraste", () => {
  assert.ok(Object.keys(darkTokens).length > 20, "bloque oscuro con tokens semánticos");

  for (const fg of ["ink", "mist", "dim", "mint", "coral", "gold"]) {
    for (const bg of ["surface", "bg"]) {
      const ratio = contrast(darkTokens[fg], darkTokens[bg]);
      assert.ok(
        ratio >= 4.5,
        `Contraste insuficiente en oscuro: --racha-${fg} sobre --racha-${bg} = ${ratio.toFixed(2)}:1`,
      );
    }
  }

  assert.ok(contrast(darkTokens["on-mint"], darkTokens.mint) >= 4.5);
});

test("las vistas no contienen colores hexadecimales fijos (salvo la marca y los tokens de meta)", () => {
  const offenders = [];
  // La marca conserva su icono original y theme.ts define los hex de <meta theme-color>.
  const allowed = new Set([
    join(ROOT, "src/components/brand/Brand.tsx"),
    join(ROOT, "src/lib/theme.ts"),
  ]);

  function walk(directory) {
    for (const entry of readdirSync(directory)) {
      const absolute = join(directory, entry);
      if (statSync(absolute).isDirectory()) {
        walk(absolute);
      } else if (/\.(tsx|ts)$/.test(entry) && !allowed.has(absolute)) {
        const source = readFileSync(absolute, "utf8");
        if (/#[0-9a-fA-F]{3,8}\b/.test(source) || /\b(?:bg|text|border|ring)-(?:white|black)\b/.test(source)) {
          offenders.push(relative(ROOT, absolute));
        }
      }
    }
  }

  walk(join(ROOT, "src"));
  assert.deepEqual(offenders, [], "Estos archivos aún tienen colores fijos que rompen el modo claro");
});

test("paleta de infografías: día y noche comparten tokens y mantienen contraste", () => {
  const reportPalette = JSON.parse(
    readFileSync(join(ROOT, "src/lib/reportPalette.json"), "utf8"),
  );
  assert.deepEqual(
    Object.keys(reportPalette.light).sort(),
    Object.keys(reportPalette.dark).sort(),
    "las dos variantes deben exponer exactamente los mismos tokens",
  );
  for (const theme of ["dark", "light"]) {
    const tokens = reportPalette[theme];
    for (const foreground of ["ink", "mist", "dim", "mint", "mintBright", "gold", "coral"]) {
      const ratio = contrast(tokens[foreground], tokens.background);
      assert.ok(
        ratio >= 4.5,
        `Contraste insuficiente en infografía ${theme}: ${foreground} (${tokens[foreground]}) sobre background (${tokens.background}) = ${ratio.toFixed(2)}:1`,
      );
    }
    assert.notEqual(tokens.background, undefined);
    assert.notEqual(tokens.brandBarHigh, undefined);
  }
  assert.notEqual(reportPalette.dark.background, reportPalette.light.background);
  assert.notEqual(reportPalette.dark.ink, reportPalette.light.ink);
});
