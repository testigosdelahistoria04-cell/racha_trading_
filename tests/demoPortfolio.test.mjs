import test from "node:test";
import assert from "node:assert/strict";
import {
  DEMO_BASE_SYMBOLS,
  DEMO_BUSINESS_DAYS,
  DEMO_PORTFOLIO_CONFIG,
  DEMO_PORTFOLIO_NAME,
  DEMO_TRADE_COUNT,
  buildDemoTrades,
  getLastBusinessDates,
  resolveDemoBaseAssets,
} from "../src/lib/demo/demoPortfolio.ts";
import { isoWeekdayFromDate } from "../src/lib/tradingAnalytics.ts";

const NOW = new Date("2026-12-24T12:00:00-05:00");

const assets = [
  { id: 1, simbolo: "XAUUSD", rr_objetivo: 0.5, desplazamiento_dia: 1, orden_intradia: 1 },
  { id: 2, simbolo: "JP225", rr_objetivo: 0.5, desplazamiento_dia: 1, orden_intradia: 2 },
  { id: 3, simbolo: "HK50", rr_objetivo: 0.5, desplazamiento_dia: 1, orden_intradia: 3 },
  { id: 4, simbolo: "UK100", rr_objetivo: 0.5, desplazamiento_dia: 0, orden_intradia: 4 },
  { id: 5, simbolo: "NAS100", rr_objetivo: 2, desplazamiento_dia: 0, orden_intradia: 5 },
];

const trades = buildDemoTrades({
  portfolioId: "11111111-1111-4111-8111-111111111111",
  assets,
  now: NOW,
  makeId: (() => {
    let sequence = 0;
    return () => `demo-trade-${String(++sequence).padStart(2, "0")}`;
  })(),
});

test("Demo: configuración exacta solicitada", () => {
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
});

test("Demo: activos base se resuelven ordenados y se ignoran activos no base", () => {
  const resolved = resolveDemoBaseAssets([...assets].reverse());
  assert.deepEqual(resolved.map((asset) => asset.id), [1, 2, 3, 4]);
  assert.equal(resolveDemoBaseAssets(assets.slice(0, 3)).length, 3);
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

  // Si hoy es domingo, la última fecha hábil es el viernes anterior.
  const sundayDates = getLastBusinessDates("2026-12-27T12:00:00-05:00", 30);
  assert.equal(sundayDates.at(-1), "2026-12-25");
  assert.equal(sundayDates.length, 30);
});

test("Demo: 60 trades en 30 días hábiles, 2 por día, sin fines de semana ni activos extra", () => {
  assert.equal(trades.length, DEMO_TRADE_COUNT);
  assert.equal(trades.length, 60);
  const dates = [...new Set(trades.map((trade) => trade.fecha_operativa))];
  assert.equal(dates.length, 30);
  const perDate = new Map(dates.map((date) => [date, 0]));
  for (const trade of trades) perDate.set(trade.fecha_operativa, perDate.get(trade.fecha_operativa) + 1);
  assert.ok([...perDate.values()].every((count) => count === 2));
  for (const date of dates) {
    const weekday = isoWeekdayFromDate(date);
    assert.ok(weekday >= 1 && weekday <= 5);
  }
  assert.ok(trades.every((trade) => trade.asset_id >= 1 && trade.asset_id <= 4));
  assert.ok(trades.every((trade) => trade.portfolio_id === "11111111-1111-4111-8111-111111111111"));
  assert.equal(new Set(trades.map((trade) => trade.id)).size, 60);
  assert.equal(new Set(trades.map((trade) => trade.created_at)).size, 60);
});

test("Demo: distribución por activo, tasa de acierto 70–72 % y mayoría +0.5R / −1R", () => {
  const byAsset = new Map();
  for (const trade of trades) byAsset.set(trade.asset_id, (byAsset.get(trade.asset_id) ?? 0) + 1);
  assert.deepEqual([...byAsset.entries()].sort((a, b) => a[0] - b[0]), [[1, 15], [2, 15], [3, 15], [4, 15]]);

  const wins = trades.filter((trade) => trade.resultado_r > 0).length;
  const losses = trades.filter((trade) => trade.resultado_r < 0).length;
  assert.equal(wins, 43);
  assert.equal(losses, 17);
  const winRate = (wins / trades.length) * 100;
  assert.ok(winRate >= 70 && winRate <= 72, `Win rate fuera de rango: ${winRate}`);

  const counts = new Map();
  for (const trade of trades) {
    const key = String(trade.resultado_r);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  assert.equal(counts.get("0.5"), 38);
  assert.equal(counts.get("0.42"), 3);
  assert.equal(counts.get("1.05"), 2);
  assert.equal(counts.get("-1"), 12);
  assert.equal(counts.get("-1.05"), 3);
  assert.equal(counts.get("-1.1"), 2);
  assert.equal((counts.get("0.5") ?? 0) + (counts.get("-1") ?? 0), 50);
});

test("Demo: etiquetas técnicas, notas, plan 0,5R y todos los precios son finitos", () => {
  const labels = new Map();
  for (const trade of trades) {
    labels.set(trade.etiqueta_ejecucion, (labels.get(trade.etiqueta_ejecucion) ?? 0) + 1);
    assert.equal(trade.rr_planificado, 0.5);
    assert.ok(Number.isFinite(trade.resultado_r));
    assert.ok(trade.notas.trim().length > 0);
    assert.match(trade.created_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.equal(trade.created_at.slice(0, 10), trade.fecha_operativa);
  }
  assert.equal(labels.get("Ejecución limpia"), 50);
  assert.equal(labels.get("Slippage / Spread"), 4);
  assert.equal(labels.get("Noticia / Volatilidad"), 6);
});

test("Demo: racha perdedora de 5 y dos días planos para analítica avanzada", () => {
  let current = 0;
  let max = 0;
  for (const trade of trades) {
    if (trade.resultado_r < 0) {
      current += 1;
      max = Math.max(max, current);
    } else {
      current = 0;
    }
  }
  assert.equal(max, 5);

  const dailyR = new Map();
  for (const trade of trades) {
    dailyR.set(trade.fecha_operativa, (dailyR.get(trade.fecha_operativa) ?? 0) + trade.resultado_r);
  }
  const flatDays = [...dailyR.values()].filter((value) => Math.abs(value) < 1e-9);
  assert.equal(flatDays.length, 2);
  const positiveDays = [...dailyR.values()].filter((value) => value > 0).length;
  const negativeDays = [...dailyR.values()].filter((value) => value < 0).length;
  assert.ok(positiveDays > 0 && negativeDays > 0);
});

test("Demo: el generador no depende de los activos fuera del catálogo base y falla si faltan", () => {
  assert.equal(trades.some((trade) => trade.asset_id === 5), false);
  assert.throws(
    () => buildDemoTrades({ portfolioId: "x", assets: assets.slice(0, 3), now: NOW }),
    /Faltan activos base/,
  );
});
