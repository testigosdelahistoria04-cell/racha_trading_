"use client";

import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn, formatDateLong, formatDateShort, formatNumber, formatR, formatRR } from "@/lib/format";
import type { OverlayEquityPoint, SystemComparisonSide } from "@/lib/tradingAnalytics";

const DASH = "—";

type OverlayTooltipEntry = { payload?: unknown };

function compactRTick(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const decimals = Math.abs(safe) >= 10 ? 1 : 2;
  const text = formatNumber(safe, decimals).replace("-", "\u2212");
  return `${safe > 0 ? "+" : ""}${text}R`;
}

function opsLabel(count: number): string {
  return `${count} ${count === 1 ? "op" : "ops"}`;
}

function TooltipSide({
  side,
  tone,
  dotClass,
  name,
  cumulativeR,
  dailyR,
  trades,
}: {
  side: "A" | "B";
  tone: string;
  dotClass: string;
  name: string;
  cumulativeR: number;
  dailyR: number;
  trades: number;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-5">
        <dt className="flex min-w-0 items-center gap-2 text-[11px] font-semibold text-ink">
          <span className={cn("size-1.5 shrink-0 rounded-full", dotClass)} aria-hidden="true" />
          <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-dim">Sistema {side}</span>
          <span className="truncate">{name}</span>
        </dt>
        <dd className={cn("shrink-0 font-mono text-[13px] font-semibold tabular-nums", tone)}>
          {formatR(cumulativeR)}
        </dd>
      </div>
      <p className="mt-0.5 pl-3.5 text-[10px] leading-snug text-dim">
        {trades === 0
          ? "Sin operaciones ese día · acumulado se mantiene"
          : `${formatR(dailyR)} ese día · ${opsLabel(trades)}`}
      </p>
    </div>
  );
}

function OverlayTooltip({
  active,
  payload,
  systemA,
  systemB,
}: {
  active?: boolean;
  payload?: ReadonlyArray<OverlayTooltipEntry>;
  systemA: SystemComparisonSide;
  systemB: SystemComparisonSide;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const datum = payload[0]?.payload as OverlayEquityPoint | undefined;
  if (!datum) return null;

  return (
    <div className="min-w-[232px] max-w-[290px] rounded-2xl border border-line-strong bg-raised px-4 py-3 shadow-pop">
      <p className="font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-dim">
        {formatDateLong(datum.date)}
      </p>
      <dl className="mt-2.5 space-y-2.5">
        <TooltipSide
          side="A"
          tone="text-mint"
          dotClass="bg-mint"
          name={systemA.nombre}
          cumulativeR={datum.cumulativeA}
          dailyR={datum.dailyA}
          trades={datum.tradesA}
        />
        <TooltipSide
          side="B"
          tone="text-sky"
          dotClass="bg-sky"
          name={systemB.nombre}
          cumulativeR={datum.cumulativeB}
          dailyR={datum.dailyB}
          trades={datum.tradesB}
        />
      </dl>
      <div className="mt-3 flex items-center justify-between gap-4 border-t border-line pt-2 text-[10px]">
        <span className="text-dim">Ventaja A − B</span>
        <span
          className={cn(
            "font-mono font-semibold tabular-nums",
            datum.advantageR > 0 ? "text-ink" : "text-mist",
          )}
        >
          {formatR(datum.advantageR)}
        </span>
      </div>
    </div>
  );
}

function LegendCard({
  side,
  system,
  latestR,
}: {
  side: "A" | "B";
  system: SystemComparisonSide;
  latestR: number | null;
}) {
  const isA = side === "A";
  return (
    <div className="flex min-w-0 flex-1 basis-[230px] items-center justify-between gap-3 rounded-xl border border-line bg-veil-soft px-3 py-2">
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className={cn("h-0.5 w-5 shrink-0 rounded-full", isA ? "bg-mint" : "bg-sky")}
          aria-hidden="true"
        />
        <div className="min-w-0">
          <p className="flex items-center gap-1.5">
            <span
              className={cn(
                "font-mono text-[9px] font-semibold uppercase tracking-[0.12em]",
                isA ? "text-mint" : "text-sky",
              )}
            >
              Sistema {side}
            </span>
            <span className="truncate text-[11px] font-semibold text-ink" title={system.nombre}>
              {system.nombre}
            </span>
          </p>
          <p className="mt-0.5 truncate font-mono text-[9.5px] text-dim">
            {system.rrObjetivo !== null ? `Objetivo ${formatRR(system.rrObjetivo)}` : "R:R sin definir"}
          </p>
        </div>
      </div>
      <span
        className={cn(
          "shrink-0 font-mono text-[12px] font-semibold tabular-nums",
          isA ? "text-mint" : "text-sky",
        )}
      >
        {latestR === null ? DASH : formatR(latestR)}
      </span>
    </div>
  );
}

export function SystemComparisonChart({
  curve,
  systemA,
  systemB,
}: {
  curve: OverlayEquityPoint[];
  systemA: SystemComparisonSide;
  systemB: SystemComparisonSide;
}) {
  const hasCurve = curve.length > 0;
  const latest = hasCurve ? curve[curve.length - 1] : null;

  let min = 0;
  let max = 0;
  for (const point of curve) {
    min = Math.min(min, point.cumulativeA, point.cumulativeB);
    max = Math.max(max, point.cumulativeA, point.cumulativeB);
  }
  const span = Math.max(max - min, Math.abs(max) * 0.02, 1);
  const yDomain: [number, number] = [min - span * 0.1, max + span * 0.14];

  const summary = hasCurve
    ? `Curva de capital superpuesta en R por fecha operativa. ${systemA.nombre} termina en ${formatR(
        latest?.cumulativeA ?? 0,
      )} y ${systemB.nombre} en ${formatR(latest?.cumulativeB ?? 0)}, sobre ${curve.length} ${
        curve.length === 1 ? "fecha operativa" : "fechas operativas"
      }.`
    : "Curva de capital superpuesta. Aún no hay operaciones para dibujar la curva con estos filtros.";

  return (
    <section className="surface-card overflow-hidden" aria-labelledby="comparison-curve-title">
      <div className="flex flex-col gap-4 px-5 pb-2 pt-5 sm:px-7 sm:pt-7">
        <div>
          <p className="eyebrow text-mint">Curva de capital superpuesta</p>
          <h2
            id="comparison-curve-title"
            className="mt-2 text-[19px] font-semibold tracking-[-0.03em] text-ink sm:text-[22px]"
          >
            R acumulado en el tiempo
          </h2>
          <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-mist">
            Mismo eje, mismas fechas operativas. Cada línea avanza cuando su sistema opera; en los
            días sin operaciones su acumulado se mantiene.
          </p>
        </div>

        <div className="flex flex-wrap items-stretch gap-2">
          <LegendCard side="A" system={systemA} latestR={latest?.cumulativeA ?? null} />
          <LegendCard side="B" system={systemB} latestR={latest?.cumulativeB ?? null} />
        </div>
      </div>

      {hasCurve ? (
        <div className="px-1 pb-3 pt-3 sm:px-3 sm:pb-5">
          <div role="img" aria-label={summary} className="h-[300px] w-full sm:h-[360px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <LineChart data={curve} margin={{ top: 10, right: 18, left: 2, bottom: 6 }}>
                <CartesianGrid
                  stroke="var(--racha-chart-grid)"
                  strokeDasharray="3 7"
                  vertical={false}
                />

                <XAxis
                  dataKey="date"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={13}
                  minTickGap={30}
                  tickFormatter={(value) => formatDateShort(String(value))}
                  tick={{ fill: "var(--racha-dim)", fontSize: 10, fontFamily: "var(--font-mono)" }}
                />

                <YAxis
                  width={64}
                  domain={yDomain}
                  tickLine={false}
                  axisLine={false}
                  tickCount={5}
                  tickMargin={8}
                  tick={{ fill: "var(--racha-dim)", fontSize: 10, fontFamily: "var(--font-mono)" }}
                  tickFormatter={(value) => compactRTick(Number(value))}
                />

                <ReferenceLine y={0} stroke="var(--racha-chart-zero)" strokeDasharray="3 5" />

                <Tooltip
                  cursor={{
                    stroke: "var(--racha-chart-cursor)",
                    strokeWidth: 1,
                    strokeDasharray: "3 4",
                  }}
                  isAnimationActive={false}
                  content={(props) => (
                    <OverlayTooltip
                      active={props.active}
                      payload={props.payload as ReadonlyArray<OverlayTooltipEntry> | undefined}
                      systemA={systemA}
                      systemB={systemB}
                    />
                  )}
                />

                <Line
                  type="monotone"
                  dataKey="cumulativeA"
                  name={`Sistema A · ${systemA.nombre}`}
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
                <Line
                  type="monotone"
                  dataKey="cumulativeB"
                  name={`Sistema B · ${systemB.nombre}`}
                  stroke="var(--racha-sky)"
                  strokeWidth={2.4}
                  dot={false}
                  activeDot={{
                    r: 4.5,
                    fill: "var(--racha-surface)",
                    stroke: "var(--racha-sky)",
                    strokeWidth: 2.2,
                  }}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <p className="px-4 pb-1 text-[10.5px] leading-relaxed text-dim">
            {curve.length} {curve.length === 1 ? "fecha operativa" : "fechas operativas"} · serie
            unificada de ambos sistemas · el acumulado se expresa en R (suma de resultado_r).
          </p>

          <table className="sr-only">
            <caption>
              Curva de capital superpuesta por fecha operativa: R acumulado de {systemA.nombre} y{" "}
              {systemB.nombre}.
            </caption>
            <thead>
              <tr>
                <th scope="col">Fecha</th>
                <th scope="col">R acumulado Sistema A</th>
                <th scope="col">R acumulado Sistema B</th>
                <th scope="col">Ventaja A − B</th>
              </tr>
            </thead>
            <tbody>
              {curve.map((point) => (
                <tr key={point.date}>
                  <th scope="row">{point.date}</th>
                  <td>{formatR(point.cumulativeA)}</td>
                  <td>{formatR(point.cumulativeB)}</td>
                  <td>{formatR(point.advantageR)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex items-center justify-center px-6 pb-9 pt-5 text-center">
          <p className="max-w-sm text-[13px] leading-relaxed text-mist">
            No hay operaciones para dibujar la curva con estos filtros.
          </p>
        </div>
      )}
    </section>
  );
}
