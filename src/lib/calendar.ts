import type { DailyEquityPoint } from "./tradingAnalytics";

/**
 * Utilidades puras del calendario mensual. Todos los cálculos de fecha usan
 * cadenas ISO `YYYY-MM-DD` y UTC: no dependen de la zona horaria del navegador.
 */

export const MONTH_NAMES_ES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
] as const;

/** La semana empieza en lunes, como en la cuadrícula del calendario. */
export const WEEKDAY_NAMES_ES = [
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
  "Domingo",
] as const;

export const WEEKDAY_SHORT_ES = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] as const;

/** Columnas del calendario operativo: solo lunes a viernes. */
export const OPERATIONAL_WEEKDAY_NAMES_ES = [
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
] as const;

export const OPERATIONAL_WEEKDAY_SHORT_ES = ["Lun", "Mar", "Mié", "Jue", "Vie"] as const;

const MONTH_KEY_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const FLAT_EPSILON = 1e-9;

export function parseMonthKey(monthKey: string): { year: number; month: number } | null {
  const match = MONTH_KEY_PATTERN.exec(monthKey);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]) };
}

export function isMonthKey(value: string): boolean {
  return parseMonthKey(value) !== null;
}

/** Suma (o resta) meses a una clave `YYYY-MM`, cruzando años correctamente. */
export function shiftMonthKey(monthKey: string, delta: number): string {
  const parts = parseMonthKey(monthKey);
  if (!parts) return monthKey;
  const total = parts.year * 12 + (parts.month - 1) + Math.trunc(delta);
  const year = Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12 + 1;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

/** «Diciembre 2026» */
export function monthLabelEs(monthKey: string): string {
  const parts = parseMonthKey(monthKey);
  if (!parts) return monthKey;
  return `${MONTH_NAMES_ES[parts.month - 1]} ${parts.year}`;
}

/** «dic 26» — etiquetas compactas para el eje del gráfico mensual. */
export function shortMonthLabelEs(monthKey: string): string {
  const parts = parseMonthKey(monthKey);
  if (!parts) return monthKey;
  return `${MONTH_NAMES_ES[parts.month - 1].slice(0, 3).toLowerCase()} ${String(parts.year).slice(-2)}`;
}

export type CalendarCell = {
  /** Fecha ISO `YYYY-MM-DD`. */
  date: string;
  day: number;
};

/**
 * Celdas del mes en orden de lectura, de lunes a domingo. Los huecos iniciales
 * y finales se representan con `null`; la longitud siempre es múltiplo de 7.
 */
export function buildMonthCells(monthKey: string): Array<CalendarCell | null> {
  const parts = parseMonthKey(monthKey);
  if (!parts) return [];

  const { year, month } = parts;
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0 = domingo
  const leading = (firstWeekday + 6) % 7; // lunes = 0 … domingo = 6
  const totalDays = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const totalCells = Math.ceil((leading + totalDays) / 7) * 7;

  const yearText = String(year).padStart(4, "0");
  const monthText = String(month).padStart(2, "0");
  const cells: Array<CalendarCell | null> = [];

  for (let index = 0; index < totalCells; index += 1) {
    const day = index - leading + 1;
    if (day < 1 || day > totalDays) {
      cells.push(null);
    } else {
      cells.push({
        date: `${yearText}-${monthText}-${String(day).padStart(2, "0")}`,
        day,
      });
    }
  }

  return cells;
}

export function chunkIntoWeeks<T>(cells: readonly T[]): T[][] {
  const weeks: T[][] = [];
  for (let index = 0; index < cells.length; index += 7) {
    weeks.push(cells.slice(index, index + 7));
  }
  return weeks;
}

/**
 * `true` si la fecha ISO es un día hábil de lunes a viernes. Se valida también
 * que la fecha exista (p. ej. `2026-02-30` devuelve `false`).
 */
export function isWeekdayIsoDate(date: string): boolean {
  const match = ISO_DATE_PATTERN.exec(date);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return false;
  }

  const weekday = utc.getUTCDay(); // 0 = domingo … 6 = sábado
  return weekday >= 1 && weekday <= 5;
}

/**
 * Filas semanales del calendario operativo. Cada fila tiene 5 celdas
 * (lunes a viernes); sábado y domingo no se representan. Las filas sin ningún
 * día hábil del mes se omiten (p. ej. un mes que empieza en sábado).
 */
export function buildOperationalMonthWeeks(
  monthKey: string,
): Array<Array<CalendarCell | null>> {
  return chunkIntoWeeks(buildMonthCells(monthKey))
    .map((week) => week.slice(0, 5))
    .filter((week) => week.some((cell) => cell !== null));
}

export type CalendarMonthSummary = {
  monthKey: string;
  label: string;
  /** Días del mes con al menos una operación. */
  tradingDays: number;
  trades: number;
  totalR: number;
  totalUsd: number;
  positiveDays: number;
  negativeDays: number;
  flatDays: number;
  /** Días ganadores / días con operaciones, en porcentaje 0–100. Null si no hubo actividad. */
  winningDayPct: number | null;
  /** Actividad histórica o excepcional registrada en sábado/domingo dentro del mes. */
  weekendTradingDays: number;
  weekendTrades: number;
  weekendTotalR: number;
  weekendTotalUsd: number;
};

type CalendarPoint = Pick<
  DailyEquityPoint,
  "date" | "dailyR" | "trades" | "dailyPnlUsd" | "startEquityUsd"
>;

/**
 * Resume un mes a partir de la serie diaria del motor: mismo R y mismo PnL en
 * $ que usa /analitica (interés compuesto y riesgo de la cuenta incluidos).
 */
export function summarizeCalendarMonth(
  series: readonly CalendarPoint[],
  monthKey: string,
): CalendarMonthSummary {
  const prefix = `${monthKey}-`;
  let tradingDays = 0;
  let trades = 0;
  let totalR = 0;
  let totalUsd = 0;
  let positiveDays = 0;
  let negativeDays = 0;
  let flatDays = 0;
  let weekendTradingDays = 0;
  let weekendTrades = 0;
  let weekendTotalR = 0;
  let weekendTotalUsd = 0;

  for (const point of series) {
    if (!point.date.startsWith(prefix)) continue;

    tradingDays += 1;
    trades += point.trades;
    totalR += point.dailyR;
    totalUsd += point.dailyPnlUsd;

    if (Math.abs(point.dailyR) <= FLAT_EPSILON) flatDays += 1;
    else if (point.dailyR > 0) positiveDays += 1;
    else negativeDays += 1;

    if (!isWeekdayIsoDate(point.date)) {
      weekendTradingDays += 1;
      weekendTrades += point.trades;
      weekendTotalR += point.dailyR;
      weekendTotalUsd += point.dailyPnlUsd;
    }
  }

  return {
    monthKey,
    label: monthLabelEs(monthKey),
    tradingDays,
    trades,
    totalR,
    totalUsd,
    positiveDays,
    negativeDays,
    flatDays,
    winningDayPct: tradingDays > 0 ? (positiveDays / tradingDays) * 100 : null,
    weekendTradingDays,
    weekendTrades,
    weekendTotalR,
    weekendTotalUsd,
  };
}

export type CalendarDaySign = "positive" | "negative" | "flat";

export function signOfDay(dailyR: number): CalendarDaySign {
  if (Math.abs(dailyR) <= FLAT_EPSILON) return "flat";
  return dailyR > 0 ? "positive" : "negative";
}

export type CalendarReturnContext = {
  /** Capital base de la cuenta en su moneda (0 si no hay referencia en dinero). */
  referenceCapital: number;
  /** Fracción: 0.01 = 1 %. */
  riskPerOperation: number;
  /** Con interés compuesto la referencia es el equity al iniciar el período. */
  compounding: boolean;
};

export type CalendarReturnInput = {
  totalR: number;
  totalUsd: number;
  /** Capital base (interés simple) o balance al iniciar el período (compuesto). */
  referenceCapital: number;
  /** Fracción: 0.01 = 1 %. Solo se usa si no hay referencia de capital en dinero. */
  riskPerOperation: number;
};

/**
 * Rendimiento porcentual de un día o una semana. Con referencia de capital
 * válida usa el PnL en dinero; si no existe (capital 0 o ausente) aproxima con
 * resultadoR × riesgoPorOperación%. Misma regla que /informes y el reporte
 * mensual.
 */
export function calculateCalendarReturnPct(input: CalendarReturnInput): number {
  const totalR = Number.isFinite(input.totalR) ? input.totalR : 0;
  const totalUsd = Number.isFinite(input.totalUsd) ? input.totalUsd : 0;
  const referenceCapital = Number.isFinite(input.referenceCapital)
    ? input.referenceCapital
    : 0;
  if (referenceCapital > 0) return (totalUsd / referenceCapital) * 100;

  const riskPerOperation = Number.isFinite(input.riskPerOperation)
    ? input.riskPerOperation
    : 0;
  return totalR * riskPerOperation * 100;
}

/** Rendimiento % de un día operativo, usando el equity de inicio si compone. */
export function dailyCalendarReturnPct(
  point: Pick<DailyEquityPoint, "dailyR" | "dailyPnlUsd" | "startEquityUsd">,
  context: CalendarReturnContext,
): number {
  return calculateCalendarReturnPct({
    totalR: point.dailyR,
    totalUsd: point.dailyPnlUsd,
    referenceCapital: context.compounding
      ? point.startEquityUsd
      : context.referenceCapital,
    riskPerOperation: context.riskPerOperation,
  });
}

export type CalendarWeekSummary = {
  /** Días hábiles (lun–vie) del mes en la fila. */
  businessDays: number;
  /** Días hábiles con al menos una operación. */
  tradingDays: number;
  trades: number;
  totalR: number;
  totalUsd: number;
  /** Rendimiento % de la semana sobre su capital de referencia. */
  returnPct: number;
  sign: CalendarDaySign;
};

/**
 * Consolida una fila semanal sumando únicamente los días hábiles (lun–vie) del
 * mes. Aunque la fila recibida contuviera sábado o domingo, se excluyen: los
 * registros de fin de semana siguen contando en el resumen mensual, pero no en
 * la columna Semana.
 */
export function summarizeCalendarWeek(
  week: readonly (CalendarCell | null)[],
  series: readonly CalendarPoint[],
  context: CalendarReturnContext,
): CalendarWeekSummary {
  const operationalDates = new Set<string>();
  for (const cell of week) {
    if (cell && isWeekdayIsoDate(cell.date)) operationalDates.add(cell.date);
  }

  let tradingDays = 0;
  let trades = 0;
  let totalR = 0;
  let totalUsd = 0;
  let firstPoint: CalendarPoint | null = null;

  for (const point of series) {
    if (!operationalDates.has(point.date)) continue;
    if (point.trades <= 0) continue;
    if (!firstPoint || point.date < firstPoint.date) firstPoint = point;
    tradingDays += 1;
    trades += point.trades;
    totalR += point.dailyR;
    totalUsd += point.dailyPnlUsd;
  }

  const referenceCapital =
    context.compounding && firstPoint
      ? firstPoint.startEquityUsd
      : context.referenceCapital;
  const returnPct = calculateCalendarReturnPct({
    totalR,
    totalUsd,
    referenceCapital,
    riskPerOperation: context.riskPerOperation,
  });

  return {
    businessDays: operationalDates.size,
    tradingDays,
    trades,
    totalR,
    totalUsd,
    returnPct,
    sign: signOfDay(totalR),
  };
}
