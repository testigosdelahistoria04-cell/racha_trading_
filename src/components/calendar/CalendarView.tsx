"use client";

import { CalendarDays, ChevronLeft, ChevronRight, Info, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { MonthlyReportExportButton } from "@/components/report/MonthlyReportExportButton";
import {
  WEEKDAY_NAMES_ES,
  WEEKDAY_SHORT_ES,
  buildMonthCells,
  chunkIntoWeeks,
  monthLabelEs,
  shiftMonthKey,
  signOfDay,
  summarizeCalendarMonth,
  type CalendarDaySign,
} from "@/lib/calendar";
import {
  cn,
  formatCurrency,
  formatDateLong,
  formatPercent,
  formatR,
  formatRR,
} from "@/lib/format";
import { formatTradeSessionLabel } from "@/lib/portfolio/session";
import {
  calculateTradingAnalytics,
  getBogotaDateTime,
  type DailyEquityPoint,
} from "@/lib/tradingAnalytics";
import { riskPercentDecimals } from "@/lib/trading/simulation";
import { buildMonthlyReport } from "@/lib/monthlyReport";

const SIGN_TEXT: Record<CalendarDaySign, string> = {
  positive: "text-mint",
  negative: "text-coral",
  flat: "text-gold",
};

const SIGN_CELL: Record<CalendarDaySign, string> = {
  positive: "border-mint/25 bg-mint/[0.085] hover:border-mint/45 hover:bg-mint/[0.115]",
  negative: "border-coral/25 bg-coral/[0.085] hover:border-coral/45 hover:bg-coral/[0.115]",
  flat: "border-gold/25 bg-gold/[0.065] hover:border-gold/45 hover:bg-gold/[0.09]",
};

const SIGN_DOT: Record<CalendarDaySign, string> = {
  positive: "bg-mint",
  negative: "bg-coral",
  flat: "bg-gold",
};

/** `+1.25R` / `−1.00R` / `0.00R`: sin espacio para que quepa en la celda. */
function compactSignedR(value: number): string {
  return formatR(value).replace(" ", "");
}

function signedCurrency(value: number, currency: string): string {
  const absolute = Math.abs(value);
  const formatted = formatCurrency(absolute, currency);
  if (absolute < 0.005) return formatted;
  return `${value > 0 ? "+" : "\u2212"}${formatted}`;
}

/** Versión compacta para la celda móvil: `+$125`, `−$1,3K`… */
function compactSignedCurrency(value: number, currency: string): string {
  const absolute = Math.abs(value);
  const sign = absolute < 0.005 ? "" : value > 0 ? "+" : "\u2212";

  try {
    const text = new Intl.NumberFormat("es-CO", {
      style: "currency",
      currency: currency || "USD",
      currencyDisplay: "narrowSymbol",
      notation: "compact",
      maximumFractionDigits: absolute >= 100 ? 0 : 1,
    }).format(absolute);
    return `${sign}${text}`;
  } catch {
    return `${sign}$${Math.round(absolute)}`;
  }
}

function toneForValue(value: number): string {
  return value > 0 ? "text-mint" : value < 0 ? "text-coral" : "text-ink";
}

function dayAriaLabel(
  date: string,
  dateLong: string,
  point: DailyEquityPoint | undefined,
  currency: string,
  isToday: boolean,
): string {
  const todayNote = isToday ? ". Hoy" : "";
  if (!point || point.trades === 0) return `${dateLong}. Sin operaciones${todayNote}`;
  const count = `${point.trades} ${point.trades === 1 ? "operación" : "operaciones"}`;
  return `${dateLong}. ${formatR(point.dailyR)}, ${signedCurrency(point.dailyPnlUsd, currency)}, ${count}${todayNote}`;
}

/**
 * Calendario mensual de la cuenta activa. La serie diaria sale del mismo motor
 * que /analitica, así que el R, el $ (con interés compuesto) y el número de
 * operaciones coinciden exactamente con el resto de la app.
 */
export function CalendarView() {
  const {
    activePortfolio,
    simulationPortfolio,
    isSimulationDirty,
    portfolioTrades,
    activeSimulationAssets,
  } = useWorkspace();
  const effectivePortfolio = simulationPortfolio ?? activePortfolio;

  const now = useMemo(() => new Date(), []);
  const analytics = useMemo(
    () =>
      effectivePortfolio
        ? calculateTradingAnalytics({
            trades: portfolioTrades,
            portfolio: effectivePortfolio,
            assets: activeSimulationAssets,
            now,
          })
        : null,
    [effectivePortfolio, portfolioTrades, activeSimulationAssets, now],
  );

  const today = analytics?.meta.bogotaToday ?? getBogotaDateTime(now).date;
  const todayMonth = today.slice(0, 7);
  const [monthKey, setMonthKey] = useState(todayMonth);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const detailRef = useRef<HTMLElement | null>(null);

  const series = useMemo(() => analytics?.daily.series ?? [], [analytics]);
  const daysByDate = useMemo(
    () => new Map(series.map((point) => [point.date, point])),
    [series],
  );
  const weeks = useMemo(() => chunkIntoWeeks(buildMonthCells(monthKey)), [monthKey]);
  const summary = useMemo(() => summarizeCalendarMonth(series, monthKey), [series, monthKey]);

  const selectedTrades = useMemo(() => {
    if (!selectedDate) return [];
    return portfolioTrades
      .filter((trade) => trade.fecha_operativa === selectedDate)
      .sort(
        (a, b) =>
          (a.asset?.orden_intradia ?? 0) - (b.asset?.orden_intradia ?? 0) ||
          a.created_at.localeCompare(b.created_at) ||
          a.id.localeCompare(b.id),
      );
  }, [portfolioTrades, selectedDate]);

  // En móvil el detalle queda debajo de la cuadrícula: si el panel no está
  // visible al pulsar un día, lo acercamos sin secuestrar el scroll.
  useEffect(() => {
    if (!selectedDate) return;
    const node = detailRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
    if (rect.top > viewportHeight - 96 || rect.bottom < 0) {
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      node.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "nearest" });
    }
  }, [selectedDate]);

  if (!activePortfolio || !effectivePortfolio || !analytics) return null;

  const currency = effectivePortfolio.moneda || "USD";
  const selectedPoint = selectedDate ? daysByDate.get(selectedDate) : undefined;
  const latestActiveMonth = series.length > 0 ? series[series.length - 1].date.slice(0, 7) : null;
  const latestActiveDate = series.length > 0 ? series[series.length - 1].date : null;

  function goToMonth(nextMonth: string) {
    setMonthKey(nextMonth);
    setSelectedDate(null);
  }

  function goToToday() {
    setMonthKey(todayMonth);
    setSelectedDate(today);
  }

  function goToLatestActivity() {
    if (!latestActiveMonth || !latestActiveDate) return;
    setMonthKey(latestActiveMonth);
    setSelectedDate(latestActiveDate);
  }

  const activePortfolioName = activePortfolio.nombre;

  return (
    <div className="mt-5 space-y-4 sm:mt-6 sm:space-y-5">
      <section
        className="surface-card overflow-hidden"
        aria-labelledby="calendar-month-title"
      >
        <div className="hairline-top" aria-hidden="true" />
        <div className="p-3 sm:p-6">
          {/* Navegación de meses */}
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              <p className="eyebrow flex items-center gap-2 text-mint">
                <CalendarDays className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                Calendario · {activePortfolioName}
              </p>
              <h2
                id="calendar-month-title"
                className="mt-2 text-[27px] font-semibold leading-none tracking-[-0.045em] text-ink sm:text-[32px]"
              >
                {monthLabelEs(monthKey)}
              </h2>
              <p className="mt-2 text-[11.5px] leading-relaxed text-dim">
                {summary.trades > 0
                  ? `${summary.trades} ${summary.trades === 1 ? "operación" : "operaciones"} en ${summary.tradingDays} ${summary.tradingDays === 1 ? "día" : "días"} con actividad.`
                  : "Sin operaciones en esta cuenta durante este mes."}
              </p>
              {isSimulationDirty ? (
                <p className="mt-1.5 inline-flex max-w-full items-center rounded-full border border-gold/25 bg-gold/[0.055] px-2.5 py-1 text-[10px] leading-snug text-gold">
                  Simulación en vivo · riesgo{" "}
                  {formatPercent(effectivePortfolio.riesgo_por_operacion, {
                    fraction: true,
                    decimals: riskPercentDecimals(
                      effectivePortfolio.riesgo_por_operacion * 100,
                    ),
                  })}{" "}
                  · {effectivePortfolio.interes_compuesto ? "interés compuesto" : "sin interés compuesto"}
                </p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => goToMonth(shiftMonthKey(monthKey, -1))}
                className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-xl border border-line bg-inset px-3 text-[12px] font-semibold text-mist transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
              >
                <ChevronLeft className="size-4" strokeWidth={2} aria-hidden="true" />
                Anterior
              </button>
              <button
                type="button"
                onClick={goToToday}
                className="inline-flex min-h-10 cursor-pointer items-center rounded-xl border border-mint/25 bg-mint/[0.06] px-3.5 text-[12px] font-semibold text-mint transition-colors hover:border-mint/45 hover:bg-mint/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
              >
                Hoy
              </button>
              <button
                type="button"
                onClick={() => goToMonth(shiftMonthKey(monthKey, 1))}
                className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-xl border border-line bg-inset px-3 text-[12px] font-semibold text-mist transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
              >
                Siguiente
                <ChevronRight className="size-4" strokeWidth={2} aria-hidden="true" />
              </button>

              <MonthlyReportExportButton
                className="w-full sm:w-auto"
                buildReport={() =>
                  buildMonthlyReport({
                    analytics,
                    trades: portfolioTrades,
                    portfolio: effectivePortfolio,
                    monthKey,
                    now: new Date(),
                  })
                }
              />
            </div>
          </div>

          {latestActiveMonth && latestActiveMonth !== monthKey ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-inset px-3.5 py-2.5">
              <p className="text-[11px] leading-relaxed text-dim">
                Este mes no es el más reciente con actividad de la cuenta.
              </p>
              <button
                type="button"
                onClick={goToLatestActivity}
                className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full border border-mint/25 bg-mint/[0.06] px-3 text-[10.5px] font-semibold text-mint transition-colors hover:border-mint/45 hover:bg-mint/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
              >
                Ir al último mes con datos
                <ChevronRight className="size-3.5" strokeWidth={2.2} aria-hidden="true" />
              </button>
            </div>
          ) : null}

          {/* Resumen del mes seleccionado */}
          <dl className="mt-4 grid grid-cols-2 gap-2 sm:mt-5 lg:grid-cols-4 lg:gap-3">
            <div className="surface-inset min-w-0 px-3 py-3 sm:px-4 sm:py-3.5">
              <dt className="text-[9.5px] font-medium uppercase tracking-[0.1em] text-dim">
                Total R
              </dt>
              <dd
                className={cn(
                  "mt-1.5 truncate font-mono text-[18px] font-semibold leading-none tracking-[-0.04em] tabular-nums sm:text-[23px]",
                  toneForValue(summary.totalR),
                )}
              >
                {formatR(summary.totalR)}
              </dd>
              <p className="mt-1.5 text-[10px] leading-snug text-dim">
                {summary.trades} {summary.trades === 1 ? "operación" : "operaciones"} en{" "}
                {summary.tradingDays} {summary.tradingDays === 1 ? "día" : "días"}
              </p>
            </div>

            <div className="surface-inset min-w-0 px-3 py-3 sm:px-4 sm:py-3.5">
              <dt className="text-[9.5px] font-medium uppercase tracking-[0.1em] text-dim">
                Total $
              </dt>
              <dd
                className={cn(
                  "mt-1.5 truncate font-mono text-[18px] font-semibold leading-none tracking-[-0.04em] tabular-nums sm:text-[23px]",
                  toneForValue(summary.totalUsd),
                )}
              >
                <span className="sm:hidden">
                  {compactSignedCurrency(summary.totalUsd, currency)}
                </span>
                <span className="hidden sm:inline">
                  {signedCurrency(summary.totalUsd, currency)}
                </span>
              </dd>
              <p className="mt-1.5 text-[10px] leading-snug text-dim">
                PnL neto del mes en {currency}
              </p>
            </div>

            <div className="surface-inset min-w-0 px-3 py-3 sm:px-4 sm:py-3.5">
              <dt className="text-[9.5px] font-medium uppercase tracking-[0.1em] text-dim">
                Días verdes vs. rojos
              </dt>
              <dd className="mt-1.5 flex items-baseline gap-2 font-mono text-[18px] font-semibold leading-none tracking-[-0.04em] tabular-nums sm:text-[23px]">
                <span className="text-mint">{summary.positiveDays}</span>
                <span className="text-[13px] font-medium text-faint">vs.</span>
                <span className="text-coral">{summary.negativeDays}</span>
              </dd>
              <p className="mt-1.5 text-[10px] leading-snug text-dim">
                {summary.flatDays > 0
                  ? `${summary.flatDays} ${summary.flatDays === 1 ? "día plano" : "días planos"} (0R)`
                  : "Sin días planos (0R)"}
              </p>
            </div>

            <div className="surface-inset min-w-0 px-3 py-3 sm:px-4 sm:py-3.5">
              <dt className="text-[9.5px] font-medium uppercase tracking-[0.1em] text-dim">
                % días ganadores
              </dt>
              <dd className="mt-1.5 truncate font-mono text-[18px] font-semibold leading-none tracking-[-0.04em] tabular-nums text-ink sm:text-[23px]">
                {summary.winningDayPct === null
                  ? "—"
                  : formatPercent(summary.winningDayPct, { decimals: 1 })}
              </dd>
              <p className="mt-1.5 text-[10px] leading-snug text-dim">
                Días verdes / días con operaciones
              </p>
            </div>
          </dl>

          {/* Leyenda */}
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[10px] text-dim">
            <span className="inline-flex items-center gap-1.5">
              <span className={cn("size-2 rounded-full", SIGN_DOT.positive)} aria-hidden="true" />
              Día positivo
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className={cn("size-2 rounded-full", SIGN_DOT.negative)} aria-hidden="true" />
              Día negativo
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className={cn("size-2 rounded-full", SIGN_DOT.flat)} aria-hidden="true" />
              Día plano (0R)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-flex size-4 items-center justify-center rounded-full bg-mint font-mono text-[8px] font-bold text-on-mint"
                aria-hidden="true"
              >
                ·
              </span>
              Hoy
            </span>
          </div>

          {/* Cuadrícula mensual: lunes a domingo */}
          <div role="grid" aria-label={`Calendario de ${monthLabelEs(monthKey)}`} className="mt-3">
            <div role="row" className="grid grid-cols-7 gap-1 sm:gap-1.5">
              {WEEKDAY_SHORT_ES.map((shortLabel, index) => (
                <div
                  role="columnheader"
                  key={shortLabel}
                  aria-label={WEEKDAY_NAMES_ES[index]}
                  className="pb-1.5 text-center font-mono text-[9px] font-medium uppercase tracking-[0.08em] text-dim sm:text-[10px]"
                >
                  <span aria-hidden="true" className="sm:hidden">
                    {shortLabel}
                  </span>
                  <span aria-hidden="true" className="hidden sm:inline">
                    {WEEKDAY_NAMES_ES[index]}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-1 sm:space-y-1.5">
              {weeks.map((week, weekIndex) => (
                <div
                  role="row"
                  key={`week-${monthKey}-${weekIndex}`}
                  className="grid grid-cols-7 gap-1 sm:gap-1.5"
                >
                  {week.map((cell, cellIndex) => {
                    if (!cell) {
                      return (
                        <div
                          role="gridcell"
                          aria-hidden="true"
                          key={`empty-${monthKey}-${weekIndex}-${cellIndex}`}
                          className="min-h-[66px] sm:min-h-[106px]"
                        />
                      );
                    }

                    const point = daysByDate.get(cell.date);
                    const hasTrades = Boolean(point && point.trades > 0);
                    const sign = point ? signOfDay(point.dailyR) : null;
                    const isSelected = selectedDate === cell.date;
                    const isToday = cell.date === today;
                    const dateLong = formatDateLong(cell.date);

                    return (
                      <div role="gridcell" key={cell.date} className="min-w-0">
                        <button
                          type="button"
                          onClick={() => setSelectedDate(cell.date)}
                          aria-pressed={isSelected}
                          aria-label={dayAriaLabel(cell.date, dateLong, point, currency, isToday)}
                          className={cn(
                            "flex min-h-[64px] w-full cursor-pointer flex-col rounded-[11px] border px-0.5 pb-1.5 pt-1 text-left transition-[border-color,background-color,box-shadow] duration-150 sm:min-h-[106px] sm:rounded-2xl sm:px-2.5 sm:pb-2 sm:pt-2",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                            hasTrades && sign
                              ? SIGN_CELL[sign]
                              : "border-line bg-inset/70 hover:border-line-strong hover:bg-veil",
                            isSelected && "ring-2 ring-mint ring-offset-2 ring-offset-surface",
                          )}
                        >
                          <span className="flex w-full items-start justify-between gap-1">
                            <span
                              className={cn(
                                "inline-flex size-[18px] items-center justify-center rounded-full font-mono text-[10px] font-semibold tabular-nums sm:size-6 sm:text-[12px]",
                                isToday
                                  ? "bg-mint text-on-mint"
                                  : hasTrades
                                    ? "text-ink"
                                    : "text-mist",
                              )}
                              aria-hidden="true"
                            >
                              {cell.day}
                            </span>
                            {hasTrades && sign ? (
                              <span
                                className={cn(
                                  "mt-1 hidden size-1.5 shrink-0 rounded-full sm:block",
                                  SIGN_DOT[sign],
                                )}
                                aria-hidden="true"
                              />
                            ) : null}
                          </span>

                          {hasTrades && point && sign ? (
                            <span className="mt-auto block w-full min-w-0 pt-1">
                              <span
                                className={cn(
                                  "block truncate text-right font-mono text-[8.5px] font-semibold leading-tight tracking-[-0.05em] tabular-nums sm:text-[12.5px] sm:tracking-normal",
                                  SIGN_TEXT[sign],
                                )}
                                title={formatR(point.dailyR)}
                                aria-hidden="true"
                              >
                                {compactSignedR(point.dailyR)}
                              </span>
                              <span
                                className={cn(
                                  "block truncate text-right font-mono text-[8px] leading-tight tabular-nums opacity-85 sm:text-[10px]",
                                  SIGN_TEXT[sign],
                                )}
                                title={signedCurrency(point.dailyPnlUsd, currency)}
                                aria-hidden="true"
                              >
                                <span className="sm:hidden">
                                  {compactSignedCurrency(point.dailyPnlUsd, currency)}
                                </span>
                                <span className="hidden sm:inline">
                                  {signedCurrency(point.dailyPnlUsd, currency)}
                                </span>
                              </span>
                              <span
                                className="block truncate text-right text-[8px] leading-tight text-dim sm:text-[9.5px]"
                                aria-hidden="true"
                              >
                                {point.trades} {point.trades === 1 ? "op" : "ops"}
                              </span>
                            </span>
                          ) : null}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Detalle del día seleccionado */}
      {selectedDate ? (
        <section
          ref={detailRef}
          className="surface-card rise overflow-hidden"
          aria-labelledby="calendar-day-title"
        >
          <div className="hairline-top" aria-hidden="true" />
          <div className="flex flex-col gap-4 px-5 pb-4 pt-5 sm:flex-row sm:items-start sm:justify-between sm:px-6 sm:pt-6">
            <div className="min-w-0">
              <p className="eyebrow text-mint">Detalle del día</p>
              <h2
                id="calendar-day-title"
                className="mt-2 text-[21px] font-semibold leading-tight tracking-[-0.035em] text-ink sm:text-[23px]"
              >
                {formatDateLong(selectedDate)}
              </h2>
              {selectedPoint ? (
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11.5px] text-mist">
                  <span
                    className={cn(
                      "font-mono font-semibold tabular-nums",
                      SIGN_TEXT[signOfDay(selectedPoint.dailyR)],
                    )}
                  >
                    {formatR(selectedPoint.dailyR)}
                  </span>
                  <span className="text-faint" aria-hidden="true">
                    /
                  </span>
                  <span
                    className={cn(
                      "font-mono font-semibold tabular-nums",
                      SIGN_TEXT[signOfDay(selectedPoint.dailyR)],
                    )}
                  >
                    {signedCurrency(selectedPoint.dailyPnlUsd, currency)}
                  </span>
                  <span className="text-faint" aria-hidden="true">
                    /
                  </span>
                  <span>
                    {selectedPoint.trades}{" "}
                    {selectedPoint.trades === 1 ? "operación" : "operaciones"}
                  </span>
                </div>
              ) : (
                <p className="mt-2 text-[11.5px] text-mist">
                  Sin operaciones registradas en esta cuenta.
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSelectedDate(null)}
              aria-label="Cerrar detalle del día"
              className="inline-flex size-10 shrink-0 cursor-pointer items-center justify-center self-start rounded-xl border border-line text-dim transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
            >
              <X className="size-[18px]" strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>

          {selectedTrades.length === 0 ? (
            <p className="border-t border-line px-5 py-5 text-[12px] leading-relaxed text-mist sm:px-6">
              No hubo operaciones el {formatDateLong(selectedDate)} en «{activePortfolioName}». Los
              días sin operaciones no suman ni restan al mes.
            </p>
          ) : (
            <ul className="border-t border-line px-5 sm:px-6">
              {selectedTrades.map((trade) => {
                const result = Number(trade.resultado_r);
                const symbol = formatTradeSessionLabel(
                  trade.asset?.simbolo ?? "—",
                  trade.sesion,
                );
                const systemName = trade.system?.nombre ?? "Sistema";
                const systemRR = formatRR(trade.system?.rr_objetivo ?? trade.rr_planificado);
                const note = trade.notas?.trim();

                return (
                  <li key={trade.id} className="border-t border-line py-4 first:border-t-0">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-[12px] border border-line bg-veil font-mono text-[9.5px] font-semibold text-mint">
                          {symbol.slice(0, 3)}
                        </span>
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[13px] font-semibold tracking-[0.005em] text-ink">
                            {symbol}
                            <span className="rounded-full border border-mint/15 bg-mint/[0.05] px-2 py-0.5 font-sans text-[9.5px] font-semibold text-mint">
                              {systemName} · R:R {systemRR}
                            </span>
                          </p>
                          <p className="mt-1 text-[10.5px] leading-relaxed text-dim">
                            Plan {formatRR(trade.rr_planificado)}
                            {trade.etiqueta_ejecucion ? ` · ${trade.etiqueta_ejecucion}` : ""}
                          </p>
                        </div>
                      </div>
                      <p
                        className={cn(
                          "shrink-0 font-mono text-[14px] font-semibold tabular-nums",
                          result > 0 ? "text-mint" : result < 0 ? "text-coral" : "text-mist",
                        )}
                      >
                        {formatR(result)}
                      </p>
                    </div>

                    <div className="mt-3 rounded-[14px] border border-line bg-inset px-3.5 py-2.5">
                      <p className="font-mono text-[8.5px] font-medium uppercase tracking-[0.14em] text-faint">
                        Notas
                      </p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-[12px] leading-relaxed text-mist">
                        {note ? note : "Sin notas."}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : (
        <p className="flex items-start gap-2.5 rounded-2xl border border-line bg-veil-soft px-4 py-3 text-[11.5px] leading-relaxed text-dim">
          <Info className="mt-0.5 size-3.5 shrink-0 text-faint" aria-hidden="true" />
          <span>
            Pulsa cualquier día del calendario para ver el listado exacto de operaciones de esa
            fecha: activo, sistema R:R, resultado y notas.
          </span>
        </p>
      )}
    </div>
  );
}
