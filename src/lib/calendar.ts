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

const MONTH_KEY_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;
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
};

type CalendarPoint = Pick<DailyEquityPoint, "date" | "dailyR" | "trades" | "dailyPnlUsd">;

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

  for (const point of series) {
    if (!point.date.startsWith(prefix)) continue;

    tradingDays += 1;
    trades += point.trades;
    totalR += point.dailyR;
    totalUsd += point.dailyPnlUsd;

    if (Math.abs(point.dailyR) <= FLAT_EPSILON) flatDays += 1;
    else if (point.dailyR > 0) positiveDays += 1;
    else negativeDays += 1;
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
  };
}

export type CalendarDaySign = "positive" | "negative" | "flat";

export function signOfDay(dailyR: number): CalendarDaySign {
  if (Math.abs(dailyR) <= FLAT_EPSILON) return "flat";
  return dailyR > 0 ? "positive" : "negative";
}
