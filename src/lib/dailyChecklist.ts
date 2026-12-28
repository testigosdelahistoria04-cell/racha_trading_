import {
  DEFAULT_SESSION_LABEL,
  type System,
  type SystemAsset,
  type Trade,
} from "../types/trading";
import { formatNumber } from "./format";
import { normalizeSessionLabel } from "./portfolio/session";

/**
 * Asistente Visual de Cierre Diario de la Bitácora.
 *
 * Todo es lógica pura y determinista: no toca Supabase ni el DOM. El checklist
 * de un día se arma con las sesiones configuradas de un sistema (en orden
 * intradía) y las operaciones reales (`es_demo = false`) cuya
 * `fecha_operativa` coincide exactamente con la fecha seleccionada.
 *
 * Reglas:
 *   · Una sesión configurada queda «registrada» si ese día tiene al menos una
 *     operación real. El progreso cuenta sesiones distintas, no operaciones:
 *     N/M nunca supera M aunque haya varios registros en la misma sesión.
 *   · Si una sesión tiene varias operaciones el mismo día, su R total es la
 *     suma (el estado se decide por el signo de esa suma).
 *   · El progreso de un sistema sin sesiones configuradas es 0/0 y nunca se
 *     marca «Completado».
 *   · La identidad de la operación es `system_asset_id`; solo si falta o es 0
 *     se conserva el respaldo legado `(system_id, asset_id, sesión)`.
 */

export const DAILY_CHECKLIST_R_EPSILON = 1e-9;

export type DailyChecklistStatus = "pending" | "win" | "loss" | "breakeven";

export type DailySessionBucket = "asia" | "day";

export type DailyChecklistFilter = "all" | "pending" | "asia" | "day";

export const DAILY_CHECKLIST_STATUS_LABEL: Record<DailyChecklistStatus, string> = {
  pending: "Pendiente",
  win: "Ganada",
  loss: "Perdida",
  breakeven: "BE",
};

/** Campos mínimos de una operación que necesita el checklist diario. */
export type DailyChecklistTradeLike = Pick<
  Trade,
  | "id"
  | "system_id"
  | "asset_id"
  | "system_asset_id"
  | "sesion"
  | "fecha_operativa"
  | "resultado_r"
  | "es_demo"
  | "created_at"
>;

export type DailyChecklistTask<
  T extends DailyChecklistTradeLike = DailyChecklistTradeLike,
> = {
  systemAssetId: number;
  systemId: string;
  assetId: number;
  symbol: string;
  sesion: string;
  desplazamientoDia: number;
  ordenIntradia: number;
  /** Posición visible en el checklist (1 = «01»), ya ordenada por orden intradía. */
  position: number;
  /** Código visible de dos dígitos: «01» … «12». */
  code: string;
  rrObjetivo: number;
  sessionBucket: DailySessionBucket;
  /** Operaciones reales de esa sesión en la fecha seleccionada, en orden cronológico. */
  trades: T[];
  registered: boolean;
  status: DailyChecklistStatus;
  /** Suma de R de las operaciones de esa sesión en la fecha seleccionada. */
  totalR: number;
};

export type DailySystemProgress<
  T extends DailyChecklistTradeLike = DailyChecklistTradeLike,
> = {
  systemId: string;
  systemName: string;
  rrObjetivo: number;
  /** Sesiones configuradas en el sistema (M). */
  total: number;
  /** Sesiones distintas con al menos un registro real ese día (N). */
  completed: number;
  pending: number;
  /** Solo es true cuando hay sesiones configuradas y todas están registradas. */
  complete: boolean;
  /** Suma de R de todas las sesiones del sistema ese día. */
  totalR: number;
  tasks: DailyChecklistTask<T>[];
};

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function roundR(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function padPosition(position: number): string {
  return String(position).padStart(2, "0");
}

function normalizeForMatch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Clasifica una sesión en los bloques rápidos del checklist.
 *
 * La etiqueta manda: «Noche (Asia)», «Noche», «Asia», «Tokio»… son Asia;
 * «Día (Europa/NY)», «Día», «NY», «Europa», «Londres»… son Día/NY. Si la
 * etiqueta no dice nada («Única», «Apertura» o una personalizada), se usa el
 * desplazamiento de jornada: +1d = Asia, 0d = Día/NY. Así toda sesión cae en
 * uno de los dos bloques y todos + Asia + Día/NY = total.
 */
export function classifyDailySession(
  sesion: string | null | undefined,
  desplazamientoDia: number | null | undefined,
): DailySessionBucket {
  const clean = normalizeForMatch(normalizeSessionLabel(sesion));
  if (/\b(asia|noche|night|tokio|tokyo|sydney)\b/.test(clean)) return "asia";
  if (/\b(dia|day|ny|europa|europe|londres|london|york)\b/.test(clean)) return "day";
  return Number(desplazamientoDia) === 1 ? "asia" : "day";
}

/** Orden intradía canónico de las sesiones configuradas de un sistema. */
function sortConfiguredSessions(configured: readonly SystemAsset[]): SystemAsset[] {
  return [...configured].sort(
    (a, b) =>
      Number(a.orden_intradia) - Number(b.orden_intradia) ||
      compareText(a.asset.simbolo, b.asset.simbolo) ||
      compareText(normalizeSessionLabel(a.sesion), normalizeSessionLabel(b.sesion)) ||
      Number(a.id) - Number(b.id),
  );
}

function tradeMatchesConfigured(
  trade: DailyChecklistTradeLike,
  configured: SystemAsset,
): boolean {
  const tradeLink = Number(trade.system_asset_id);
  if (Number.isFinite(tradeLink) && tradeLink > 0) {
    return tradeLink === Number(configured.id);
  }
  return (
    trade.system_id === configured.system_id &&
    Number(trade.asset_id) === Number(configured.asset_id) &&
    normalizeSessionLabel(trade.sesion) === normalizeSessionLabel(configured.sesion)
  );
}

function compareTradesChronologically(
  a: DailyChecklistTradeLike,
  b: DailyChecklistTradeLike,
): number {
  return (
    compareText(String(a.created_at ?? ""), String(b.created_at ?? "")) ||
    compareText(String(a.id ?? ""), String(b.id ?? ""))
  );
}

/**
 * Progreso diario de un sistema: una tarea por sesión configurada, ordenada
 * por `orden_intradia`, con su estado y el siguiente pendiente disponible.
 */
export function buildSystemDailyProgress<
  T extends DailyChecklistTradeLike,
>({
  system,
  systemAssets,
  trades,
  date,
}: {
  system: Pick<System, "id" | "nombre" | "rr_objetivo">;
  systemAssets: readonly SystemAsset[];
  trades: readonly T[];
  date: string;
}): DailySystemProgress<T> {
  const configured = sortConfiguredSessions(
    systemAssets.filter((item) => item.system_id === system.id),
  );
  const dayTrades = trades.filter(
    (trade) => !trade.es_demo && String(trade.fecha_operativa ?? "") === date,
  );
  const rrObjetivo = Number.isFinite(Number(system.rr_objetivo))
    ? Number(system.rr_objetivo)
    : 0;

  const tasks: DailyChecklistTask<T>[] = configured.map((item, index) => {
    const matched = dayTrades
      .filter((trade) => tradeMatchesConfigured(trade, item))
      .sort(compareTradesChronologically);
    const sum = matched.reduce((total, trade) => {
      const result = Number(trade.resultado_r);
      return total + (Number.isFinite(result) ? result : 0);
    }, 0);
    const totalR = roundR(sum);
    const registered = matched.length > 0;
    const status: DailyChecklistStatus = !registered
      ? "pending"
      : totalR > DAILY_CHECKLIST_R_EPSILON
        ? "win"
        : totalR < -DAILY_CHECKLIST_R_EPSILON
          ? "loss"
          : "breakeven";

    return {
      systemAssetId: Number(item.id),
      systemId: item.system_id,
      assetId: Number(item.asset_id),
      symbol: item.asset.simbolo,
      sesion: normalizeSessionLabel(item.sesion) || DEFAULT_SESSION_LABEL,
      desplazamientoDia: Number(item.desplazamiento_dia) === 1 ? 1 : 0,
      ordenIntradia: Number.isFinite(Number(item.orden_intradia))
        ? Number(item.orden_intradia)
        : 0,
      position: index + 1,
      code: padPosition(index + 1),
      rrObjetivo,
      sessionBucket: classifyDailySession(item.sesion, item.desplazamiento_dia),
      trades: matched,
      registered,
      status,
      totalR,
    };
  });

  const total = tasks.length;
  const completed = tasks.filter((task) => task.registered).length;
  const totalR = roundR(tasks.reduce((sum, task) => sum + task.totalR, 0));

  return {
    systemId: system.id,
    systemName: system.nombre,
    rrObjetivo,
    total,
    completed,
    pending: total - completed,
    complete: total > 0 && completed === total,
    totalR,
    tasks,
  };
}

/** Progreso diario de todos los sistemas recibidos, en el mismo orden. */
export function buildDailyChecklistSummary<T extends DailyChecklistTradeLike>({
  systems,
  systemAssets,
  trades,
  date,
}: {
  systems: readonly Pick<System, "id" | "nombre" | "rr_objetivo">[];
  systemAssets: readonly SystemAsset[];
  trades: readonly T[];
  date: string;
}): DailySystemProgress<T>[] {
  return systems.map((system) =>
    buildSystemDailyProgress({ system, systemAssets, trades, date }),
  );
}

/**
 * Siguiente sesión pendiente en el orden intradía del checklist.
 *
 * - Sin `afterSystemAssetId` devuelve el primer pendiente (el de menor posición).
 * - Con `afterSystemAssetId` empieza a buscar justo después de esa sesión y,
 *   si no encuentra nada, da la vuelta al inicio (auto-avance circular 01 → 12).
 * - `isEligible` permite limitar el destino a las tarjetas visibles según el
 *   filtro/búsqueda actuales; si no hay ninguna elegible devuelve null.
 */
export function nextPendingTask<T extends DailyChecklistTradeLike>(
  tasks: readonly DailyChecklistTask<T>[],
  afterSystemAssetId: number | null = null,
  isEligible: (task: DailyChecklistTask<T>) => boolean = () => true,
): DailyChecklistTask<T> | null {
  const count = tasks.length;
  if (count === 0) return null;

  let start = 0;
  if (afterSystemAssetId !== null && afterSystemAssetId !== undefined) {
    const currentIndex = tasks.findIndex(
      (task) => task.systemAssetId === afterSystemAssetId,
    );
    if (currentIndex >= 0) start = currentIndex + 1;
  }

  for (let offset = 0; offset < count; offset += 1) {
    const task = tasks[(start + offset) % count];
    if (!task.registered && isEligible(task)) return task;
  }
  return null;
}

/** Cuenta rápida de cada filtro (independiente del texto de búsqueda). */
export function countDailyChecklistFilters<
  T extends DailyChecklistTradeLike,
>(tasks: readonly DailyChecklistTask<T>[]): Record<DailyChecklistFilter, number> {
  const counts: Record<DailyChecklistFilter, number> = {
    all: tasks.length,
    pending: 0,
    asia: 0,
    day: 0,
  };
  for (const task of tasks) {
    if (!task.registered) counts.pending += 1;
    if (task.sessionBucket === "asia") counts.asia += 1;
    else counts.day += 1;
  }
  return counts;
}

/**
 * Filtra las tarjetas del checklist por bloque rápido y búsqueda de texto.
 * La búsqueda ignora mayúsculas y acentos, y acepta varios términos separados
 * por espacios (todos deben aparecer): «xau asia», «día», «05»…
 */
export function filterDailyChecklistTasks<T extends DailyChecklistTradeLike>(
  tasks: readonly DailyChecklistTask<T>[],
  options: { query?: string | null; filter?: DailyChecklistFilter | null } = {},
): DailyChecklistTask<T>[] {
  const filter = options.filter ?? "all";
  const query = normalizeForMatch(String(options.query ?? ""));
  const tokens = query ? query.split(/\s+/).filter(Boolean) : [];

  return tasks.filter((task) => {
    if (filter === "pending" && task.registered) return false;
    if (filter === "asia" && task.sessionBucket !== "asia") return false;
    if (filter === "day" && task.sessionBucket !== "day") return false;
    if (tokens.length === 0) return true;
    const haystack = normalizeForMatch(
      `${task.code} ${task.position} ${task.symbol} ${task.sesion}`,
    );
    return tokens.every((token) => haystack.includes(token));
  });
}

/**
 * Resultado compacto en R para chips y tarjetas: «+0,50R», «−1,00R», «0,00R».
 * Usa coma decimal (es-CO) y el signo menos tipográfico de la app.
 */
export function formatChecklistR(value: number, decimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  const threshold = 0.5 * 10 ** -decimals;
  if (Math.abs(safe) < threshold) return `${formatNumber(0, decimals)}R`;
  return `${safe > 0 ? "+" : "−"}${formatNumber(Math.abs(safe), decimals)}R`;
}
