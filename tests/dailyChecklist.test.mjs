import test from "node:test";
import assert from "node:assert/strict";

import {
  DAILY_CHECKLIST_STATUS_LABEL,
  buildDailyChecklistSummary,
  buildSystemDailyProgress,
  classifyDailySession,
  countDailyChecklistFilters,
  filterDailyChecklistTasks,
  formatChecklistR,
  nextPendingTask,
} from "../src/lib/dailyChecklist.ts";

const DATE = "2026-12-28";
const NEXT_DATE = "2026-12-29";

const SYMBOLS = [
  "XAUUSD",
  "JP225",
  "HK50",
  "UK100",
  "US30",
  "NAS100",
  "SPX500",
  "GER40",
  "EURUSD",
  "GBPUSD",
  "USDJPY",
  "AUDUSD",
];

function makeSystem(id, rr, nombre = `Sistema 1:${rr}`) {
  return {
    id,
    nombre,
    rr_objetivo: rr,
    activo: true,
    created_at: "2026-01-01T00:00:00.000Z",
  };
}

function makeSession({
  id,
  systemId = "sys-1",
  assetId = id,
  symbol = "XAUUSD",
  sesion = "Día (Europa/NY)",
  offset = 0,
  order = id,
}) {
  return {
    id,
    system_id: systemId,
    asset_id: assetId,
    sesion,
    desplazamiento_dia: offset,
    orden_intradia: order,
    asset: { id: assetId, simbolo: symbol },
  };
}

/** 12 sesiones por sistema: 01–08 Día (Europa/NY) y 09–12 Noche (Asia). */
function makeTwelveSessions(systemId, idOffset) {
  return Array.from({ length: 12 }, (_, index) => {
    const n = index + 1;
    const asia = n >= 9;
    return makeSession({
      id: idOffset + n,
      systemId,
      assetId: n,
      symbol: SYMBOLS[index],
      sesion: asia ? "Noche (Asia)" : "Día (Europa/NY)",
      offset: asia ? 1 : 0,
      order: n,
    });
  });
}

let tradeSequence = 0;

function makeTrade(configured, overrides = {}) {
  tradeSequence += 1;
  return {
    id: `trade-${tradeSequence}`,
    system_id: configured.system_id,
    asset_id: configured.asset_id,
    system_asset_id: configured.id,
    sesion: configured.sesion,
    fecha_operativa: DATE,
    resultado_r: 0.5,
    es_demo: false,
    created_at: `2026-12-28T12:00:${String(tradeSequence % 60).padStart(2, "0")}.000Z`,
    ...overrides,
  };
}

function progressFor(system, sessions, trades, date = DATE) {
  return buildSystemDailyProgress({ system, systemAssets: sessions, trades, date });
}

/* -------------------------------------------------------------------------- */
/*  Progreso diario por sistema                                                */
/* -------------------------------------------------------------------------- */

test("Progreso diario: ambos sistemas muestran N/M exactos y Completado al llegar a 12/12", () => {
  const systems = [makeSystem("sys-1", 0.5), makeSystem("sys-2", 0.75)];
  const sessions = [
    ...makeTwelveSessions("sys-1", 0),
    ...makeTwelveSessions("sys-2", 100),
  ];

  // Sistema 1:0.50 con 8 de 12 registradas (2 pérdidas, 1 BE y 5 ganadas).
  const firstEightResults = [0.5, -1, 0.5, 0, 0.5, -1, 0.5, 0.5];
  const firstEight = sessions
    .filter((item) => item.system_id === "sys-1")
    .slice(0, 8)
    .map((item, index) => makeTrade(item, { resultado_r: firstEightResults[index] }));
  const trades = [...firstEight];

  let summary = buildDailyChecklistSummary({
    systems,
    systemAssets: sessions,
    trades,
    date: DATE,
  });

  assert.equal(summary.length, 2);
  assert.equal(summary[0].systemId, "sys-1");
  assert.equal(summary[0].total, 12);
  assert.equal(summary[0].completed, 8);
  assert.equal(summary[0].pending, 4);
  assert.equal(summary[0].complete, false);
  assert.equal(
    summary[0].totalR,
    0.5 - 1 + 0.5 + 0 + 0.5 - 1 + 0.5 + 0.5,
    "el R del sistema suma los resultados del día",
  );

  assert.equal(summary[1].systemId, "sys-2");
  assert.equal(summary[1].total, 12);
  assert.equal(summary[1].completed, 0);
  assert.equal(summary[1].pending, 12);
  assert.equal(summary[1].complete, false, "0/12 nunca es Completado");
  assert.equal(summary[1].totalR, 0);

  // Completar las 4 sesiones restantes del primer sistema.
  const remaining = sessions
    .filter((item) => item.system_id === "sys-1")
    .slice(8)
    .map((item) => makeTrade(item, { resultado_r: 0.5 }));
  summary = buildDailyChecklistSummary({
    systems,
    systemAssets: sessions,
    trades: [...trades, ...remaining],
    date: DATE,
  });

  assert.equal(summary[0].completed, 12);
  assert.equal(summary[0].pending, 0);
  assert.equal(summary[0].complete, true, "12/12 marca Completado");
  assert.equal(summary[0].totalR, 2.5);
  assert.ok(summary[0].tasks.every((task) => task.registered));
  assert.equal(summary[1].completed, 0, "el otro sistema conserva su propio progreso");
  assert.equal(summary[1].complete, false);
});

test("Estados del checklist: Ganada, Perdida, BE y Pendiente con su R exacto", () => {
  const system = makeSystem("sys-1", 0.75);
  const sessions = [
    makeSession({ id: 1, symbol: "XAUUSD" }),
    makeSession({ id: 2, symbol: "JP225", assetId: 2 }),
    makeSession({ id: 3, symbol: "HK50", assetId: 3 }),
    makeSession({ id: 4, symbol: "UK100", assetId: 4 }),
  ];
  const trades = [
    makeTrade(sessions[0], { resultado_r: 0.75 }),
    makeTrade(sessions[1], { resultado_r: -1 }),
    makeTrade(sessions[2], { resultado_r: 0 }),
  ];

  const progress = progressFor(system, sessions, trades);

  assert.equal(progress.completed, 3);
  assert.equal(progress.pending, 1);
  assert.equal(progress.complete, false);
  assert.equal(progress.rrObjetivo, 0.75);

  const byId = new Map(progress.tasks.map((task) => [task.systemAssetId, task]));
  assert.equal(byId.get(1).status, "win");
  assert.equal(byId.get(1).totalR, 0.75);
  assert.equal(byId.get(1).registered, true);
  assert.equal(byId.get(2).status, "loss");
  assert.equal(byId.get(2).totalR, -1);
  assert.equal(byId.get(2).registered, true);
  assert.equal(byId.get(3).status, "breakeven");
  assert.equal(byId.get(3).totalR, 0);
  assert.equal(byId.get(3).registered, true);
  assert.equal(byId.get(4).status, "pending");
  assert.equal(byId.get(4).totalR, 0);
  assert.equal(byId.get(4).registered, false);
  assert.equal(byId.get(4).trades.length, 0);

  assert.equal(DAILY_CHECKLIST_STATUS_LABEL.win, "Ganada");
  assert.equal(DAILY_CHECKLIST_STATUS_LABEL.loss, "Perdida");
  assert.equal(DAILY_CHECKLIST_STATUS_LABEL.breakeven, "BE");
  assert.equal(DAILY_CHECKLIST_STATUS_LABEL.pending, "Pendiente");
});

test("El progreso diario ignora demo, otras fechas y operaciones de otro sistema", () => {
  const system = makeSystem("sys-1", 0.5);
  const sessions = [makeSession({ id: 1, symbol: "XAUUSD" })];
  const demo = makeTrade(sessions[0], { es_demo: true, resultado_r: 0.5 });
  const yesterday = makeTrade(sessions[0], {
    fecha_operativa: "2026-12-27",
    resultado_r: 0.5,
  });
  const tomorrow = makeTrade(sessions[0], {
    fecha_operativa: NEXT_DATE,
    resultado_r: 0.5,
  });

  let progress = progressFor(system, sessions, [demo, yesterday, tomorrow]);
  assert.equal(progress.completed, 0);
  assert.equal(progress.tasks[0].status, "pending");

  progress = progressFor(system, sessions, [demo, yesterday, tomorrow], NEXT_DATE);
  assert.equal(progress.completed, 1);
  assert.equal(progress.tasks[0].status, "win");

  // Un trade de otro sistema no completa la sesión de este sistema.
  const otherSystem = makeSystem("sys-2", 1);
  const otherSession = makeSession({ id: 9, systemId: "sys-2", symbol: "XAUUSD" });
  const otherTrade = makeTrade(otherSession, { resultado_r: 1 });
  progress = progressFor(system, sessions, [otherTrade]);
  assert.equal(progress.completed, 0);
});

test("Varias operaciones en la misma sesión y día suman R, pero cuentan una sola sesión", () => {
  const system = makeSystem("sys-1", 0.5);
  const sessions = [
    makeSession({ id: 1, symbol: "XAUUSD", sesion: "Noche (Asia)", offset: 1 }),
    makeSession({ id: 2, symbol: "JP225", assetId: 2 }),
  ];

  // Mismo activo/sesión/día: +0,50R +0,50R → +1,00R; el progreso sigue en 1/2.
  let progress = progressFor(system, sessions, [
    makeTrade(sessions[0], { resultado_r: 0.5 }),
    makeTrade(sessions[0], { resultado_r: 0.5 }),
  ]);
  assert.equal(progress.total, 2);
  assert.equal(progress.completed, 1, "cuenta sesiones distintas, no operaciones");
  assert.equal(progress.tasks[0].trades.length, 2);
  assert.equal(progress.tasks[0].totalR, 1);
  assert.equal(progress.tasks[0].status, "win");

  // +0,50R y −0,50R → 0,00R registrado (BE), no pendiente.
  progress = progressFor(system, sessions, [
    makeTrade(sessions[0], { resultado_r: 0.5 }),
    makeTrade(sessions[0], { resultado_r: -0.5 }),
  ]);
  assert.equal(progress.tasks[0].registered, true);
  assert.equal(progress.tasks[0].totalR, 0);
  assert.equal(progress.tasks[0].status, "breakeven");

  // +0,50R y −1,00R → −0,50R (Perdida).
  progress = progressFor(system, sessions, [
    makeTrade(sessions[0], { resultado_r: 0.5 }),
    makeTrade(sessions[0], { resultado_r: -1 }),
  ]);
  assert.equal(progress.tasks[0].totalR, -0.5);
  assert.equal(progress.tasks[0].status, "loss");

  // El orden de las operaciones de la sesión es cronológico y determinista.
  const later = makeTrade(sessions[0], {
    resultado_r: 0.25,
    created_at: "2026-12-28T15:00:00.000Z",
  });
  const earlier = makeTrade(sessions[0], {
    resultado_r: 0.5,
    created_at: "2026-12-28T10:00:00.000Z",
  });
  progress = progressFor(system, sessions, [later, earlier]);
  assert.deepEqual(
    progress.tasks[0].trades.map((trade) => trade.id),
    [earlier.id, later.id],
  );
});

test("Compatibilidad legada: si falta system_asset_id se usa sistema + activo + sesión", () => {
  const system = makeSystem("sys-1", 0.5);
  const sessions = [
    makeSession({ id: 1, symbol: "XAUUSD", sesion: "Noche (Asia)", offset: 1 }),
    makeSession({ id: 2, symbol: "UK100", assetId: 2, sesion: "Única", offset: 0 }),
  ];
  const legacyMatch = makeTrade(sessions[0], {
    system_asset_id: 0,
    resultado_r: 0.5,
  });
  const legacyWrongSession = makeTrade(sessions[0], {
    system_asset_id: 0,
    sesion: "Día (Europa/NY)",
    resultado_r: 0.5,
  });
  const explicitOtherLink = makeTrade(sessions[1], {
    system_asset_id: 999,
    asset_id: sessions[0].asset_id,
    sesion: sessions[0].sesion,
    resultado_r: 0.5,
  });

  const progress = progressFor(system, sessions, [
    legacyMatch,
    legacyWrongSession,
    explicitOtherLink,
  ]);

  assert.equal(progress.tasks[0].registered, true);
  assert.equal(progress.tasks[0].trades.length, 1);
  assert.equal(progress.tasks[0].trades[0].id, legacyMatch.id);
  assert.equal(progress.tasks[1].registered, false);
});

test("Orden intradía: las tareas se ordenan y numeran 01..N aunque la entrada esté desordenada", () => {
  const system = makeSystem("sys-1", 0.5);
  const orders = [12, 1, 5, 3, 10, 2, 9, 4, 8, 6, 11, 7];
  const sessions = orders.map((order, index) =>
    makeSession({
      id: 200 + index,
      symbol: SYMBOLS[index],
      assetId: index + 1,
      order,
      sesion: order % 2 === 0 ? "Noche (Asia)" : "Día (Europa/NY)",
      offset: order % 2 === 0 ? 1 : 0,
    }),
  );
  const originalIds = sessions.map((item) => item.id);

  const progress = progressFor(system, sessions, []);
  assert.deepEqual(
    progress.tasks.map((task) => task.ordenIntradia),
    [...orders].sort((a, b) => a - b),
  );
  assert.deepEqual(
    progress.tasks.map((task) => task.code),
    ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"],
  );
  assert.deepEqual(
    progress.tasks.map((task) => task.position),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  );
  assert.deepEqual(
    sessions.map((item) => item.id),
    originalIds,
    "no muta el arreglo de entrada",
  );

  // Empate de orden: desempata por símbolo de forma determinista.
  const tied = [
    makeSession({ id: 1, symbol: "UK100", order: 1 }),
    makeSession({ id: 2, symbol: "HK50", assetId: 2, order: 1 }),
    makeSession({ id: 3, symbol: "XAUUSD", assetId: 3, order: 1 }),
  ];
  const tiedProgress = progressFor(system, tied, []);
  assert.deepEqual(
    tiedProgress.tasks.map((task) => task.symbol),
    ["HK50", "UK100", "XAUUSD"],
  );
  assert.deepEqual(
    tiedProgress.tasks.map((task) => task.code),
    ["01", "02", "03"],
  );
});

test("Sistema sin activos: 0/0 no es Completado y no tiene siguiente pendiente", () => {
  const system = makeSystem("sys-1", 0.5);
  const progress = progressFor(system, [], []);

  assert.equal(progress.total, 0);
  assert.equal(progress.completed, 0);
  assert.equal(progress.pending, 0);
  assert.equal(progress.complete, false);
  assert.equal(progress.totalR, 0);
  assert.deepEqual(progress.tasks, []);
  assert.equal(nextPendingTask(progress.tasks), null);
});

/* -------------------------------------------------------------------------- */
/*  Siguiente pendiente y auto-avance                                          */
/* -------------------------------------------------------------------------- */

test("Siguiente pendiente: primero, después de la sesión actual y circular 01 → 12", () => {
  const system = makeSystem("sys-1", 0.5);
  const sessions = Array.from({ length: 5 }, (_, index) =>
    makeSession({
      id: index + 1,
      assetId: index + 1,
      symbol: SYMBOLS[index],
      order: index + 1,
    }),
  );
  const trades = [
    makeTrade(sessions[1], { resultado_r: 0.5 }),
    makeTrade(sessions[3], { resultado_r: -1 }),
  ];
  const tasks = progressFor(system, sessions, trades).tasks;
  const idAt = (position) => tasks[position - 1].systemAssetId;

  assert.equal(nextPendingTask(tasks)?.position, 1, "sin referencia: el primero pendiente");
  assert.equal(
    nextPendingTask(tasks, idAt(1))?.position,
    3,
    "desde 01 salta la 02 registrada y llega a 03",
  );
  assert.equal(nextPendingTask(tasks, idAt(2))?.position, 3);
  assert.equal(nextPendingTask(tasks, idAt(3))?.position, 5);
  assert.equal(
    nextPendingTask(tasks, idAt(4))?.position,
    5,
    "desde 04 (registrada) sigue la 05",
  );
  assert.equal(
    nextPendingTask(tasks, idAt(5))?.position,
    1,
    "al final de la jornada da la vuelta al inicio",
  );
  assert.equal(
    nextPendingTask(tasks, 9999)?.position,
    1,
    "una referencia desconocida empieza por el primer pendiente",
  );

  // Si se registran las tres restantes, ya no hay siguiente pendiente.
  const allDone = [
    ...trades,
    makeTrade(sessions[0], { resultado_r: 0.5 }),
    makeTrade(sessions[2], { resultado_r: 0 }),
    makeTrade(sessions[4], { resultado_r: 0.5 }),
  ];
  const completed = progressFor(system, sessions, allDone);
  assert.equal(completed.complete, true);
  assert.equal(nextPendingTask(completed.tasks), null);
  assert.equal(nextPendingTask(completed.tasks, idAt(5)), null);
});

test("Auto-avance con elegibilidad: solo considera tarjetas visibles y hace wrap", () => {
  const system = makeSystem("sys-1", 0.5);
  const sessions = [
    makeSession({ id: 1, symbol: "XAUUSD", order: 1 }),
    makeSession({
      id: 2,
      symbol: "JP225",
      assetId: 2,
      order: 2,
      sesion: "Noche (Asia)",
      offset: 1,
    }),
    makeSession({ id: 3, symbol: "HK50", assetId: 3, order: 3 }),
    makeSession({
      id: 4,
      symbol: "UK100",
      assetId: 4,
      order: 4,
      sesion: "Noche (Asia)",
      offset: 1,
    }),
  ];
  const tasks = progressFor(system, sessions, []).tasks;
  const onlyAsia = (task) => task.sessionBucket === "asia";

  assert.equal(nextPendingTask(tasks, null, onlyAsia)?.position, 2);
  assert.equal(nextPendingTask(tasks, tasks[1].systemAssetId, onlyAsia)?.position, 4);
  assert.equal(
    nextPendingTask(tasks, tasks[3].systemAssetId, onlyAsia)?.position,
    2,
    "con el filtro Asia, después de la última Asia vuelve a la primera Asia pendiente",
  );
  assert.equal(
    nextPendingTask(tasks, null, () => false),
    null,
    "si el filtro no deja ninguna tarjeta elegible no hay destino",
  );

  // Con la 02 registrada, el siguiente Asia pendiente pasa a ser la 04.
  const withTrade = progressFor(system, sessions, [makeTrade(sessions[1])]).tasks;
  assert.equal(nextPendingTask(withTrade, withTrade[0].systemAssetId, onlyAsia)?.position, 4);
  assert.equal(
    nextPendingTask(withTrade, withTrade[3].systemAssetId, onlyAsia)?.position,
    4,
    "la única Asia pendiente es la 04",
  );
});

/* -------------------------------------------------------------------------- */
/*  Clasificación de sesiones, filtros y búsqueda                              */
/* -------------------------------------------------------------------------- */

test("Clasificación de sesión: etiqueta primero y desplazamiento como respaldo", () => {
  const cases = [
    ["Noche (Asia)", 1, "asia"],
    ["Noche", 1, "asia"],
    ["Sesión Asia", 0, "asia"],
    ["Tokyo", 0, "asia"],
    ["Noche (Asia)", 0, "asia"],
    ["Día (Europa/NY)", 0, "day"],
    ["Día (Europa/NY)", 1, "day"],
    ["Día", 0, "day"],
    ["Dia", 1, "day"],
    ["Nueva York", 0, "day"],
    ["NY", 0, "day"],
    ["Europa", 0, "day"],
    ["Londres", 0, "day"],
    ["Única", 1, "asia"],
    ["Única", 0, "day"],
    ["Apertura", 0, "day"],
    ["Apertura", 1, "asia"],
    ["Personalizada", 0, "day"],
    [null, 1, "asia"],
  ];

  for (const [sesion, offset, expected] of cases) {
    assert.equal(
      classifyDailySession(sesion, offset),
      expected,
      `${String(sesion)} con desplazamiento ${offset}`,
    );
  }
});

test("Filtros rápidos y búsqueda: Todos, Solo pendientes, Sesión Asia y Sesión Día/NY", () => {
  const system = makeSystem("sys-1", 0.5);
  const sessions = [
    makeSession({ id: 1, symbol: "XAUUSD", assetId: 1, order: 1 }),
    makeSession({ id: 2, symbol: "JP225", assetId: 2, order: 2 }),
    makeSession({ id: 3, symbol: "HK50", assetId: 3, order: 3 }),
    makeSession({
      id: 4,
      symbol: "UK100",
      assetId: 4,
      order: 4,
      sesion: "Noche (Asia)",
      offset: 1,
    }),
    makeSession({
      id: 5,
      symbol: "EURUSD",
      assetId: 5,
      order: 5,
      sesion: "Noche (Asia)",
      offset: 1,
    }),
    makeSession({
      id: 6,
      symbol: "US30",
      assetId: 6,
      order: 6,
      sesion: "Noche (Asia)",
      offset: 1,
    }),
  ];
  const trades = [
    makeTrade(sessions[0], { resultado_r: 0.5 }),
    makeTrade(sessions[2], { resultado_r: -1 }),
    makeTrade(sessions[4], { resultado_r: 0.5 }),
  ];
  const tasks = progressFor(system, sessions, trades).tasks;
  const positions = (list) => list.map((task) => task.position);

  assert.deepEqual(countDailyChecklistFilters(tasks), {
    all: 6,
    pending: 3,
    asia: 3,
    day: 3,
  });

  assert.deepEqual(positions(filterDailyChecklistTasks(tasks, { filter: "all" })), [
    1, 2, 3, 4, 5, 6,
  ]);
  assert.deepEqual(positions(filterDailyChecklistTasks(tasks, { filter: "pending" })), [
    2, 4, 6,
  ]);
  assert.deepEqual(positions(filterDailyChecklistTasks(tasks, { filter: "asia" })), [
    4, 5, 6,
  ]);
  assert.deepEqual(positions(filterDailyChecklistTasks(tasks, { filter: "day" })), [
    1, 2, 3,
  ]);

  // Búsqueda por símbolo, por sesión (sin distinguir mayúsculas ni acentos) y por código.
  assert.deepEqual(positions(filterDailyChecklistTasks(tasks, { query: "xau" })), [1]);
  assert.deepEqual(positions(filterDailyChecklistTasks(tasks, { query: "ASIA" })), [4, 5, 6]);
  assert.deepEqual(positions(filterDailyChecklistTasks(tasks, { query: "dia" })), [1, 2, 3]);
  assert.deepEqual(positions(filterDailyChecklistTasks(tasks, { query: "Día" })), [1, 2, 3]);
  assert.deepEqual(positions(filterDailyChecklistTasks(tasks, { query: "05" })), [5]);
  assert.deepEqual(positions(filterDailyChecklistTasks(tasks, { query: "eurusd" })), [5]);
  assert.deepEqual(positions(filterDailyChecklistTasks(tasks, { query: "" })), [
    1, 2, 3, 4, 5, 6,
  ]);

  // Varios términos: todos deben aparecer (símbolo + sesión).
  assert.deepEqual(positions(filterDailyChecklistTasks(tasks, { query: "jp día" })), [2]);
  assert.deepEqual(positions(filterDailyChecklistTasks(tasks, { query: "uk asia" })), [4]);

  // Filtro + búsqueda combinados.
  assert.deepEqual(
    positions(filterDailyChecklistTasks(tasks, { filter: "asia", query: "eur" })),
    [5],
  );
  assert.deepEqual(
    positions(filterDailyChecklistTasks(tasks, { filter: "pending", query: "asia" })),
    [4, 6],
  );
  assert.deepEqual(
    positions(filterDailyChecklistTasks(tasks, { filter: "day", query: "asia" })),
    [],
  );
  assert.equal(tasks.length, 6, "filtrar no muta el arreglo original");
});

/* -------------------------------------------------------------------------- */
/*  Formato compacto de R                                                      */
/* -------------------------------------------------------------------------- */

test("Formato compacto en R: +0,50R, −1,00R y 0,00R", () => {
  assert.equal(formatChecklistR(0.5), "+0,50R");
  assert.equal(formatChecklistR(0.75), "+0,75R");
  assert.equal(formatChecklistR(-1), "−1,00R");
  assert.equal(formatChecklistR(0), "0,00R");
  assert.equal(formatChecklistR(-0), "0,00R");
  assert.equal(formatChecklistR(1.234), "+1,23R");
  assert.equal(formatChecklistR(-0.001), "0,00R");
  assert.equal(formatChecklistR(Number.NaN), "0,00R");
});
