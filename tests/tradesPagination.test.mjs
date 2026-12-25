import test from "node:test";
import assert from "node:assert/strict";

import { SUPABASE_PAGE_SIZE } from "../src/lib/supabase/pagination.ts";
import { TRADE_COLUMNS, fetchAllTrades } from "../src/lib/supabase/trades.ts";

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 2,500+ filas sintéticas con empates a propósito en fecha y created_at. */
function buildTrades(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    fecha_operativa: `2024-${String(((i * 13) % 12) + 1).padStart(2, "0")}-${String(
      ((i * 7) % 28) + 1,
    ).padStart(2, "0")}`,
    created_at: `2024-06-01T00:00:0${i % 3}Z`,
    resultado_r: (i % 7) - 3,
  }));
}

function sortExpected(trades) {
  return [...trades].sort(
    (a, b) =>
      compareStrings(a.fecha_operativa, b.fecha_operativa) ||
      compareStrings(a.created_at, b.created_at) ||
      compareStrings(a.id, b.id),
  );
}

/**
 * Simula lo importante de PostgREST/Supabase: cada consulta solo devuelve como
 * máximo `maxRows` filas (1,000 por defecto) aunque se pida un rango mayor, y
 * cada builder de consulta es de un solo uso (como el cliente real).
 */
function createFakeSupabase(
  rows,
  { maxRows = 1000, failAtFrom = null, rangeErrorAtEnd = false } = {},
) {
  const observed = {
    tables: [],
    selects: [],
    ordersByQuery: [],
    ranges: [],
    buildersCreated: 0,
  };

  function from(table) {
    observed.tables.push(table);
    observed.buildersCreated += 1;

    let used = false;
    const orders = [];

    const builder = {
      select(columns) {
        observed.selects.push(columns);
        return builder;
      },
      order(column, options = {}) {
        orders.push([column, options]);
        return builder;
      },
      range(from, to) {
        assert.equal(used, false, "cada página debe construirse con una consulta nueva");
        used = true;
        observed.ordersByQuery.push([...orders]);
        if (failAtFrom !== null && from === failAtFrom) {
          return Promise.resolve({
            data: null,
            error: { code: "PGRST000", message: "fallo simulado" },
          });
        }
        const sorted = [...rows].sort((a, b) => {
          for (const [column, options] of orders) {
            const cmp = compareStrings(String(a[column] ?? ""), String(b[column] ?? ""));
            if (cmp !== 0) return options.ascending === false ? -cmp : cmp;
          }
          return 0;
        });
        if (rangeErrorAtEnd && from >= sorted.length) {
          observed.ranges.push({ from, to, returned: 0 });
          return Promise.resolve({
            data: null,
            error: {
              code: "PGRST103",
              message: "Requested range not satisfiable",
            },
          });
        }
        const cappedEnd = Math.min(to + 1, from + maxRows);
        const page = sorted.slice(from, Math.max(from, cappedEnd));
        observed.ranges.push({ from, to, returned: page.length });
        return Promise.resolve({ data: page, error: null });
      },
    };
    return builder;
  }

  return { client: { from }, observed };
}

test("Paginación de trades: trae 2,500 operaciones en lotes de 1,000 con orden determinista", async () => {
  const allTrades = buildTrades(2500);
  const { client, observed } = createFakeSupabase(allTrades);

  const result = await fetchAllTrades(client);

  assert.equal(result.error, null);
  assert.equal(result.data?.length, 2500);
  assert.equal(SUPABASE_PAGE_SIZE, 1000);
  assert.equal(observed.tables.length, 4);
  assert.ok(observed.tables.every((table) => table === "trades"));
  assert.ok(observed.selects.every((columns) => columns === TRADE_COLUMNS));

  // Orden total: fecha, created_at y, como desempate único, id.
  const expectedOrders = [
    ["fecha_operativa", { ascending: true }],
    ["created_at", { ascending: true }],
    ["id", { ascending: true }],
  ];

  // Tres páginas con datos (1,000 + 1,000 + 500) y una vacía que confirma el final.
  assert.deepEqual(observed.ranges, [
    { from: 0, to: 999, returned: 1000 },
    { from: 1000, to: 1999, returned: 1000 },
    { from: 2000, to: 2999, returned: 500 },
    { from: 2500, to: 3499, returned: 0 },
  ]);
  assert.equal(observed.buildersCreated, observed.ranges.length);
  // Cada una de las cuatro consultas pagina con el mismo orden determinista.
  assert.equal(observed.ordersByQuery.length, observed.ranges.length);
  for (const orders of observed.ordersByQuery) {
    assert.deepEqual(orders, expectedOrders);
  }

  const expected = sortExpected(allTrades);
  const ids = result.data.map((trade) => trade.id);
  assert.deepEqual(ids, expected.map((trade) => trade.id));
  assert.equal(new Set(ids).size, 2500);
  assert.equal(ids[0], expected[0].id);
  assert.equal(ids.at(-1), expected.at(-1).id);

  // Los datos tienen empates en fecha y created_at: sin el id final el orden
  // entre páginas sería ambiguo y podría saltarse o repetir filas.
  const key = (trade) => `${trade.fecha_operativa}|${trade.created_at}`;
  assert.ok(new Set(allTrades.map(key)).size < allTrades.length);
});

test("Paginación de trades: un total exacto de 2,000 no duplica ni salta filas", async () => {
  const allTrades = buildTrades(2000);
  const { client, observed } = createFakeSupabase(allTrades);

  const result = await fetchAllTrades(client);

  assert.equal(result.error, null);
  assert.equal(result.data?.length, 2000);
  assert.equal(new Set(result.data.map((trade) => trade.id)).size, 2000);
  assert.deepEqual(
    result.data.map((trade) => trade.id),
    sortExpected(allTrades).map((trade) => trade.id),
  );
  assert.deepEqual(observed.ranges, [
    { from: 0, to: 999, returned: 1000 },
    { from: 1000, to: 1999, returned: 1000 },
    { from: 2000, to: 2999, returned: 0 },
  ]);
});

test("Paginación de trades: se adapta a un máximo del servidor menor a 1,000 sin perder filas", async () => {
  const allTrades = buildTrades(1250);
  const { client, observed } = createFakeSupabase(allTrades, { maxRows: 500 });

  const result = await fetchAllTrades(client);

  assert.equal(result.error, null);
  assert.equal(result.data?.length, 1250);
  assert.equal(new Set(result.data.map((trade) => trade.id)).size, 1250);
  assert.deepEqual(
    result.data.map((trade) => trade.id),
    sortExpected(allTrades).map((trade) => trade.id),
  );
  assert.deepEqual(
    observed.ranges.map((range) => range.returned),
    [500, 500, 250, 0],
  );
});

test("Paginación de trades: trata PGRST103 (rango más allá del total) como fin de datos", async () => {
  const allTrades = buildTrades(2500);
  const { client, observed } = createFakeSupabase(allTrades, { rangeErrorAtEnd: true });

  const result = await fetchAllTrades(client);

  assert.equal(result.error, null);
  assert.equal(result.data?.length, 2500);
  assert.equal(new Set(result.data.map((trade) => trade.id)).size, 2500);
  assert.equal(observed.ranges.at(-1).from, 2500);
});

test("Paginación de trades: un error en una página posterior no devuelve datos parciales", async () => {
  const { client, observed } = createFakeSupabase(buildTrades(2500), { failAtFrom: 1000 });

  const result = await fetchAllTrades(client);

  assert.deepEqual(result, {
    data: null,
    error: { code: "PGRST000", message: "fallo simulado" },
  });
  assert.equal(observed.ranges.length, 1);
});
