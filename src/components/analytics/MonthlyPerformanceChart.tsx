"use client";

import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { shortMonthLabelEs } from "@/lib/calendar";
import { cn, formatCurrency, formatNumber, formatR } from "@/lib/format";
import type { PerformanceBucket } from "@/lib/tradingAnalytics";

const POSITIVE_COLOR = "var(--racha-mint)"; // esmeralda
const NEGATIVE_COLOR = "var(--racha-coral)"; // coral
type MonthlyMode = "R" | "USD";

type MonthlyDatum = {
  key: string;
  label: string;
  axisLabel: string;
  totalR: number;
  totalUsd: number;
  trades: number;
  days: number;
};

type MonthlyTooltipEntry = { payload?: unknown };

function signedCurrency(value: number, currency: string): string {
  const absolute = Math.abs(value);
  const formatted = formatCurrency(absolute, currency);
  if (absolute < 0.005) return formatted;
  return `${value > 0 ? "+" : "\u2212"}${formatted}`;
}

function compactRTick(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const absolute = Math.abs(safe);
  const sign = safe > 0 ? "+" : safe < 0 ? "\u2212" : "";
  const decimals = absolute >= 10 ? 0 : absolute >= 1 ? 1 : 2;
  return `${sign}${formatNumber(absolute, decimals)}R`;
}

function compactCurrencyTick(value: number, currency: string): string {
  const safe = Number.isFinite(value) ? value : 0;
  try {
    return new Intl.NumberFormat("es-CO", {
      style: "currency",
      currency: currency || "USD",
      currencyDisplay: "narrowSymbol",
      notation: "compact",
      maximumFractionDigits: Math.abs(safe) >= 1000 ? 1 : 0,
    }).format(safe);
  } catch {
    return `${safe < 0 ? "−" : ""}$${Math.abs(Math.round(safe)).toLocaleString("es-CO")}`;
  }
}

function MonthlyTooltip({
  active,
  payload,
  currency,
}: {
  active?: boolean;
  payload?: ReadonlyArray<MonthlyTooltipEntry>;
  currency: string;
}) {
  if (!active || !payload || payload.length === 0) return null;

  const datum = payload[0]?.payload as MonthlyDatum | undefined;
  if (!datum) return null;
  const positive = datum.totalR >= 0;
  const tone = positive ? "text-mint" : "text-coral";

  return (
    <div className="min-w-[220px] rounded-2xl border border-line-strong bg-raised px-4 py-3 shadow-pop">
      <p className="text-[11px] font-semibold tracking-[-0.01em] text-ink">{datum.label}</p>
      <p
        className={cn(
          "mt-1.5 font-mono text-[21px] font-semibold leading-none tracking-[-0.04em] tabular-nums",
          tone,
        )}
      >
        {datum.totalR > 0 ? "+" : ""}
        {formatR(datum.totalR).replace(" ", "")}
      </p>

      <dl className="mt-3 space-y-1.5 border-t border-line pt-2.5 text-[11px]">
        <div className="flex items-center justify-between gap-6">
          <dt className="text-dim">Resultado en R</dt>
          <dd className={cn("font-mono font-semibold tabular-nums", tone)}>
            {formatR(datum.totalR)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-6">
          <dt className="text-dim">Resultado en $</dt>
          <dd className={cn("font-mono font-semibold tabular-nums", tone)}>
            {signedCurrency(datum.totalUsd, currency)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-6">
          <dt className="text-dim">Total de operaciones</dt>
          <dd className="font-mono font-semibold tabular-nums text-ink">
            {datum.trades} {datum.trades === 1 ? "op" : "ops"}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-6">
          <dt className="text-dim">Días operados</dt>
          <dd className="font-mono font-semibold tabular-nums text-ink">{datum.days}</dd>
        </div>
      </dl>
    </div>
  );
}

/**
 * Barras de rendimiento mensual con Recharts. Cada barra se colorea según el
 * signo del mes: esmeralda si totalR >= 0 y coral si totalR < 0. El tooltip
 * muestra mes, R, $ y número de operaciones; la tabla `sr-only` ofrece los
 * mismos datos sin depender del hover.
 */
export function MonthlyPerformanceChart({
  buckets,
  currency,
}: {
  buckets: PerformanceBucket[];
  currency: string;
}) {
  // El dinero es la lectura por defecto: así el gráfico responde en vivo al
  // riesgo y al interés compuesto. El toggle conserva la lectura en R.
  const [mode, setMode] = useState<MonthlyMode>("USD");
  const data: MonthlyDatum[] = buckets.map((bucket) => ({
    key: bucket.key,
    label: bucket.label,
    axisLabel: shortMonthLabelEs(bucket.month ?? bucket.key),
    totalR: bucket.totalR,
    totalUsd: bucket.totalUsd,
    trades: bucket.trades,
    days: bucket.days,
  }));

  const valueOf = (datum: MonthlyDatum): number =>
    mode === "USD" ? datum.totalUsd : datum.totalR;
  const positiveMonths = data.filter((datum) => valueOf(datum) >= 0).length;
  const negativeMonths = data.length - positiveMonths;
  const displayedTotal = data.reduce((sum, datum) => sum + valueOf(datum), 0);
  const totalLabel =
    mode === "USD"
      ? signedCurrency(displayedTotal, currency)
      : formatR(displayedTotal);
  const summary =
    data.length === 0
      ? "Gráfico de barras del rendimiento mensual. Aún no hay meses con operaciones."
      : `Gráfico de barras del rendimiento mensual: ${data.length} ${
          data.length === 1 ? "mes" : "meses"
        }, ${positiveMonths} en positivo o plano y ${negativeMonths} en negativo. Resultado total ${totalLabel}.`;

  return (
    <section className="surface-card overflow-hidden" aria-labelledby="monthly-chart-title">
      <div className="flex flex-col gap-4 px-5 pb-2 pt-5 sm:flex-row sm:items-start sm:justify-between sm:px-7 sm:pt-7">
        <div>
          <p className="eyebrow text-mint">Rendimiento mensual</p>
          <h3
            id="monthly-chart-title"
            className="mt-2 text-[19px] font-semibold tracking-[-0.03em] text-ink sm:text-[21px]"
          >
            Cada mes, en una barra
          </h3>
          <p className="mt-1.5 max-w-2xl text-[12.5px] leading-relaxed text-mist">
            Resultado neto de cada mes, en dinero o en R. Pasa el cursor o toca una barra para
            ver el detalle en ambas unidades y el total de operaciones de ese mes.
          </p>
        </div>

        <div className="flex shrink-0 flex-col items-start gap-2.5 sm:items-end">
          <div
            role="group"
            aria-label="Unidad de las barras mensuales"
            className="inline-flex rounded-xl border border-line bg-inset p-1"
          >
            {(["R", "USD"] as const).map((option) => {
              const active = mode === option;
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMode(option)}
                  className={cn(
                    "min-h-8 rounded-lg px-3 font-mono text-[10px] font-semibold tracking-[0.08em] transition-colors duration-150",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                    active
                      ? option === "R"
                        ? "bg-mint/[0.12] text-mint"
                        : "bg-gold/[0.12] text-gold"
                      : "text-dim hover:text-ink",
                  )}
                >
                  {option === "R" ? "R" : currency}
                </button>
              );
            })}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 text-[10.5px] text-dim">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-veil px-2.5 py-1">
              <span
                className="size-1.5 rounded-full"
                style={{ backgroundColor: POSITIVE_COLOR }}
                aria-hidden="true"
              />
              Positivo o plano (≥ 0)
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-veil px-2.5 py-1">
              <span
                className="size-1.5 rounded-full"
                style={{ backgroundColor: NEGATIVE_COLOR }}
                aria-hidden="true"
              />
              Negativo (&lt; 0)
            </span>
          </div>
        </div>
      </div>

      {data.length === 0 ? (
        <p className="px-5 pb-7 pt-4 text-[12.5px] leading-relaxed text-dim sm:px-7">
          Aún no hay meses con operaciones para dibujar.
        </p>
      ) : (
        <div className="px-2 pb-4 pt-3 sm:px-4 sm:pb-5">
          <div role="img" aria-label={summary} className="h-[270px] w-full sm:h-[310px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart
                data={data}
                margin={{ top: 12, right: 16, left: 0, bottom: 4 }}
                barCategoryGap="26%"
              >
                <CartesianGrid stroke="var(--racha-chart-grid)" strokeDasharray="3 7" vertical={false} />

                <XAxis
                  dataKey="axisLabel"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={12}
                  interval="preserveStartEnd"
                  minTickGap={12}
                  tick={{ fill: "var(--racha-dim)", fontSize: 10, fontFamily: "var(--font-mono)" }}
                />

                <YAxis
                  width={58}
                  tickLine={false}
                  axisLine={false}
                  tickCount={5}
                  tickMargin={8}
                  tick={{ fill: "var(--racha-dim)", fontSize: 10, fontFamily: "var(--font-mono)" }}
                  tickFormatter={(value) =>
                    mode === "R"
                      ? compactRTick(Number(value))
                      : compactCurrencyTick(Number(value), currency)
                  }
                />

                <ReferenceLine y={0} stroke="var(--racha-chart-zero)" strokeDasharray="3 5" />

                <Tooltip
                  cursor={{ fill: "var(--racha-chart-cursor-fill)" }}
                  isAnimationActive={false}
                  content={(props) => (
                    <MonthlyTooltip
                      active={props.active}
                      payload={props.payload as ReadonlyArray<MonthlyTooltipEntry> | undefined}
                      currency={currency}
                    />
                  )}
                />

                <Bar
                  dataKey={mode === "USD" ? "totalUsd" : "totalR"}
                  name={mode === "USD" ? `Resultado en ${currency}` : "Resultado en R"}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={46}
                  isAnimationActive={false}
                  minPointSize={(value) => (value === 0 ? 3 : 0)}
                >
                  {data.map((datum) => (
                    <Cell
                      key={datum.key}
                      fill={valueOf(datum) >= 0 ? POSITIVE_COLOR : NEGATIVE_COLOR}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <table className="sr-only">
            <caption>
              Rendimiento mensual: resultado en R, resultado en {currency} y total de operaciones
              por mes.
            </caption>
            <thead>
              <tr>
                <th scope="col">Mes</th>
                <th scope="col">Resultado en R</th>
                <th scope="col">Resultado en {currency}</th>
                <th scope="col">Total de operaciones</th>
              </tr>
            </thead>
            <tbody>
              {data.map((datum) => (
                <tr key={datum.key}>
                  <th scope="row">{datum.label}</th>
                  <td>{formatR(datum.totalR)}</td>
                  <td>{signedCurrency(datum.totalUsd, currency)}</td>
                  <td>{datum.trades}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
