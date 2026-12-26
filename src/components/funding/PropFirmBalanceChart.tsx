"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartLine } from "lucide-react";
import {
  cn,
  formatCurrency,
  formatDateLong,
  formatDateShort,
  formatPercent,
} from "@/lib/format";
import type {
  PropFirmConfig,
  PropFirmSimulation,
  PropFirmTimelineEvent,
  PropFirmTimelinePoint,
  PropFirmTimelineStage,
} from "@/lib/propFirmSimulator";

type Scope = "completa" | "evaluacion";

const SCOPE_OPTIONS: ReadonlyArray<{
  value: Scope;
  label: string;
  sublabel: string;
  ariaLabel: string;
}> = [
  {
    value: "completa",
    label: "Evolución completa",
    sublabel: "Fases + Fondeada",
    ariaLabel: "Evolución completa hasta hoy: Fases más Fondeada",
  },
  {
    value: "evaluacion",
    label: "Solo evaluación",
    sublabel: "Fases 1 y 2",
    ariaLabel: "Solo etapas de Evaluación: Fases 1 y 2",
  },
];

const PALETTE = {
  balance: "var(--racha-mint)",
  capital: "var(--racha-dim)",
  floor: "var(--racha-coral)",
  target1: "var(--racha-mint)",
  target2: "var(--racha-sky)",
  payout: "var(--racha-gold)",
  burn: "var(--racha-coral)",
} as const;

const STAGE_LABEL: Record<PropFirmTimelineStage, string> = {
  "fase-1": "Fase 1",
  "fase-2": "Fase 2",
  fondeada: "Fondeada",
  quemada: "Quemada",
};

const STAGE_BADGE: Record<PropFirmTimelineStage, string> = {
  "fase-1": "border-mint/30 bg-mint/[0.08] text-mint",
  "fase-2": "border-sky/30 bg-sky/[0.08] text-sky",
  fondeada: "border-gold/30 bg-gold/[0.08] text-gold",
  quemada: "border-coral/30 bg-coral/[0.08] text-coral",
};

type TargetLine = {
  key: string;
  y: number;
  label: string;
  detail: string;
  color: string;
  swatchClass: string;
};

type MilestoneKind = "fase-1" | "fase-2" | "payout" | "quema";

const MILESTONE_LEGEND: ReadonlyArray<{
  kind: MilestoneKind;
  label: string;
  dotClass: string;
}> = [
  { kind: "fase-1", label: "Fase 1 aprobada", dotClass: "bg-mint" },
  { kind: "fase-2", label: "Fase 2 aprobada", dotClass: "bg-sky" },
  { kind: "payout", label: "Retiro (payout)", dotClass: "bg-gold" },
  { kind: "quema", label: "Cuenta quemada", dotClass: "bg-coral" },
];

type HoverState = {
  index: number;
  x: number;
  y: number;
  hostWidth: number;
  hostHeight: number;
};

const usd = (value: number): string => formatCurrency(value, "USD");

// Geometría fija de la gráfica: el eje Y ocupa 62 px y hay 10 px de margen
// derecho. Se usan también para convertir un toque en índice de día.
const Y_AXIS_WIDTH = 62;
const CHART_RIGHT_MARGIN = 10;

function pointsLabel(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return formatPercent(value, { decimals: Number.isInteger(value) ? 0 : 2 });
}

function compactCurrencyTick(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  try {
    return new Intl.NumberFormat("es-CO", {
      style: "currency",
      currency: "USD",
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(safe);
  } catch {
    return `$${Math.round(safe).toLocaleString("es-CO")}`;
  }
}

function buildTargetLines(config: PropFirmConfig): TargetLine[] {
  const capital = config.capital;
  if (!Number.isFinite(capital) || capital <= 0) return [];
  const lines: TargetLine[] = [];

  if (config.phases >= 1 && Number.isFinite(config.phase1TargetPct)) {
    lines.push({
      key: "fase-1",
      y: capital * (1 + config.phase1TargetPct / 100),
      label: "Objetivo F1",
      detail: `+${pointsLabel(config.phase1TargetPct)}`,
      color: PALETTE.target1,
      swatchClass: "border-mint",
    });
  }

  if (config.phases === 2 && Number.isFinite(config.phase2TargetPct)) {
    const y = capital * (1 + config.phase2TargetPct / 100);
    const existing = lines.find((line) => Math.abs(line.y - y) < 0.005);
    if (existing) {
      existing.label = "Objetivo F1 / F2";
    } else {
      lines.push({
        key: "fase-2",
        y,
        label: "Objetivo F2",
        detail: `+${pointsLabel(config.phase2TargetPct)}`,
        color: PALETTE.target2,
        swatchClass: "border-sky",
      });
    }
  }

  return lines;
}

function milestoneKind(point: PropFirmTimelinePoint): MilestoneKind | null {
  if (point.events.some((event) => event.type === "quema")) return "quema";
  const approval = point.events.find((event) => event.type === "fase-aprobada");
  if (approval && approval.type === "fase-aprobada") {
    return approval.phase === 2 ? "fase-2" : "fase-1";
  }
  if (point.events.some((event) => event.type === "payout")) return "payout";
  return null;
}

/**
 * Punto de la curva. Solo se dibuja en días con hito: aprobación de Fase 1
 * (verde), de Fase 2 (azul), retiro (dorado) o quema (coral). El resto de días
 * mantienen la línea sin ruido visual.
 */
function MilestoneDot(props: {
  cx?: number;
  cy?: number;
  payload?: PropFirmTimelinePoint;
}): ReactNode {
  const { cx, cy, payload } = props;
  if (typeof cx !== "number" || typeof cy !== "number" || !payload) return <g />;
  const kind = milestoneKind(payload);
  if (!kind) return <g />;

  if (kind === "payout") {
    return (
      <circle
        cx={cx}
        cy={cy}
        r={3.4}
        fill={PALETTE.payout}
        stroke="var(--racha-surface)"
        strokeWidth={1.2}
      />
    );
  }

  const color =
    kind === "fase-1"
      ? "var(--racha-mint)"
      : kind === "fase-2"
        ? "var(--racha-sky)"
        : "var(--racha-coral)";
  return (
    <g>
      <circle cx={cx} cy={cy} r={8} fill={color} fillOpacity={0.18} />
      <circle cx={cx} cy={cy} r={4.2} fill={color} stroke="var(--racha-surface)" strokeWidth={1.6} />
    </g>
  );
}

function TooltipEvent({ event }: { event: PropFirmTimelineEvent }) {
  if (event.type === "fase-aprobada") {
    const isSecond = event.phase === 2;
    return (
      <div className="flex items-start gap-2">
        <span
          className={cn("mt-[4px] size-1.5 shrink-0 rounded-full", isSecond ? "bg-sky" : "bg-mint")}
          aria-hidden="true"
        />
        <p className="text-[10px] leading-snug text-ink">
          <span className="font-semibold">Fase {event.phase} aprobada</span>
          {isSecond ? <span className="text-dim"> · pasas a cuenta fondeada</span> : null}
        </p>
      </div>
    );
  }

  if (event.type === "payout") {
    const extras = [`Bruto ${usd(event.grossProfit)}`, `tu parte ${usd(event.traderShare)}`];
    if (event.refund > 0) extras.push(`fee ${usd(event.refund)}`);
    return (
      <div className="flex items-start gap-2">
        <span className="mt-[4px] size-1.5 shrink-0 rounded-full bg-gold" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-[10px] leading-snug text-ink">
            <span className="font-semibold">Retiro #{event.payoutNumber}</span> · {usd(event.total)}{" "}
            netos
          </p>
          <p className="mt-0.5 text-[9px] leading-snug text-dim">{extras.join(" · ")}</p>
        </div>
      </div>
    );
  }

  const limits =
    event.limitTypes.length === 2
      ? "DD diario y total"
      : event.limitTypes.includes("diaria")
        ? "DD diario"
        : "DD total";
  return (
    <div className="flex items-start gap-2">
      <span className="mt-[4px] size-1.5 shrink-0 rounded-full bg-coral" aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-[10px] leading-snug text-ink">
          <span className="font-semibold">Cuenta quemada</span> · {limits}
        </p>
        <p className="mt-0.5 text-[9px] leading-snug text-dim">Activo: {event.assetLabel}</p>
      </div>
    </div>
  );
}

function BalanceTooltip({ point }: { point: PropFirmTimelinePoint }) {
  return (
    <div className="w-[232px] max-w-[calc(100vw-3rem)] rounded-2xl border border-line-strong bg-raised px-3.5 py-3 shadow-pop">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-semibold leading-snug tracking-[-0.01em] text-ink">
          {formatDateLong(point.date)}
        </p>
        <span
          className={cn(
            "shrink-0 rounded-full border px-2 py-0.5 font-mono text-[7.5px] font-medium uppercase tracking-[0.08em]",
            STAGE_BADGE[point.stage],
          )}
        >
          {STAGE_LABEL[point.stage]}
        </span>
      </div>

      <p className="mt-2 font-mono text-[20px] font-semibold leading-none tracking-[-0.04em] tabular-nums text-ink">
        {usd(point.balance)}
      </p>
      <p className="mt-1 text-[8.5px] font-medium uppercase tracking-[0.1em] text-dim">
        Balance de cierre
      </p>

      <dl className="mt-2.5 grid grid-cols-2 gap-2 border-t border-line pt-2.5">
        <div>
          <dt className="text-[9px] uppercase tracking-[0.06em] text-dim">DD diario</dt>
          <dd className="mt-0.5 font-mono text-[12px] font-semibold tabular-nums text-ink">
            {formatPercent(point.dailyDrawdownPct)}
          </dd>
        </div>
        <div>
          <dt className="text-[9px] uppercase tracking-[0.06em] text-dim">DD total</dt>
          <dd className="mt-0.5 font-mono text-[12px] font-semibold tabular-nums text-ink">
            {formatPercent(point.totalDrawdownPct)}
          </dd>
        </div>
      </dl>

      <div className="mt-2.5 space-y-1.5 border-t border-line pt-2.5">
        {point.events.length === 0 ? (
          <p className="text-[10px] leading-snug text-dim">
            Sin evento clave · {point.tradesCount} {point.tradesCount === 1 ? "operación" : "operaciones"}
          </p>
        ) : (
          point.events.map((event, index) => (
            <TooltipEvent key={`${event.type}-${index}`} event={event} />
          ))
        )}
      </div>
    </div>
  );
}

/**
 * Curva interactiva del balance diario de la simulación de fondeo. Debajo de
 * la línea de tiempo de aprobación: líneas de referencia de capital, objetivos
 * y límite de DD total; hitos de aprobación, retiros y quema; tooltip con
 * fecha, balance, drawdowns y evento; y conmutador evaluación / completa.
 */
export function PropFirmBalanceChart({
  config,
  simulation,
}: {
  config: PropFirmConfig;
  simulation: PropFirmSimulation;
}) {
  const [scope, setScope] = useState<Scope>("completa");
  const [hover, setHover] = useState<HoverState | null>(null);
  const chartHostRef = useRef<HTMLDivElement>(null);
  const rawId = useId();
  const gradientId = `fondeo-balance-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const timeline = simulation.timeline;
  const hasEvaluation = useMemo(
    () => timeline.some((point) => point.evaluation),
    [timeline],
  );
  const effectiveScope: Scope =
    scope === "evaluacion" && hasEvaluation ? "evaluacion" : "completa";
  const data = useMemo(
    () =>
      effectiveScope === "evaluacion"
        ? timeline.filter((point) => point.evaluation)
        : timeline,
    [timeline, effectiveScope],
  );
  const targetLines = useMemo(() => buildTargetLines(config), [config]);
  const milestoneIndexes = useMemo(() => {
    const indexes: number[] = [];
    data.forEach((point, index) => {
      if (milestoneKind(point)) indexes.push(index);
    });
    return indexes;
  }, [data]);

  // Al cambiar de tramo o de simulación el índice activo deja de ser válido.
  useEffect(() => {
    setHover(null);
  }, [timeline, effectiveScope]);

  const yDomain = useMemo<[number, number]>(() => {
    if (data.length === 0) return [0, 1];
    const values = [
      config.capital,
      ...targetLines.map((line) => line.y),
      ...data.flatMap((point) => [point.balance, point.totalLossFloor]),
    ].filter((value) => Number.isFinite(value));
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = Math.max(max - min, Math.abs(max) * 0.02, 1);
    return [Math.max(0, min - span * 0.1), max + span * 0.12];
  }, [data, targetLines, config.capital]);

  if (timeline.length === 0) return null;

  const capital = config.capital;
  const initialFloor = capital * (1 - config.maxTotalLossPct / 100);
  const floorLabel =
    config.totalDdType === "trailing"
      ? `Límite DD total trailing (−${pointsLabel(config.maxTotalLossPct)} sobre el máximo)`
      : `Límite DD total · ${usd(initialFloor)} (−${pointsLabel(config.maxTotalLossPct)})`;
  const milestoneKinds = new Set(
    data.map(milestoneKind).filter((kind): kind is MilestoneKind => kind !== null),
  );
  const milestoneLegend = MILESTONE_LEGEND.filter((item) => milestoneKinds.has(item.kind));

  const first = data[0];
  const last = data[data.length - 1];
  const summary =
    data.length === 0
      ? "Curva de balance diario sin días en este tramo."
      : `Curva de balance diario (${effectiveScope === "evaluacion" ? "solo etapas de evaluación" : "evolución completa: fases y fondeada"}): ${data.length} ${
          data.length === 1 ? "día operativo" : "días operativos"
        }, primer cierre ${usd(first.balance)} y último cierre ${usd(last.balance)}. Líneas de referencia: capital inicial ${usd(capital)}${
          targetLines.length > 0
            ? `; ${targetLines.map((line) => `${line.label} ${usd(line.y)}`).join("; ")}`
            : ""
        }; límite de drawdown total ${pointsLabel(config.maxTotalLossPct)}.`;

  // Recharts elige el punto más cercano por índice, pero con ~700 días en
  // unos pocos cientos de píxeles el redondeo puede caer en el día contiguo.
  // Si el puntero está cerca de un hito, fijamos el tooltip a ese hito para
  // que al pasar o tocar el punto se lea su fecha, balance y evento exactos.
  // Con pocos días cada punto ocupa muchos píxeles y el índice de Recharts ya
  // es exacto; no conviene robar el hover al día vecino. El snap solo actúa
  // cuando los puntos están muy comprimidos (>150 días en la vista).
  const snapThreshold = data.length >= 450 ? 3 : data.length >= 150 ? 1 : 0;

  function handlePointer(
    index: number | string | null | undefined,
    clientX: number,
    clientY: number,
  ) {
    if (index === undefined || index === null) return;
    const numeric = typeof index === "number" ? index : Number(index);
    if (!Number.isFinite(numeric)) return;
    const host = chartHostRef.current;
    if (!host || data.length === 0) return;

    const rect = host.getBoundingClientRect();
    const rounded = Math.min(data.length - 1, Math.max(0, Math.round(numeric)));
    let nearest = rounded;
    let bestDistance = Infinity;
    for (const milestoneIndex of milestoneIndexes) {
      const distance = Math.abs(milestoneIndex - numeric);
      if (distance < bestDistance) {
        bestDistance = distance;
        nearest = milestoneIndex;
      }
    }
    const snapped = bestDistance <= snapThreshold ? nearest : rounded;
    setHover({
      index: snapped,
      x: clientX - rect.left,
      y: clientY - rect.top,
      hostWidth: rect.width,
      hostHeight: rect.height,
    });
  }

  /**
   * Recharts actualiza su índice activo en `touchmove` de forma diferida, así
   * que para el toque calculamos el índice directamente con la geometría del
   * SVG. Después `handlePointer` lo fija al hito más cercano.
   */
  function indexFromClientX(clientX: number): number | null {
    const host = chartHostRef.current;
    const svg = host?.querySelector<SVGSVGElement>("svg.recharts-surface");
    if (!host || !svg || data.length === 0) return null;
    const rect = svg.getBoundingClientRect();
    const plotLeft = rect.left + Y_AXIS_WIDTH;
    const plotRight = rect.right - CHART_RIGHT_MARGIN;
    if (plotRight <= plotLeft) return null;
    const ratio = Math.min(1, Math.max(0, (clientX - plotLeft) / (plotRight - plotLeft)));
    return Math.round(ratio * (data.length - 1));
  }

  const hoverPoint = hover ? (data[hover.index] ?? null) : null;
  const TOOLTIP_WIDTH = 232;
  let tooltipLeft = 4;
  let tooltipTop = 4;
  if (hover) {
    tooltipLeft = hover.x + 14;
    if (tooltipLeft + TOOLTIP_WIDTH > hover.hostWidth - 4) {
      tooltipLeft = hover.x - TOOLTIP_WIDTH - 14;
    }
    tooltipLeft = Math.max(4, Math.min(hover.hostWidth - TOOLTIP_WIDTH - 4, tooltipLeft));
    tooltipTop = Math.max(
      4,
      Math.min(hover.y - 96, hover.hostHeight - 232),
    );
  }

  return (
    <section className="surface-card min-w-0 p-4 sm:p-6" aria-labelledby="fondeo-chart-title">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-[11px] border border-mint/15 bg-mint/[0.05] text-mint">
            <ChartLine className="size-4" strokeWidth={1.85} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="eyebrow text-mint">Curva de balance</p>
            <h2
              id="fondeo-chart-title"
              className="mt-1 text-[18px] font-semibold tracking-[-0.03em] text-ink sm:text-[20px]"
            >
              Evolución de la cuenta
            </h2>
            <p className="mt-1 text-[10.5px] leading-snug text-dim">
              Balance de cierre de cada día operativo. Pasa el cursor o toca la curva para ver
              fecha, drawdowns y evento.
            </p>
          </div>
        </div>

        <div
          role="group"
          aria-label="Tramo de la evolución de la cuenta"
          className="grid w-full shrink-0 grid-cols-2 gap-1 rounded-[16px] border border-line bg-inset p-1 sm:w-auto"
        >
          {SCOPE_OPTIONS.map((option) => {
            const active = effectiveScope === option.value;
            const disabled = option.value === "evaluacion" && !hasEvaluation;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                aria-label={option.ariaLabel}
                disabled={disabled}
                title={
                  disabled
                    ? "Este challenge es directo a fondeada: no hay etapas de evaluación."
                    : undefined
                }
                onClick={() => setScope(option.value)}
                className={cn(
                  "min-h-[42px] rounded-[12px] border px-2.5 py-1.5 text-left transition-colors duration-150",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                  active
                    ? "border-mint/30 bg-mint/[0.085] text-ink"
                    : "border-transparent text-dim hover:text-ink",
                  disabled && "cursor-not-allowed opacity-40",
                )}
              >
                <span className="block text-[10px] font-semibold leading-tight">
                  {option.label}
                </span>
                <span
                  className={cn(
                    "mt-0.5 block font-mono text-[8px] font-medium uppercase tracking-[0.05em]",
                    active ? "text-mint" : "text-dim",
                  )}
                >
                  {option.sublabel}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {data.length === 0 ? (
        <div className="surface-inset mt-4 px-4 py-8 text-center text-[11.5px] leading-relaxed text-dim">
          No hay días operativos que mostrar en este tramo.
        </div>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[9.5px] leading-snug text-dim">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-0 w-4 border-t-2 border-mint" aria-hidden="true" />
              Balance de cierre
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-0 w-4 border-t border-dashed border-dim"
                aria-hidden="true"
              />
              Capital inicial · {usd(capital)}
            </span>
            {targetLines.map((line) => (
              <span key={line.key} className="inline-flex items-center gap-1.5">
                <span
                  className={cn(
                    "inline-block h-0 w-4 border-t border-dashed",
                    line.swatchClass,
                  )}
                  aria-hidden="true"
                />
                {line.label} · {usd(line.y)} ({line.detail})
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-0 w-4 border-t border-dashed border-coral"
                aria-hidden="true"
              />
              {floorLabel}
            </span>
          </div>

          <div
            ref={chartHostRef}
            className="relative mt-1 h-[286px] min-w-0 w-full sm:h-[334px]"
          >
            <div role="img" aria-label={summary} className="h-full w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <ComposedChart
                  data={data}
                  margin={{ top: 16, right: CHART_RIGHT_MARGIN, left: 0, bottom: 4 }}
                  onMouseMove={(state, event) => {
                    if (!state.isTooltipActive) {
                      setHover(null);
                      return;
                    }
                    handlePointer(state.activeTooltipIndex, event.clientX, event.clientY);
                  }}
                  onMouseLeave={() => setHover(null)}
                  onTouchStart={(_state, event) => {
                    const touch = event.touches[0] ?? event.changedTouches[0];
                    if (!touch) return;
                    const index = indexFromClientX(touch.clientX);
                    if (index !== null) handlePointer(index, touch.clientX, touch.clientY);
                  }}
                  onTouchMove={(_state, event) => {
                    const touch = event.touches[0] ?? event.changedTouches[0];
                    if (!touch) return;
                    const index = indexFromClientX(touch.clientX);
                    if (index !== null) handlePointer(index, touch.clientX, touch.clientY);
                  }}
                >
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={PALETTE.balance} stopOpacity={0.24} />
                    <stop offset="82%" stopColor={PALETTE.balance} stopOpacity={0} />
                  </linearGradient>
                </defs>

                <CartesianGrid
                  stroke="var(--racha-chart-grid)"
                  strokeDasharray="3 7"
                  vertical={false}
                />

                <XAxis
                  dataKey="date"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={11}
                  interval="preserveStartEnd"
                  minTickGap={28}
                  tickFormatter={(value) => formatDateShort(String(value))}
                  tick={{ fill: "var(--racha-dim)", fontSize: 9.5, fontFamily: "var(--font-mono)" }}
                />

                <YAxis
                  width={Y_AXIS_WIDTH}
                  domain={yDomain}
                  tickLine={false}
                  axisLine={false}
                  tickCount={5}
                  tickMargin={7}
                  tick={{ fill: "var(--racha-dim)", fontSize: 9.5, fontFamily: "var(--font-mono)" }}
                  tickFormatter={(value) => compactCurrencyTick(Number(value))}
                />

                <ReferenceLine
                  y={capital}
                  stroke={PALETTE.capital}
                  strokeDasharray="3 5"
                  strokeOpacity={0.9}
                />
                {targetLines.map((line) => (
                  <ReferenceLine
                    key={line.key}
                    y={line.y}
                    stroke={line.color}
                    strokeDasharray="3 5"
                    strokeOpacity={0.75}
                    strokeWidth={1.15}
                  />
                ))}

                <Area
                  type="monotone"
                  dataKey="balance"
                  name="Balance de cierre"
                  stroke={PALETTE.balance}
                  strokeWidth={2.3}
                  fill={`url(#${gradientId})`}
                  baseValue="dataMin"
                  dot={MilestoneDot}
                  activeDot={{
                    r: 4.5,
                    fill: "var(--racha-surface)",
                    stroke: PALETTE.balance,
                    strokeWidth: 2.2,
                  }}
                  isAnimationActive={false}
                />

                <Line
                  type="stepAfter"
                  dataKey="totalLossFloor"
                  name="Límite DD total"
                  stroke={PALETTE.floor}
                  strokeWidth={1.25}
                  strokeDasharray="4 4"
                  strokeOpacity={0.78}
                  dot={false}
                  activeDot={false}
                  isAnimationActive={false}
                />

                  {/* El Tooltip de Recharts solo dibuja el cursor vertical; el
                      contenido lo pinta el overlay con snap a hitos. */}
                  <Tooltip
                    cursor={{
                      stroke: "var(--racha-chart-cursor)",
                      strokeWidth: 1,
                      strokeDasharray: "3 4",
                    }}
                    isAnimationActive={false}
                    content={() => null}
                    wrapperStyle={{ display: "none" }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            {hoverPoint && hover ? (
              <div
                data-fondeo-chart-tooltip=""
                className="pointer-events-none absolute z-20"
                style={{ left: `${tooltipLeft}px`, top: `${tooltipTop}px` }}
              >
                <BalanceTooltip point={hoverPoint} />
              </div>
            ) : null}
          </div>

          <div className="mt-1 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[10px] leading-relaxed text-dim">
              {data.length} {data.length === 1 ? "día operativo" : "días operativos"} en esta
              vista · primer cierre {usd(first.balance)} → último cierre {usd(last.balance)}
            </p>
            {milestoneLegend.length > 0 ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[9.5px] text-dim">
                {milestoneLegend.map((item) => (
                  <span key={item.kind} className="inline-flex items-center gap-1.5">
                    <span
                      className={cn("size-1.5 shrink-0 rounded-full", item.dotClass)}
                      aria-hidden="true"
                    />
                    {item.label}
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          <p className="mt-2 text-[10px] leading-relaxed text-faint">
            {effectiveScope === "evaluacion"
              ? "Vista de evaluación: solo Fase 1 y Fase 2. Si la cuenta se quemó ya fondeada, el quiebre no entra en este tramo."
              : "Vista completa: incluye las fases y la etapa fondeada hasta tu último trade disponible en la selección."}{" "}
            El DD diario y el total del tooltip son el peor valor alcanzado durante ese día; los
            retiros reinician el balance y los objetivos se miden sobre el capital inicial.
          </p>
        </>
      )}
    </section>
  );
}
