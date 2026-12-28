import test from "node:test";
import assert from "node:assert/strict";

import {
  buildHistorySessionOptions,
  filterTradesBySystemAsset,
  summarizeSessionHistory,
} from "../src/lib/logbookHistory.ts";

function trade(overrides = {}) {
  return {
    id: "trade",
    system_id: "sys-1",
    asset_id: 2,
    system_asset_id: 11,
    sesion: "Noche (Asia)",
    resultado_r: 0.5,
    ...overrides,
  };
}

function summaryOf(results) {
  return summarizeSessionHistory(results.map((resultado_r, index) => ({
    system_asset_id: 11,
    resultado_r,
    id: `t-${index}`,
  })));
}

/* -------------------------------------------------------------------------- */
/*  Filtrado estricto por system_asset_id                                      */
/* -------------------------------------------------------------------------- */

test("Filtro por system_asset_id: dos sesiones del mismo símbolo nunca se mezclan", () => {
  // BTCUSD en dos horarios del mismo sistema: misma asset_id y mismo símbolo.
  const trades = [
    trade({ id: "btc-noche-1", system_asset_id: 11, sesion: "Noche (Asia)", resultado_r: 0.75 }),
    trade({ id: "btc-dia-1", system_asset_id: 12, sesion: "Día (Europa/NY)", resultado_r: -1 }),
    trade({ id: "btc-noche-2", system_asset_id: 11, sesion: "Noche (Asia)", resultado_r: 0.75 }),
    trade({ id: "btc-dia-2", system_asset_id: 12, sesion: "Día (Europa/NY)", resultado_r: 0 }),
  ];

  assert.deepEqual(
    filterTradesBySystemAsset(trades, 11).map((item) => item.id),
    ["btc-noche-1", "btc-noche-2"],
    "solo las operaciones ligadas a system_asset_id 11",
  );
  assert.deepEqual(
    filterTradesBySystemAsset(trades, 12).map((item) => item.id),
    ["btc-dia-1", "btc-dia-2"],
    "solo las operaciones ligadas a system_asset_id 12",
  );
  assert.deepEqual(
    filterTradesBySystemAsset(trades, 99),
    [],
    "un id sin operaciones devuelve lista vacía",
  );
});

test("Filtro por system_asset_id: sin respaldo por símbolo ni match de operaciones legadas", () => {
  const legacy = trade({
    id: "legacy",
    system_asset_id: 0,
    asset_id: 11,
    sesion: "Noche (Asia)",
  });
  const explicitOtherSession = trade({
    id: "otra-sesion",
    system_asset_id: 12,
    asset_id: 11,
    sesion: "Noche (Asia)",
  });
  const configured = trade({
    id: "configurada",
    system_asset_id: 11,
    asset_id: 11,
    sesion: "Noche (Asia)",
  });
  const trades = [legacy, explicitOtherSession, configured];

  assert.deepEqual(
    filterTradesBySystemAsset(trades, 11).map((item) => item.id),
    ["configurada"],
    "aunque compartan símbolo y sesión, solo entra el system_asset_id exacto",
  );
  assert.deepEqual(
    filterTradesBySystemAsset(trades, 12).map((item) => item.id),
    ["otra-sesion"],
  );
});

test("Filtro por system_asset_id: null devuelve todo en orden y sin mutar la entrada", () => {
  const trades = [
    trade({ id: "a", system_asset_id: 11 }),
    trade({ id: "b", system_asset_id: 12 }),
    trade({ id: "c", system_asset_id: 0 }),
  ];
  const original = trades.map((item) => item.id);
  const result = filterTradesBySystemAsset(trades, null);

  assert.deepEqual(
    result.map((item) => item.id),
    ["a", "b", "c"],
    "null = sin filtro de sesión",
  );
  assert.notEqual(result, trades, "devuelve una copia");
  assert.deepEqual(
    trades.map((item) => item.id),
    original,
    "no muta el arreglo original",
  );
  assert.deepEqual(filterTradesBySystemAsset([], 11), []);
  assert.deepEqual(filterTradesBySystemAsset([], null), []);
});

/* -------------------------------------------------------------------------- */
/*  Resumen estadístico de la sesión                                           */
/* -------------------------------------------------------------------------- */

test("Resumen de sesión: totales, ganadas, perdidas, BE, Win Rate y PnL neto en R", () => {
  const summary = summaryOf([0.75, 0.75, -1, 0]);

  assert.equal(summary.total, 4);
  assert.equal(summary.wins, 2);
  assert.equal(summary.losses, 1);
  assert.equal(summary.breakeven, 1);
  assert.equal(summary.winRate, 50, "Win Rate = ganadas / total × 100 (los BE no ganan)");
  assert.equal(summary.netR, 0.5);
});

test("Resumen de sesión: solo ganadas, solo pérdidas y todas BE", () => {
  const allWins = summaryOf([0.5, 0.5, 0.5]);
  assert.equal(allWins.total, 3);
  assert.equal(allWins.wins, 3);
  assert.equal(allWins.losses, 0);
  assert.equal(allWins.breakeven, 0);
  assert.equal(allWins.winRate, 100);
  assert.equal(allWins.netR, 1.5);

  const allLosses = summaryOf([-1, -1, 0]);
  assert.equal(allLosses.total, 3);
  assert.equal(allLosses.wins, 0);
  assert.equal(allLosses.losses, 2);
  assert.equal(allLosses.breakeven, 1);
  assert.equal(allLosses.winRate, 0);
  assert.equal(allLosses.netR, -2);

  const allBe = summaryOf([0, 0]);
  assert.equal(allBe.total, 2);
  assert.equal(allBe.wins, 0);
  assert.equal(allBe.losses, 0);
  assert.equal(allBe.breakeven, 2);
  assert.equal(allBe.winRate, 0);
  assert.equal(allBe.netR, 0);
});

test("Resumen de sesión vacío: ceros, Win Rate null y PnL 0", () => {
  const summary = summarizeSessionHistory([]);
  assert.deepEqual(summary, {
    total: 0,
    wins: 0,
    losses: 0,
    breakeven: 0,
    winRate: null,
    netR: 0,
  });
});

test("Resumen de sesión: redondeo de coma flotante, BE por épsilon y resultados inválidos", () => {
  const floating = summaryOf([0.1, 0.2]);
  assert.equal(floating.netR, 0.3, "0.1 + 0.2 se redondea a 0.3");
  assert.equal(floating.winRate, 100);

  const cancel = summaryOf([0.5, -0.5]);
  assert.equal(cancel.netR, 0, "no devuelve -0");
  assert.ok(Object.is(cancel.netR, 0));
  assert.equal(cancel.wins, 1);
  assert.equal(cancel.losses, 1);
  assert.equal(cancel.winRate, 50);

  const tiny = summaryOf([1e-12, -1e-12]);
  assert.equal(tiny.wins, 0);
  assert.equal(tiny.losses, 0);
  assert.equal(tiny.breakeven, 2);
  assert.equal(tiny.netR, 0);

  const invalid = summarizeSessionHistory([
    { system_asset_id: 11, resultado_r: Number.NaN },
    { system_asset_id: 11, resultado_r: "0.5" },
    { system_asset_id: 11, resultado_r: undefined },
  ]);
  assert.equal(invalid.total, 3);
  assert.equal(invalid.wins, 1);
  assert.equal(invalid.losses, 0);
  assert.equal(invalid.breakeven, 2);
  assert.equal(invalid.netR, 0.5);
  assert.ok(Number.isFinite(invalid.winRate));
});

test("Filtro + resumen integrados: el resumen solo cuenta la sesión elegida", () => {
  const trades = [
    trade({ id: "noche-1", system_asset_id: 11, resultado_r: 0.5 }),
    trade({ id: "noche-2", system_asset_id: 11, resultado_r: -1 }),
    trade({ id: "dia-1", system_asset_id: 12, resultado_r: 0.75 }),
    trade({ id: "dia-2", system_asset_id: 12, resultado_r: 0.75 }),
    trade({ id: "dia-3", system_asset_id: 12, resultado_r: 0 }),
    trade({ id: "otro-activo", system_asset_id: 13, resultado_r: -1 }),
  ];

  const nightTrades = filterTradesBySystemAsset(trades, 11);
  const nightSummary = summarizeSessionHistory(nightTrades);
  assert.equal(nightSummary.total, 2);
  assert.equal(nightSummary.wins, 1);
  assert.equal(nightSummary.losses, 1);
  assert.equal(nightSummary.breakeven, 0);
  assert.equal(nightSummary.winRate, 50);
  assert.equal(nightSummary.netR, -0.5);

  const dayTrades = filterTradesBySystemAsset(trades, 12);
  const daySummary = summarizeSessionHistory(dayTrades);
  assert.equal(daySummary.total, 3);
  assert.equal(daySummary.wins, 2);
  assert.equal(daySummary.losses, 0);
  assert.equal(daySummary.breakeven, 1);
  assert.equal(daySummary.winRate, 66.66666666666666);
  assert.equal(daySummary.netR, 1.5);

  const allSummary = summarizeSessionHistory(filterTradesBySystemAsset(trades, null));
  assert.equal(allSummary.total, 6);
  assert.equal(allSummary.wins, 3);
  assert.equal(allSummary.losses, 2);
  assert.equal(allSummary.breakeven, 1);
  assert.equal(allSummary.netR, 0);
});

/* -------------------------------------------------------------------------- */
/*  Opciones del selector «Activo · Sesión»                                    */
/* -------------------------------------------------------------------------- */

test("Selector Activo · Sesión: orden intradía, códigos 01..N y etiquetas claras", () => {
  const configured = [
    {
      id: 105,
      asset: { id: 5, simbolo: "BTCUSD" },
      sesion: "Día (Europa/NY)",
      orden_intradia: 8,
    },
    {
      id: 101,
      asset: { id: 1, simbolo: "XAUUSD" },
      sesion: "Noche (Asia)",
      orden_intradia: 1,
    },
    {
      id: 102,
      asset: { id: 2, simbolo: "BTCUSD" },
      sesion: "Noche (Asia)",
      orden_intradia: 2,
    },
    {
      id: 103,
      asset: { id: 2, simbolo: "BTCUSD" },
      sesion: "Día (Europa/NY)",
      orden_intradia: 2,
    },
    {
      id: 104,
      asset: { id: 4, simbolo: "HK50" },
      sesion: "Única",
      orden_intradia: 5,
    },
  ];
  const originalIds = configured.map((item) => item.id);

  const options = buildHistorySessionOptions(configured);

  assert.deepEqual(
    options.map((option) => option.systemAssetId),
    [101, 103, 102, 104, 105],
    "orden_intradia, luego símbolo, sesión e id",
  );
  assert.deepEqual(
    options.map((option) => option.code),
    ["01", "02", "03", "04", "05"],
  );
  assert.deepEqual(
    options.map((option) => option.label),
    [
      "XAUUSD · Noche (Asia)",
      "BTCUSD · Día (Europa/NY)",
      "BTCUSD · Noche (Asia)",
      "HK50 · Única",
      "BTCUSD · Día (Europa/NY)",
    ],
  );
  assert.deepEqual(
    configured.map((item) => item.id),
    originalIds,
    "no muta la entrada",
  );
  assert.deepEqual(buildHistorySessionOptions([]), []);
});
