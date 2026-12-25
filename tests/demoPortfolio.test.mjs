import test from "node:test";
import assert from "node:assert/strict";
import {
  DEMO_BASE_SYMBOLS,
  DEMO_BUSINESS_DAYS,
  DEMO_PORTFOLIO_CONFIG,
  DEMO_PORTFOLIO_NAME,
  DEMO_SYSTEM_TARGETS,
  DEMO_TRADE_COUNT,
  DEMO_TRADE_COUNT_PER_SYSTEM,
  buildDemoTrades,
  getLastBusinessDates,
  resolveDemoSystems,
} from "../src/lib/demo/demoPortfolio.ts";
import { isoWeekdayFromDate } from "../src/lib/tradingAnalytics.ts";

const NOW = new Date("2026-12-24T12:00:00-05:00");

const systems = [
  {
    id: "sys-05",
    nombre: "Sistema 1:0.5",
    rr_objetivo: 0.5,
    activo: true,
    created_at: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "sys-075",
    nombre: "Sistema 1:0.75",
    rr_objetivo: 0.75,
    activo: true,
    created_at: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "sys-ext",
    nombre: "Sistema 1:2",
    rr_objetivo: 2,
    activo: true,
    created_at: "2026-01-01T00:00:00.000Z",
  },
];

const catalog = [
  { id: 1, simbolo: "XAUUSD" },
  { id: 2, simbolo: "JP225" },
  { id: 3, simbolo: "HK50" },
  { id: 4, simbolo: "UK100" },
  { id: 5, simbolo: "NAS100" },
];

const BASE_CONFIG = [
  { assetId: 1, simbolo: "XAUUSD", offset: 1, order: 1 },
  { assetId: 2, simbolo: "JP225", offset: 1, order: 2 },
  { assetId: 3, simbolo: "HK50", offset: 1, order: 3 },
  { assetId: 4, simbolo: "UK100", offset: 0, order: 4 },
];

let configuredId = 0;
const systemAssets = systems.flatMap((system) =>
  BASE_CONFIG.map((config) => ({
    id: ++configuredId,
    system_id: system.id,
    asset_id: config.assetId,
    desplazamiento_dia: config.offset,
    orden_intradia: config.order,
    asset: { id: config.assetId, simbolo: config.simbolo },
  })),
);
// Un activo extra que no es base: la demo debe ignorarlo.
systemAssets.push({
  id: ++configuredId,
  system_id: "sys-05",
  asset_id: 5,
  desplazamiento_dia: 0,
  orden_intradia: 5,
  asset: { id: 5, simbolo: "NAS100" },
});

const resolved = resolveDemoSystems(systems, systemAssets);
const trades = buildDemoTrades({
  systems: resolved,
  now: NOW,
  makeId: (() => {
    let sequence = 0;
    return () => `demo-trade-${String(++sequence).padStart(3, "0")}`;
  })(),
});

const tradesFor = (systemId) => trades.filter((trade) => trade.system_id === systemId);

test("Demo: configuración exacta solicitada y ambos sistemas base", () => {
  assert.equal(DEMO_PORTFOLIO_NAME, "Demo Algorítmica (Prueba)");
  assert.deepEqual(DEMO_PORTFOLIO_CONFIG, {
    capital_base: 10_000,
    riesgo_por_operacion: 0.01,
    interes_compuesto: true,
    moneda: "USD",
    max_daily_dd_pct: 3,
    max_total_dd_pct: 8,
    tipo_dd_total: "trailing",
  });
  assert.deepEqual([...DEMO_BASE_SYMBOLS].sort(), ["HK50", "JP225", "UK100", "XAUUSD"]);
  assert.deepEqual([...DEMO_SYSTEM_TARGETS], [0.5, 0.75]);
  assert.equal(DEMO_TRADE_COUNT_PER_SYSTEM, 60);
  assert.equal(DEMO_TRADE_COUNT, 120);
  assert.equal(catalog.length > DEMO_BASE_SYMBOLS.length, true);
});

test("Demo: resuelve solo los dos sistemas base activos con sus 4 activos base ordenados", () => {
  assert.deepEqual(resolved.map((system) => system.id), ["sys-05", "sys-075"]);
  assert.deepEqual(resolved.map((system) => system.rr_objetivo), [0.5, 0.75]);
  for (const system of resolved) {
    assert.deepEqual(system.assets.map((asset) => asset.simbolo), ["XAUUSD", "JP225", "HK50", "UK100"]);
    assert.deepEqual(system.assets.map((asset) => asset.orden_intradia), [1, 2, 3, 4]);
    assert.equal(system.assets.some((asset) => asset.simbolo === "NAS100"), false);
  }
  assert.equal(resolveDemoSystems(systems.map((system) => ({ ...system, activo: system.id !== "sys-075" })), systemAssets).length, 1);
});

test("Demo: últimos 30 días hábiles de lunes a viernes, en orden ascendente", () => {
  const dates = getLastBusinessDates(NOW, DEMO_BUSINESS_DAYS);
  assert.equal(dates.length, 30);
  assert.equal(dates.at(-1), "2026-12-24");
  assert.equal(new Set(dates).size, 30);
  for (const date of dates) {
    const weekday = isoWeekdayFromDate(date);
    assert.ok(weekday >= 1 && weekday <= 5, `${date} debe ser día hábil`);
  }
  assert.deepEqual([...dates].sort(), dates);

  const sundayDates = getLastBusinessDates("2026-12-27T12:00:00-05:00", 30);
  assert.equal(sundayDates.at(-1), "2026-12-25");
  assert.equal(sundayDates.length, 30);
});

test("Demo: 120 trades demo en la Bitácora, 60 por sistema, 4 por día hábil", () => {
  assert.equal(trades.length, DEMO_TRADE_COUNT);
  assert.equal(tradesFor("sys-05").length, 60);
  assert.equal(tradesFor("sys-075").length, 60);
  const dates = [...new Set(trades.map((trade) => trade.fecha_operativa))];
  assert.equal(dates.length, 30);
  for (const date of dates) {
    assert.equal(trades.filter((trade) => trade.fecha_operativa === date).length, 4);
    for (const systemId of ["sys-05", "sys-075"]) {
      assert.equal(
        tradesFor(systemId).filter((trade) => trade.fecha_operativa === date).length,
        2,
      );
    }
  }
  assert.ok(trades.every((trade) => trade.es_demo === true));
  assert.ok(trades.every((trade) => trade.asset_id >= 1 && trade.asset_id <= 4));
  assert.equal(trades.some((trade) => "portfolio_id" in trade), false);
  assert.equal(new Set(trades.map((trade) => trade.id)).size, 120);
  assert.equal(new Set(trades.map((trade) => trade.created_at)).size, 120);
});

test("Demo: cada sistema usa sus 4 activos, 15 operaciones por activo", () => {
  for (const [systemId, target] of [["sys-05", 0.5], ["sys-075", 0.75]]) {
    const list = tradesFor(systemId);
    const byAsset = new Map();
    for (const trade of list) byAsset.set(trade.asset_id, (byAsset.get(trade.asset_id) ?? 0) + 1);
    assert.deepEqual(
      [...byAsset.entries()].sort((a, b) => a[0] - b[0]),
      [[1, 15], [2, 15], [3, 15], [4, 15]],
    );
    assert.ok(list.every((trade) => trade.rr_planificado === target));
    const wins = list.filter((trade) => trade.resultado_r > 0).length;
    const losses = list.filter((trade) => trade.resultado_r < 0).length;
    assert.equal(wins, 43);
    assert.equal(losses, 17);
    const winRate = (wins / list.length) * 100;
    assert.ok(winRate >= 70 && winRate <= 72, `Win rate fuera de rango: ${winRate}`);
  }
});

test("Demo: resultados del sistema 1:0.5 (+0.5R) y del 1:0.75 (+0.75R) son los esperados", () => {
  const counts05 = new Map();
  for (const trade of tradesFor("sys-05")) {
    const key = String(trade.resultado_r);
    counts05.set(key, (counts05.get(key) ?? 0) + 1);
  }
  assert.equal(counts05.get("0.5"), 38);
  assert.equal(counts05.get("0.42"), 3);
  assert.equal(counts05.get("1.05"), 2);
  assert.equal(counts05.get("-1"), 12);
  assert.equal(counts05.get("-1.05"), 3);
  assert.equal(counts05.get("-1.1"), 2);
  assert.equal((counts05.get("0.5") ?? 0) + (counts05.get("-1") ?? 0), 50);

  const counts075 = new Map();
  for (const trade of tradesFor("sys-075")) {
    const key = String(trade.resultado_r);
    counts075.set(key, (counts075.get(key) ?? 0) + 1);
  }
  assert.equal(counts075.get("0.75"), 38);
  assert.equal(counts075.get("0.63"), 3);
  assert.equal(counts075.get("1.05"), 2);
  assert.equal(counts075.get("-1"), 12);
  assert.equal(counts075.get("-1.05"), 3);
  assert.equal(counts075.get("-1.1"), 2);
});

test("Demo: etiquetas técnicas, notas, plan del sistema y todos los precios son finitos", () => {
  for (const systemId of ["sys-05", "sys-075"]) {
    const labels = new Map();
    for (const trade of tradesFor(systemId)) {
      labels.set(trade.etiqueta_ejecucion, (labels.get(trade.etiqueta_ejecucion) ?? 0) + 1);
      assert.ok(Number.isFinite(trade.resultado_r));
      assert.ok(trade.notas.trim().length > 0);
      assert.match(trade.created_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      assert.equal(trade.created_at.slice(0, 10), trade.fecha_operativa);
    }
    assert.equal(labels.get("Ejecución limpia"), 50);
    assert.equal(labels.get("Slippage / Spread"), 4);
    assert.equal(labels.get("Noticia / Volatilidad"), 6);
  }
});

test("Demo: racha perdedora de 5 y dos días planos por sistema", () => {
  for (const systemId of ["sys-05", "sys-075"]) {
    const list = tradesFor(systemId);
    let current = 0;
    let max = 0;
    for (const trade of list) {
      if (trade.resultado_r < 0) {
        current += 1;
        max = Math.max(max, current);
      } else {
        current = 0;
      }
    }
    assert.equal(max, 5);

    const dailyR = new Map();
    for (const trade of list) {
      dailyR.set(trade.fecha_operativa, (dailyR.get(trade.fecha_operativa) ?? 0) + trade.resultado_r);
    }
    const flatDays = [...dailyR.values()].filter((value) => Math.abs(value) < 1e-9);
    assert.equal(flatDays.length, 2);
    assert.ok([...dailyR.values()].some((value) => value > 0));
    assert.ok([...dailyR.values()].some((value) => value < 0));
  }
});

test("Demo: falla de forma explícita si faltan sistemas base o activos", () => {
  assert.throws(
    () => buildDemoTrades({ systems: resolved.slice(0, 1), now: NOW }),
    /Faltan sistemas base/,
  );
  assert.throws(
    () =>
      buildDemoTrades({
        systems: [{ ...resolved[0], assets: resolved[0].assets.slice(0, 3) }, resolved[1]],
        now: NOW,
      }),
    /Faltan activos base/,
  );
  assert.throws(
    () =>
      buildDemoTrades({
        systems: resolved.map((system) => ({
          ...system,
          assets: system.assets.map((asset, index) => ({
            ...asset,
            simbolo: index === 0 ? "NAS100" : asset.simbolo,
          })),
        })),
        now: NOW,
      }),
    /Faltan activos base/,
  );
});
