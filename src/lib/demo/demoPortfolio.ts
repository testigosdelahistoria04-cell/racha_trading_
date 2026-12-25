import {
  DEFAULT_SESSION_LABEL,
  type Portfolio,
  type System,
  type SystemAsset,
} from "../../types/trading";
import {
  addDaysToIsoDate,
  getBogotaDateTime,
  isoWeekdayFromDate,
} from "../tradingAnalytics";

/** Datos fijos de la cuenta demo. No toca ninguna operación real del usuario. */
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
export const DEMO_SYSTEM_TARGETS = [0.5, 0.75] as const;
export const DEMO_BUSINESS_DAYS = 30;
export const DEMO_TRADE_COUNT_PER_SYSTEM = 60;
export const DEMO_TRADE_COUNT = DEMO_TRADE_COUNT_PER_SYSTEM * DEMO_SYSTEM_TARGETS.length;

/**
 * Una cuenta es demo si lleva la bandera `es_demo` o si conserva el nombre
 * histórico. El nombre cubre cuentas demo creadas antes de que existiera la
 * bandera (sus operaciones ya se marcan con `trades.es_demo`).
 */
export function isDemoPortfolio(
  portfolio: Pick<Portfolio, "es_demo" | "nombre">,
): boolean {
  return Boolean(portfolio.es_demo) || portfolio.nombre === DEMO_PORTFOLIO_NAME;
}

/**
 * 30 días hábiles con dos operaciones cada uno por sistema. El patrón produce
 * 43 ganadoras y 17 perdedoras por sistema (71,67 % de acierto) y deja una
 * racha de cinco pérdidas consecutivas cerca del final del histórico.
 *
 * WW = dos ganadoras, WL = ganadora y perdedora, LW = perdedora y ganadora,
 * LL = dos perdedoras.
 */
const DEMO_DAY_TYPES = [
  "WW", "WL", "WW", "LW", "WW", "WL", "WW", "WW", "WW", "WW",
  "WW", "WW", "LW", "WL", "WW", "WW", "LW", "WL", "WW", "WL",
  "WW", "LW", "WL", "LW", "WW", "WL", "LL", "LL", "WW", "WL",
] as const;

const DEFAULT_LOSS_R = -1;
const DEFAULT_LABEL = "Ejecución limpia";

type DemoOutcomeOverride = {
  etiqueta_ejecucion: string;
};

/**
 * Desviaciones puntuales sobre el patrón base (índice dentro de las 60
 * operaciones de cada sistema). Las ganadoras usan el R:R del sistema y las
 * perdedoras mantienen el riesgo base de −1R.
 */
const DEMO_OUTCOME_OVERRIDES: Record<number, DemoOutcomeOverride> = {
  2: { etiqueta_ejecucion: "Noticia / Volatilidad" },
  3: { etiqueta_ejecucion: "Noticia / Volatilidad" },
  6: { etiqueta_ejecucion: "Slippage / Spread" },
  10: { etiqueta_ejecucion: "Noticia / Volatilidad" },
  11: { etiqueta_ejecucion: "Noticia / Volatilidad" },
  25: { etiqueta_ejecucion: "Slippage / Spread" },
  33: { etiqueta_ejecucion: "Slippage / Spread" },
  39: { etiqueta_ejecucion: "Noticia / Volatilidad" },
  43: { etiqueta_ejecucion: "Slippage / Spread" },
  45: { etiqueta_ejecucion: "Noticia / Volatilidad" },
};

export type DemoSystemAsset = {
  /** Vínculo estable con la configuración de sesión de la Bitácora. */
  system_asset_id: number;
  asset_id: number;
  simbolo: string;
  sesion: string;
  desplazamiento_dia: number;
  orden_intradia: number;
};

export type DemoSystemSource = {
  id: string;
  nombre: string;
  rr_objetivo: number;
  activo?: boolean;
  assets: readonly DemoSystemAsset[];
};

export type DemoTradeInsert = {
  id: string;
  system_id: string;
  asset_id: number;
  system_asset_id: number;
  fecha_operativa: string;
  resultado_r: number;
  rr_planificado: number;
  etiqueta_ejecucion: string;
  notas: string;
  es_demo: true;
  created_at: string;
};

/**
 * Resuelve los dos sistemas base activos (1:0.5 y 1:0.75) con sus activos
 * base configurados. Los sistemas nuevos del usuario nunca alimentan la demo.
 */
export function resolveDemoSystems(
  systems: readonly System[],
  systemAssets: readonly SystemAsset[],
): DemoSystemSource[] {
  const baseSymbols = new Set<string>(DEMO_BASE_SYMBOLS);
  const result: DemoSystemSource[] = [];

  for (const target of DEMO_SYSTEM_TARGETS) {
    const system = systems.find(
      (candidate) => candidate.activo && Number(candidate.rr_objetivo) === target,
    );
    if (!system) continue;

    const candidates = systemAssets
      .filter(
        (configured) =>
          configured.system_id === system.id && baseSymbols.has(configured.asset.simbolo),
      )
      .filter((configured) => configured.id > 0)
      // La demo usa una sola configuración por símbolo. Si el usuario ya creó
      // sesiones Noche/Día, preferimos «Única»; si no existe, la primera por
      // orden e id. Las reglas y trades demo siempre apuntan a ese id exacto.
      .sort(
        (a, b) =>
          Number(
            (b.sesion ?? DEFAULT_SESSION_LABEL) === DEFAULT_SESSION_LABEL,
          ) -
            Number(
              (a.sesion ?? DEFAULT_SESSION_LABEL) === DEFAULT_SESSION_LABEL,
            ) ||
          a.orden_intradia - b.orden_intradia ||
          a.id - b.id,
      );
    const chosenSymbols = new Set<string>();
    const assets: DemoSystemAsset[] = [];
    for (const configured of candidates) {
      if (chosenSymbols.has(configured.asset.simbolo)) continue;
      chosenSymbols.add(configured.asset.simbolo);
      assets.push({
        system_asset_id: configured.id,
        asset_id: configured.asset_id,
        simbolo: configured.asset.simbolo,
        sesion: configured.sesion ?? DEFAULT_SESSION_LABEL,
        desplazamiento_dia: configured.desplazamiento_dia,
        orden_intradia: configured.orden_intradia,
      });
    }
    assets.sort(
      (a, b) =>
        a.orden_intradia - b.orden_intradia ||
        a.simbolo.localeCompare(b.simbolo) ||
        a.system_asset_id - b.system_asset_id,
    );

    result.push({
      id: system.id,
      nombre: system.nombre,
      rr_objetivo: Number(system.rr_objetivo),
      activo: system.activo,
      assets,
    });
  }

  return result;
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

function compactRounded(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function targetLabel(target: number): string {
  return String(Math.round(target * 1000) / 1000);
}

function noteFor(label: string, result: number, target: number): string {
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
    ? `Entrada en zona de valor; objetivo de ${targetLabel(target)}R alcanzado según el plan.`
    : "Stop técnico respetado; el riesgo se mantuvo en 1R.";
}

function createdAtFor(date: string, slot: number, systemIndex: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(
    Date.UTC(year, month - 1, day, 14, 10 + slot * 25 + systemIndex * 2, 0),
  ).toISOString();
}

function resultFor(
  index: number,
  isWin: boolean,
  target: number,
): { resultadoR: number; etiqueta: string } {
  const override = DEMO_OUTCOME_OVERRIDES[index];
  if (!override) {
    return {
      resultadoR: isWin ? target : DEFAULT_LOSS_R,
      etiqueta: DEFAULT_LABEL,
    };
  }

  let resultadoR: number;
  if (index === 2 || index === 10) {
    resultadoR = 1.05;
  } else if (index === 3 || index === 6 || index === 11) {
    resultadoR = -1.05;
  } else if (index === 39 || index === 45) {
    resultadoR = -1.1;
  } else if (index === 25 || index === 33 || index === 43) {
    resultadoR = compactRounded(target * 0.84);
  } else {
    resultadoR = isWin ? target : DEFAULT_LOSS_R;
  }

  return { resultadoR, etiqueta: override.etiqueta_ejecucion };
}

/**
 * Construye las filas que se insertarán en `trades` (Bitácora Maestra) para la
 * cuenta demo: 60 operaciones por cada sistema base (1:0.5 y 1:0.75), usando
 * sus 4 activos configurados. Es una función pura (salvo `makeId` inyectable)
 * y no modifica los sistemas ni los activos recibidos.
 */
export function buildDemoTrades({
  systems,
  now = new Date(),
  makeId = () => crypto.randomUUID(),
}: {
  systems: readonly DemoSystemSource[];
  now?: Date | string | number;
  makeId?: () => string;
}): DemoTradeInsert[] {
  const orderedSystems = [...systems].sort(
    (a, b) => Number(a.rr_objetivo) - Number(b.rr_objetivo) || a.id.localeCompare(b.id),
  );

  if (orderedSystems.length !== DEMO_SYSTEM_TARGETS.length) {
    throw new Error(
      `Faltan sistemas base para la demo: se necesitan ${DEMO_SYSTEM_TARGETS.map(
        (target) => `Sistema 1:${target}`,
      ).join(" y ")} activos.`,
    );
  }

  for (const system of orderedSystems) {
    if (!DEMO_SYSTEM_TARGETS.includes(system.rr_objetivo as (typeof DEMO_SYSTEM_TARGETS)[number])) {
      throw new Error(`El sistema ${system.nombre} no es un sistema base de la demo.`);
    }
    const presentSymbols = new Set(system.assets.map((asset) => asset.simbolo));
    const missingSymbols = DEMO_BASE_SYMBOLS.filter((symbol) => !presentSymbols.has(symbol));
    if (system.assets.length !== DEMO_BASE_SYMBOLS.length || missingSymbols.length > 0) {
      throw new Error(
        `Faltan activos base para la demo: ${system.nombre} necesita ${missingSymbols.join(", ") || DEMO_BASE_SYMBOLS.join(", ")}.`,
      );
    }
  }

  const dates = getLastBusinessDates(now, DEMO_BUSINESS_DAYS);
  if (dates.length !== DEMO_BUSINESS_DAYS) {
    throw new Error("No se pudieron construir los 30 días hábiles de la demo.");
  }

  const outcomes: boolean[] = [];
  for (const dayType of DEMO_DAY_TYPES) {
    for (const character of dayType) outcomes.push(character === "W");
  }

  if (outcomes.length !== DEMO_TRADE_COUNT_PER_SYSTEM) {
    throw new Error("El patrón de resultados demo debe tener 60 operaciones por sistema.");
  }

  const rows: DemoTradeInsert[] = [];

  orderedSystems.forEach((system, systemIndex) => {
    const assets = [...system.assets].sort(
      (a, b) =>
        a.orden_intradia - b.orden_intradia ||
        a.simbolo.localeCompare(b.simbolo) ||
        a.asset_id - b.asset_id,
    );
    const target = Number(system.rr_objetivo);

    outcomes.forEach((isWin, index) => {
      const dayIndex = Math.floor(index / 2);
      const slot = index % 2;
      const date = dates[dayIndex];
      // `assets` está ordenado por orden_intradia: dentro de cada día el slot 0
      // siempre tiene un orden menor que el slot 1 y el motor respeta la secuencia.
      const asset = assets[index % assets.length];
      const { resultadoR, etiqueta } = resultFor(index, isWin, target);

      rows.push({
        id: makeId(),
        system_id: system.id,
        asset_id: asset.asset_id,
        system_asset_id: asset.system_asset_id,
        fecha_operativa: date,
        resultado_r: resultadoR,
        rr_planificado: target,
        etiqueta_ejecucion: etiqueta,
        notas: noteFor(etiqueta, resultadoR, target),
        es_demo: true,
        created_at: createdAtFor(date, slot, systemIndex),
      });
    });
  });

  return rows;
}
