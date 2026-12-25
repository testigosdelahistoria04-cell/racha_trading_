"use client";

import { useId } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatCurrency, formatNumber } from "@/lib/format";
import type { MonteCarloFanPoint, MonteCarloResult } from "@/lib/tradingAnalytics";

type FanRow = {
  trade: number;
  p5: number;
  p50: number;
  p95: number;
  /** Ancho de la banda P5–P95 para apilarla sobre el suelo P5. */
  band: number;
  drawdownLimit: number | null;
};

function compactCurrencyTick(value: number, currency: string): string {
  const safe = Number.isFinite(value) ? value : 0;
  try {
    return new Intl.NumberFormat("es-CO", {
      style: "currency",
      currency: currency || "USD",
      currencyDisplay: "narrowSymbol",
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(safe);
  } catch {
    return `$${Math.round(safe)}`;
  }
}

type FanTooltipProps = {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: FanRow }>;
  currency: string;
  drawdownType: MonteCarloResult["drawdownType"];
  limitPct: number | null;
};

function FanTooltip({ active, payload, currency, drawdownType, limitPct }: FanTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  return (
    <div className="max-w-[230px] rounded-[14px] border border-line-strong bg-raised px-3.5 py-3 shadow-pop">
      <p className="font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-dim">
        Operación simulada
      </p>
      <p className="mt-1 font-mono text-[12px] font-semibold text-ink">#{row.trade}</p>
      <dl className="mt-2.5 space-y-1.5 text-[11px]">
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-dim">Optimista · P95</dt>
          <dd className="font-mono font-medium text-ink tabular-nums">
            {formatCurrency(row.p95, currency)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-dim">Mediana · P50</dt>
          <dd className="font-mono font-medium text-mint tabular-nums">
            {formatCurrency(row.p50, currency)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-dim">Conservador · P5</dt>
          <dd className="font-mono font-medium text-ink tabular-nums">
            {formatCurrency(row.p5, currency)}
          </dd>
        </div>
      </dl>
      {row.drawdownLimit !== null ? (
        <p className="mt-2.5 border-t border-line pt-2 text-[10px] leading-snug text-coral">
          Límite {drawdownType === "trailing" ? "trailing" : "estático"}
          {limitPct !== null ? ` (${formatNumber(limitPct, 2)} %)` : ""}:{" "}
          <span className="font-mono">{formatCurrency(row.drawdownLimit, currency)}</span>
        </p>
      ) : null}
    </div>
  );
}

/**
 * Abanico de proyección del Montecarlo: capital final P5, mediana P50 y P95
 * por número de operación simulada, más la línea roja punteada del límite de
 * drawdown total de la cuenta. Solo usa variables --racha-* para adaptarse a
 * Día y Noche.
 */
export function MonteCarloFanChart({ result }: { result: MonteCarloResult }) {
  const rawId = useId();
  const bandId = `mc-fan-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const rows: FanRow[] = result.fan.map((point: MonteCarloFanPoint) => ({
    trade: point.trade,
    p5: point.p5,
    p50: point.p50,
    p95: point.p95,
    band: Math.max(0, point.p95 - point.p5),
    drawdownLimit: point.drawdownLimit,
  }));

  let yDomain: [number, number] = [0, result.capitalBase * 1.2];
  if (rows.length > 0) {
    const candidates: number[] = [];
    for (const row of rows) {
      candidates.push(row.p5, row.p95, row.p50);
      if (row.drawdownLimit !== null) candidates.push(row.drawdownLimit);
    }
    candidates.push(result.capitalBase);
    const min = Math.min(...candidates);
    const max = Math.max(...candidates);
    const span = Math.max(max - min, Math.abs(max) * 0.04, 1);
    yDomain = [Math.max(0, min - span * 0.1), max + span * 0.12];
  }

  const last = rows[rows.length - 1];
  const hasLimitLine = result.hasDrawdownLimit;
  const limitPct = result.drawdownLimitPct;

  const summary = `Abanico de proyección a ${result.horizon} operaciones con ${result.simulations} simulaciones. Capital base ${formatCurrency(
    result.capitalBase,
    result.currency,
  )}. Mediana final ${formatCurrency(result.finalEquityPercentiles.p50, result.currency)}; escenario conservador P5 ${formatCurrency(
    result.finalEquityPercentiles.p5,
    result.currency,
  )}; optimista P95 ${formatCurrency(result.finalEquityPercentiles.p95, result.currency)}.${
    hasLimitLine && limitPct !== null
      ? ` Línea roja punteada: límite de drawdown total ${result.drawdownType === "trailing" ? "trailing" : "estático"} del ${formatNumber(limitPct, 2)} %.`
      : ""
  }`;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-1 pb-1 text-[10.5px] text-dim">
        <span className="inline-flex items-center gap-2">
          <span className="inline-block h-[2px] w-5 rounded-full bg-mint" aria-hidden="true" />
          Mediana P50
        </span>
        <span className="inline-flex items-center gap-2">
          <span
            className="inline-block w-5 border-t border-dashed border-mint/60"
            aria-hidden="true"
          />
          P95 / P5
        </span>
        {hasLimitLine ? (
          <span className="inline-flex items-center gap-2 text-coral">
            <span
              className="inline-block w-5 border-t border-dashed border-coral"
              aria-hidden="true"
            />
            Límite de drawdown total
            {limitPct !== null ? ` (${formatNumber(limitPct, limitPct % 1 === 0 ? 0 : 2)} %)` : ""}
            {` · ${result.drawdownType === "trailing" ? "trailing" : "estático"}`}
          </span>
        ) : (
          <span className="text-faint">Sin límite total: la ruina se mide como equity ≤ 0</span>
        )}
      </div>

      <div role="img" aria-label={summary} className="h-[300px] w-full sm:h-[360px]">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <ComposedChart data={rows} margin={{ top: 16, right: 18, left: 2, bottom: 4 }}>
            <defs>
              <linearGradient id={bandId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--racha-mint)" stopOpacity={0.24} />
                <stop offset="100%" stopColor="var(--racha-mint)" stopOpacity={0.07} />
              </linearGradient>
            </defs>

            <CartesianGrid
              stroke="var(--racha-chart-grid)"
              strokeDasharray="3 7"
              vertical={false}
            />

            <XAxis
              dataKey="trade"
              type="number"
              domain={[0, result.horizon]}
              tickCount={5}
              tickLine={false}
              axisLine={false}
              tickMargin={12}
              tick={{ fill: "var(--racha-dim)", fontSize: 10, fontFamily: "var(--font-mono)" }}
              tickFormatter={(value) => `#${Number(value)}`}
            />

            <YAxis
              width={68}
              domain={yDomain}
              allowDataOverflow
              niceTicks="none"
              tickLine={false}
              axisLine={false}
              tickCount={5}
              tickMargin={8}
              tick={{ fill: "var(--racha-dim)", fontSize: 10, fontFamily: "var(--font-mono)" }}
              tickFormatter={(value) => compactCurrencyTick(Number(value), result.currency)}
            />

            {/* Banda P5–P95: se apila el ancho sobre el suelo P5. */}
            <Area
              type="monotone"
              dataKey="p5"
              stackId="fan"
              stroke="none"
              fill="none"
              fillOpacity={0}
              isAnimationActive={false}
              activeDot={false}
              tooltipType="none"
            />
            <Area
              type="monotone"
              dataKey="band"
              stackId="fan"
              stroke="none"
              fill={`url(#${bandId})`}
              isAnimationActive={false}
              activeDot={false}
              tooltipType="none"
            />

            <Line
              type="monotone"
              dataKey="p95"
              name="P95"
              stroke="var(--racha-mint)"
              strokeOpacity={0.55}
              strokeWidth={1.3}
              strokeDasharray="4 4"
              dot={false}
              activeDot={false}
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="p5"
              name="P5"
              stroke="var(--racha-mint)"
              strokeOpacity={0.55}
              strokeWidth={1.3}
              strokeDasharray="4 4"
              dot={false}
              activeDot={false}
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="p50"
              name="Mediana P50"
              stroke="var(--racha-mint)"
              strokeWidth={2.4}
              dot={false}
              activeDot={{
                r: 4.5,
                fill: "var(--racha-surface)",
                stroke: "var(--racha-mint)",
                strokeWidth: 2.2,
              }}
              isAnimationActive={false}
            />
            {hasLimitLine ? (
              <Line
                type="monotone"
                dataKey="drawdownLimit"
                name="Límite de drawdown"
                stroke="var(--racha-coral)"
                strokeWidth={1.7}
                strokeDasharray="6 5"
                dot={false}
                activeDot={false}
                isAnimationActive={false}
                connectNulls={false}
              />
            ) : null}

            <Tooltip
              cursor={{ stroke: "var(--racha-chart-cursor)", strokeWidth: 1, strokeDasharray: "3 4" }}
              isAnimationActive={false}
              wrapperStyle={{ outline: "none", zIndex: 20 }}
              content={
                <FanTooltip
                  currency={result.currency}
                  drawdownType={result.drawdownType}
                  limitPct={limitPct}
                />
              }
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <p className="px-1 pt-1 text-[10.5px] leading-relaxed text-dim">
        Eje X: operaciones simuladas (#0 = capital base). La banda cubre el 90 % central de las{" "}
        {formatNumber(result.simulations, 0)} trayectorias (P5–P95).
        {last
          ? ` Mediana final: ${formatCurrency(last.p50, result.currency)}.`
          : ""}
        {hasLimitLine && limitPct !== null
          ? ` La línea roja es el umbral de violación del límite total ${result.drawdownType === "trailing" ? "trailing (sube con cada máximo)" : "estático (fijo sobre capital base)"}; se muestra su mediana cuando es dinámico.`
          : ""}
      </p>
    </div>
  );
}
