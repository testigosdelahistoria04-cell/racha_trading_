import type { Asset } from "../../types/trading";
import {
  addDaysToIsoDate,
  getBogotaDateTime,
  isoWeekdayFromDate,
} from "../tradingAnalytics";

/** Datos fijos de la cuenta demo. No toca ninguna cuenta real del usuario. */
export const DEMO_PORTFOLIO_NAME = "Demo Algorítmica (Prueba)";

export const DEMO_PORTFOLIO_CONFIG = {
  capital_base: 10_000,
  riesgo_por_operacion: 0.01,
  interes_compuesto: true,
  moneda: "USD",
  max_daily_dd_pct: 3,
  max_total_dd_pct: 8,
  tipo_dd_total: "trailing",
} as const;

export const DEMO_BASE_SYMBOLS = ["XAUUSD", "JP225", "HK50", "UK100"] as const;
export const DEMO_BUSINESS_DAYS = 30;
export const DEMO_TRADE_COUNT = 60;

/**
 * 30 días hábiles con dos operaciones cada uno. Los tipos de día dan 43
 * ganadoras y 17 perdedoras (71,67 % de acierto) y dejan una racha de cinco
 * pérdidas consecutivas entre los días 25 y 27 (índices base 0), cerca del
 * final del histórico para que la salud actual también muestre drawdown vivo.
 *
 * WW = dos ganadoras, WL = ganadora y perdedora, LW = perdedora y ganadora,
 * LL = dos perdedoras.
 */
const DEMO_DAY_TYPES = [
  "WW", "WL", "WW", "LW", "WW", "WL", "WW", "WW", "WW", "WW",
  "WW", "WW", "LW", "WL", "WW", "WW", "LW", "WL", "WW", "WL",
  "WW", "LW", "WL", "LW", "WW", "WL", "LL", "LL", "WW", "WL",
] as const;

const DEFAULT_WIN_R = 0.5;
const DEFAULT_LOSS_R = -1;
const DEFAULT_LABEL = "Ejecución limpia";

type DemoOutcomeOverride = {
  resultado_r: number;
  etiqueta_ejecucion: string;
};

/**
 * Desviaciones puntuales sobre el patrón base. Los índices son el número de
 * operación dentro de las 60, en orden cronológico.
 *
 * - Días 1 y 5: +1,05R y −1,05R en el mismo día → día 0R para ejercitar el
 *   análisis «día siguiente» también en el estado afterZero.
 * - Día 3: pérdida con slippage de −1,05R.
 * - Días 12, 16 y 21: objetivo ganado con slippage de +0,42R.
 * - Días 19 y 22: stop con deslizamiento de −1,10R por noticia.
 */
const DEMO_OUTCOME_OVERRIDES: Record<number, DemoOutcomeOverride> = {
  2: { resultado_r: 1.05, etiqueta_ejecucion: "Noticia / Volatilidad" },
  3: { resultado_r: -1.05, etiqueta_ejecucion: "Noticia / Volatilidad" },
  6: { resultado_r: -1.05, etiqueta_ejecucion: "Slippage / Spread" },
  10: { resultado_r: 1.05, etiqueta_ejecucion: "Noticia / Volatilidad" },
  11: { resultado_r: -1.05, etiqueta_ejecucion: "Noticia / Volatilidad" },
  25: { resultado_r: 0.42, etiqueta_ejecucion: "Slippage / Spread" },
  33: { resultado_r: 0.42, etiqueta_ejecucion: "Slippage / Spread" },
  39: { resultado_r: -1.1, etiqueta_ejecucion: "Noticia / Volatilidad" },
  43: { resultado_r: 0.42, etiqueta_ejecucion: "Slippage / Spread" },
  45: { resultado_r: -1.1, etiqueta_ejecucion: "Noticia / Volatilidad" },
};

export type DemoTradeInsert = {
  id: string;
  portfolio_id: string;
  asset_id: number;
  fecha_operativa: string;
  resultado_r: number;
  rr_planificado: number;
  etiqueta_ejecucion: string;
  notas: string;
  created_at: string;
};

/** Devuelve los 4 activos base presentes en el catálogo, ordenados por `orden_intradia`. */
export function resolveDemoBaseAssets(assets: readonly Asset[]): Asset[] {
  const bySymbol = new Map(assets.map((asset) => [asset.simbolo, asset]));

  return DEMO_BASE_SYMBOLS.map((symbol) => bySymbol.get(symbol))
    .filter((asset): asset is Asset => Boolean(asset))
    .sort(
      (a, b) =>
        a.orden_intradia - b.orden_intradia ||
        a.simbolo.localeCompare(b.simbolo) ||
        a.id - b.id,
    );
}

/**
 * Últimos `count` días de lunes a viernes, en orden ascendente, tomando como
 * referencia la fecha calendario de Bogotá. Si hoy es fin de semana, el último
 * día es el viernes anterior.
 */
export function getLastBusinessDates(
  now: Date | string | number = new Date(),
  count = DEMO_BUSINESS_DAYS,
): string[] {
  if (!Number.isFinite(count) || count <= 0) return [];

  const dates: string[] = [];
  let cursor = getBogotaDateTime(now).date;

  while (dates.length < Math.trunc(count)) {
    const weekday = isoWeekdayFromDate(cursor);
    if (weekday >= 1 && weekday <= 5) dates.push(cursor);
    cursor = addDaysToIsoDate(cursor, -1);
  }

  return dates.reverse();
}

function noteFor(label: string, result: number): string {
  if (label === "Slippage / Spread") {
    return result > 0
      ? "Objetivo alcanzado con deslizamiento de entrada/salida; resultado ligeramente inferior al plan."
      : "Deslizamiento de spread en la salida; la pérdida superó levemente el 1R planificado.";
  }

  if (label === "Noticia / Volatilidad") {
    return result > 0
      ? "Movimiento ampliado por publicación macro; cierre discrecional dentro del plan."
      : "Volatilidad de noticia: stop ejecutado con deslizamiento.";
  }

  return result > 0
    ? "Entrada en zona de valor; objetivo de 0,5R alcanzado según el plan."
    : "Stop técnico respetado; el riesgo se mantuvo en 1R.";
}

function createdAtFor(date: string, slot: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 14, 10 + slot * 25, 0)).toISOString();
}

/**
 * Construye las 60 filas que se insertarán en `trades`. Es una función pura
 * (salvo `makeId`, inyectable para pruebas) y no modifica los activos ni el
 * portafolio recibido.
 */
export function buildDemoTrades({
  portfolioId,
  assets,
  now = new Date(),
  makeId = () => crypto.randomUUID(),
}: {
  portfolioId: string;
  assets: readonly Asset[];
  now?: Date | string | number;
  makeId?: () => string;
}): DemoTradeInsert[] {
  const baseAssets = resolveDemoBaseAssets(assets);
  if (baseAssets.length !== DEMO_BASE_SYMBOLS.length) {
    throw new Error(
      `Faltan activos base para la demo: se necesitan ${DEMO_BASE_SYMBOLS.join(", ")}.`,
    );
  }

  const dates = getLastBusinessDates(now, DEMO_BUSINESS_DAYS);
  if (dates.length !== DEMO_BUSINESS_DAYS) {
    throw new Error("No se pudieron construir los 30 días hábiles de la demo.");
  }

  const outcomes: boolean[] = [];
  for (const dayType of DEMO_DAY_TYPES) {
    for (const character of dayType) outcomes.push(character === "W");
  }

  if (outcomes.length !== DEMO_TRADE_COUNT) {
    throw new Error("El patrón de resultados demo debe tener 60 operaciones.");
  }

  return outcomes.map((isWin, index) => {
    const dayIndex = Math.floor(index / 2);
    const slot = index % 2;
    const date = dates[dayIndex];
    // baseAssets está ordenado por orden_intradia: dentro de cada día el slot 0
    // siempre tiene un orden menor que el slot 1 y el motor respeta la secuencia.
    const asset = baseAssets[index % baseAssets.length];
    const override = DEMO_OUTCOME_OVERRIDES[index];
    const resultadoR = override?.resultado_r ?? (isWin ? DEFAULT_WIN_R : DEFAULT_LOSS_R);
    const etiqueta = override?.etiqueta_ejecucion ?? DEFAULT_LABEL;

    return {
      id: makeId(),
      portfolio_id: portfolioId,
      asset_id: asset.id,
      fecha_operativa: date,
      resultado_r: resultadoR,
      rr_planificado: 0.5,
      etiqueta_ejecucion: etiqueta,
      notas: noteFor(etiqueta, resultadoR),
      created_at: createdAtFor(date, slot),
    };
  });
}
