"use client";

import { Check } from "lucide-react";
import { Fragment } from "react";
import {
  cn,
  formatNumber,
  formatPercent,
  formatR,
  formatRR,
} from "@/lib/format";
import type {
  AssetComparisonMetrics,
  AssetComparisonRow,
  AssetComparisonWinners,
  ComparisonWinner,
  SystemComparison,
  SystemComparisonMetricKey,
  SystemComparisonMetrics,
  SystemComparisonSide,
  SystemComparisonWinners,
} from "@/lib/tradingAnalytics";

const DASH = "—";
const MINUS = "\u2212";

/* ========================================================================== */
/*  Formato                                                                   */
/* ========================================================================== */

/** Evita mostrar «−0,0» cuando el redondeo a `decimals` da cero. */
function withoutDisplayZero(value: number, decimals: number): number {
  return Math.abs(value) < 0.5 * 10 ** -decimals ? 0 : value;
}

function formatRate(value: number | null): string {
  if (value === null) return DASH;
  return formatPercent(withoutDisplayZero(value, 1), { decimals: 1 }).replace("-", MINUS);
}

function formatSignedPoints(value: number | null): string {
  if (value === null) return DASH;
  const safe = withoutDisplayZero(value, 1);
  const text = formatNumber(safe, 1).replace("-", MINUS);
  return `${safe > 0 ? "+" : ""}${text} pp`;
}

function formatSignedMultiple(value: number | null): string {
  if (value === null) return DASH;
  const safe = withoutDisplayZero(value, 2);
  const text = formatNumber(safe, 2).replace("-", MINUS);
  return `${safe > 0 ? "+" : ""}${text}×`;
}

function formatPayoff(value: number | null): string {
  return value === null ? DASH : `${formatNumber(withoutDisplayZero(value, 2), 2)}×`;
}

function formatSignedR(value: number | null): string {
  return value === null ? DASH : formatR(value, 2);
}

function formatDecimal(value: number | null): string {
  if (value === null) return DASH;
  return formatNumber(withoutDisplayZero(value, 2), 2).replace("-", MINUS);
}

function formatPlainNumber(value: number, decimals = 0): string {
  return formatNumber(value, decimals);
}

function formatDrawdownR(value: number): string {
  return `${formatNumber(withoutDisplayZero(value, 2), 2)} R`;
}

function formatLosingStreak(value: number): string {
  return `${value} ${value === 1 ? "op" : "ops"}`;
}

function formatProfitFactor(metrics: SystemComparisonMetrics): string {
  if (metrics.totalOps === 0) return DASH;
  if (metrics.grossLossR <= 1e-9 && metrics.grossProfitR > 1e-9) return "Sin pérdidas";
  if (metrics.profitFactor === null) return DASH;
  return `${formatNumber(withoutDisplayZero(metrics.profitFactor, 2), 2)}×`;
}

function formatTargetRR(targetRR: number | null): string {
  return targetRR === null ? DASH : formatRR(targetRR);
}

function assetExpectancy(data: AssetComparisonMetrics): string {
  return data.totalOps === 0 ? DASH : formatSignedR(data.expectancyR);
}

function assetWinRate(data: AssetComparisonMetrics): string {
  return data.totalOps === 0 ? DASH : formatRate(data.winRatePct);
}

function assetNetR(data: AssetComparisonMetrics): string {
  return data.totalOps === 0 ? DASH : formatR(data.totalR, 2);
}

/* ========================================================================== */
/*  Tabla comparativa de métricas                                             */
/* ========================================================================== */

type MetricRow = {
  key: string;
  label: string;
  hint: string;
  a: string;
  b: string;
  winner: ComparisonWinner;
};

type MetricGroup = {
  key: string;
  title: string;
  rows: MetricRow[];
};

function buildMetricGroups(
  metricsA: SystemComparisonMetrics,
  metricsB: SystemComparisonMetrics,
  winners: SystemComparisonWinners,
): MetricGroup[] {
  const scored = (
    key: SystemComparisonMetricKey,
    label: string,
    hint: string,
    a: string,
    b: string,
  ): MetricRow => ({
    key,
    label,
    hint,
    a,
    b,
    winner: winners[key],
  });

  return [
    {
      key: "edge",
      title: "Acierto y payoff",
      rows: [
        {
          key: "totalOps",
          label: "Total de operaciones",
          hint: "Muestra de cada sistema con los filtros activos",
          a: formatPlainNumber(metricsA.totalOps),
          b: formatPlainNumber(metricsB.totalOps),
          winner: "none",
        },
        scored(
          "winRatePct",
          "Acierto real",
          "Operaciones ganadoras / total de operaciones",
          formatRate(metricsA.winRatePct),
          formatRate(metricsB.winRatePct),
        ),
        {
          key: "requiredWinRatePct",
          label: "Acierto de equilibrio requerido",
          hint: "1 / (1 + R:R objetivo). Para 1:0.5 es 66,7 % y para 1:0.75 es 57,1 %",
          a: formatRate(metricsA.requiredWinRatePct),
          b: formatRate(metricsB.requiredWinRatePct),
          winner: "none",
        },
        scored(
          "winRateMarginPct",
          "Margen sobre el equilibrio",
          "Acierto real − acierto requerido, en puntos porcentuales",
          formatSignedPoints(metricsA.winRateMarginPct),
          formatSignedPoints(metricsB.winRateMarginPct),
        ),
        scored(
          "payoffReal",
          "Payoff real",
          "Ganancia media / |pérdida media|",
          formatPayoff(metricsA.payoffReal),
          formatPayoff(metricsB.payoffReal),
        ),
        {
          key: "targetRR",
          label: "R:R objetivo",
          hint: "Objetivo del sistema, no una media de la muestra",
          a: formatTargetRR(metricsA.targetRR),
          b: formatTargetRR(metricsB.targetRR),
          winner: "none",
        },
        scored(
          "payoffVsTargetRR",
          "Payoff vs. objetivo",
          "Payoff real − R:R objetivo",
          formatSignedMultiple(metricsA.payoffVsTargetRR),
          formatSignedMultiple(metricsB.payoffVsTargetRR),
        ),
      ],
    },
    {
      key: "returns",
      title: "Rentabilidad y riesgo",
      rows: [
        scored(
          "expectancyR",
          "Expectativa matemática",
          "R medio por operación",
          formatSignedR(metricsA.expectancyR),
          formatSignedR(metricsB.expectancyR),
        ),
        scored(
          "totalR",
          "Resultado acumulado",
          "Suma de R de las operaciones incluidas",
          formatR(metricsA.totalR, 2),
          formatR(metricsB.totalR, 2),
        ),
        scored(
          "profitFactor",
          "Profit Factor",
          "Ganancia bruta / pérdida bruta · «Sin pérdidas» si no hay pérdidas",
          formatProfitFactor(metricsA),
          formatProfitFactor(metricsB),
        ),
        scored(
          "kellyPct",
          "Criterio de Kelly",
          "Fracción óptima teórica · negativa = sin ventaja",
          formatRate(metricsA.kellyPct),
          formatRate(metricsB.kellyPct),
        ),
      ],
    },
    {
      key: "consistency",
      title: "Consistencia",
      rows: [
        scored(
          "sharpeAnnualized",
          "Sharpe anualizado",
          "R diario medio / desviación estándar muestral × √252",
          formatDecimal(metricsA.sharpeAnnualized),
          formatDecimal(metricsB.sharpeAnnualized),
        ),
        scored(
          "sortinoAnnualized",
          "Sortino anualizado",
          "R diario medio / desviación a la baja (MAR 0) × √252",
          formatDecimal(metricsA.sortinoAnnualized),
          formatDecimal(metricsB.sortinoAnnualized),
        ),
        scored(
          "maxDrawdownR",
          "Drawdown máximo",
          "Máxima caída con cierres diarios desde un máximo previo, en R · menor es mejor",
          formatDrawdownR(metricsA.maxDrawdownR),
          formatDrawdownR(metricsB.maxDrawdownR),
        ),
        scored(
          "maxLosingStreak",
          "Racha perdedora máxima",
          "Operaciones perdedoras consecutivas · menor es mejor",
          formatLosingStreak(metricsA.maxLosingStreak),
          formatLosingStreak(metricsB.maxLosingStreak),
        ),
      ],
    },
  ];
}

function MetricValueCell({
  side,
  value,
  isBest,
  metricContext,
}: {
  side: "A" | "B";
  value: string;
  isBest: boolean;
  metricContext: string;
}) {
  const isA = side === "A";
  return (
    <div
      title={isBest ? `Mejor en ${metricContext}` : undefined}
      className={cn(
        "flex min-h-10 min-w-0 items-center justify-between gap-2 rounded-xl px-2.5 py-2",
        isBest ? "bg-veil-strong ring-1 ring-inset ring-line-strong" : "bg-transparent",
      )}
    >
      <span className="flex min-w-0 items-baseline gap-2">
        <span
          className={cn(
            "font-mono text-[9px] font-semibold uppercase tracking-[0.1em] lg:hidden",
            isA ? "text-mint" : "text-sky",
          )}
          aria-hidden="true"
        >
          {side}
        </span>
        <span
          className={cn(
            "min-w-0 break-words font-mono text-[12.5px] leading-tight tabular-nums sm:text-[13.5px]",
            isBest ? "font-semibold text-ink" : "font-medium text-mist",
          )}
        >
          {value}
        </span>
      </span>
      {isBest ? (
        <span className="inline-flex shrink-0 items-center text-ink">
          <Check className="size-3.5" strokeWidth={2.3} aria-hidden="true" />
          <span className="sr-only">Mejor en {metricContext}</span>
        </span>
      ) : null}
    </div>
  );
}

function SideColumnHeader({
  side,
  system,
}: {
  side: "A" | "B";
  system: SystemComparisonSide;
}) {
  const isA = side === "A";
  return (
    <span className="flex min-w-0 flex-col">
      <span className="flex items-center gap-2">
        <span
          className={cn("size-2 shrink-0 rounded-full", isA ? "bg-mint" : "bg-sky")}
          aria-hidden="true"
        />
        <span
          className={cn(
            "font-mono text-[9px] font-semibold uppercase tracking-[0.14em]",
            isA ? "text-mint" : "text-sky",
          )}
        >
          Sistema {side}
        </span>
      </span>
      <span
        className="mt-1 block truncate text-[12px] font-semibold tracking-[-0.005em] text-ink"
        title={system.nombre}
      >
        {system.nombre}
      </span>
      <span className="mt-0.5 block font-mono text-[9.5px] text-dim">
        {system.metrics.totalOps} ops · objetivo {formatTargetRR(system.rrObjetivo)}
      </span>
    </span>
  );
}

function MobileSideLegend({
  side,
  system,
}: {
  side: "A" | "B";
  system: SystemComparisonSide;
}) {
  const isA = side === "A";
  return (
    <div
      className={cn(
        "min-w-0 rounded-2xl border px-3 py-2.5",
        isA ? "border-mint/20 bg-mint/[0.045]" : "border-sky/20 bg-sky/[0.045]",
      )}
    >
      <p className="flex items-center gap-2">
        <span
          className={cn("size-1.5 shrink-0 rounded-full", isA ? "bg-mint" : "bg-sky")}
          aria-hidden="true"
        />
        <span
          className={cn(
            "font-mono text-[9px] font-semibold uppercase tracking-[0.12em]",
            isA ? "text-mint" : "text-sky",
          )}
        >
          Sistema {side}
        </span>
      </p>
      <p className="mt-1 truncate text-[11.5px] font-semibold text-ink" title={system.nombre}>
        {system.nombre}
      </p>
      <p className="mt-0.5 font-mono text-[9.5px] text-dim">
        {system.metrics.totalOps} ops · R:R {formatTargetRR(system.rrObjetivo)}
      </p>
    </div>
  );
}

export function SystemComparisonTable({ comparison }: { comparison: SystemComparison }) {
  const groups = buildMetricGroups(
    comparison.systemA.metrics,
    comparison.systemB.metrics,
    comparison.winners,
  );

  return (
    <section
      className="surface-card mt-5 overflow-hidden"
      aria-labelledby="comparison-metrics-title"
    >
      <div className="px-5 pt-5 sm:px-6 sm:pt-6">
        <p className="eyebrow text-mint">Tabla comparativa</p>
        <h2
          id="comparison-metrics-title"
          className="mt-2 text-[19px] font-semibold tracking-[-0.03em] text-ink sm:text-[22px]"
        >
          Métrica a métrica
        </h2>
        <p className="mt-1.5 max-w-2xl text-[12.5px] leading-relaxed text-mist">
          Las mismas métricas, calculadas con el mismo motor para los dos sistemas. La marca de
          verificación señala el mejor valor cuando ambos lados tienen muestra.
        </p>
      </div>

      <div className="mt-4 px-4 pb-2 sm:px-6">
        <div className="hidden lg:block">
          <table className="w-full table-fixed border-collapse text-left">
            <caption className="sr-only">
              Comparación de métricas de {comparison.systemA.nombre} y {comparison.systemB.nombre}.
              La marca de verificación indica el mejor valor de cada métrica.
            </caption>
            <colgroup>
              <col className="w-[36%]" />
              <col className="w-[32%]" />
              <col className="w-[32%]" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className="pb-3 align-bottom">
                  <span className="eyebrow text-faint">Métrica</span>
                </th>
                <th scope="col" className="px-1 pb-3 align-bottom font-normal">
                  <SideColumnHeader side="A" system={comparison.systemA} />
                </th>
                <th scope="col" className="px-1 pb-3 align-bottom font-normal">
                  <SideColumnHeader side="B" system={comparison.systemB} />
                </th>
              </tr>
            </thead>
            <tbody>
              {groups.map((group) => (
                <Fragment key={group.key}>
                  <tr>
                    <th
                      scope="colgroup"
                      colSpan={3}
                      className="border-t border-line pb-1 pt-4 text-left"
                    >
                      <span className="eyebrow text-faint">{group.title}</span>
                    </th>
                  </tr>
                  {group.rows.map((row) => (
                    <tr key={row.key} className="align-middle">
                      <th scope="row" className="py-2 pr-4 text-left font-normal">
                        <span className="block text-[12.5px] font-semibold leading-snug tracking-[-0.005em] text-ink">
                          {row.label}
                        </span>
                        <span className="mt-0.5 block text-[10.5px] leading-snug text-dim">
                          {row.hint}
                        </span>
                      </th>
                      <td className="px-1 py-1.5">
                        <MetricValueCell
                          side="A"
                          value={row.a}
                          isBest={row.winner === "a"}
                          metricContext={row.label}
                        />
                      </td>
                      <td className="px-1 py-1.5">
                        <MetricValueCell
                          side="B"
                          value={row.b}
                          isBest={row.winner === "b"}
                          metricContext={row.label}
                        />
                      </td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>

        <div className="lg:hidden">
          <div className="grid grid-cols-2 gap-2">
            <MobileSideLegend side="A" system={comparison.systemA} />
            <MobileSideLegend side="B" system={comparison.systemB} />
          </div>

          {groups.map((group) => (
            <section
              key={group.key}
              className="mt-5"
              aria-labelledby={`comparison-group-${group.key}`}
            >
              <h3 id={`comparison-group-${group.key}`} className="eyebrow text-faint">
                {group.title}
              </h3>
              <dl className="mt-2 space-y-1.5">
                {group.rows.map((row) => (
                  <div
                    key={row.key}
                    className="rounded-2xl border border-line bg-veil-soft px-3 py-2.5"
                  >
                    <dt className="text-[11.5px] font-semibold leading-snug text-mist">
                      {row.label}
                    </dt>
                    <dd className="mt-2 grid grid-cols-2 gap-2">
                      <MetricValueCell
                        side="A"
                        value={row.a}
                        isBest={row.winner === "a"}
                        metricContext={row.label}
                      />
                      <MetricValueCell
                        side="B"
                        value={row.b}
                        isBest={row.winner === "b"}
                        metricContext={row.label}
                      />
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>

      <p className="border-t border-line bg-veil-soft px-5 py-3.5 text-[10.5px] leading-[1.65] text-dim sm:px-6">
        Total de operaciones y R:R objetivo son contexto y no se puntúan. La marca de verificación
        solo aparece si ambos sistemas tienen muestra y hay diferencia; los empates no se marcan.
        Sharpe y Sortino se anualizan con √252 sobre los R diarios; Sortino usa MAR 0. En drawdown
        máximo y racha perdedora, menos es mejor.
      </p>
    </section>
  );
}

/* ========================================================================== */
/*  Desglose por activo                                                       */
/* ========================================================================== */

function AssetWinnerBadge({ winner }: { winner: ComparisonWinner }) {
  if (winner === "a" || winner === "b") {
    const isA = winner === "a";
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border px-2 py-1 font-mono text-[8.5px] font-semibold uppercase tracking-[0.06em]",
          isA ? "border-mint/25 bg-mint/[0.07] text-mint" : "border-sky/25 bg-sky/[0.07] text-sky",
        )}
      >
        <span
          className={cn("size-1.5 rounded-full", isA ? "bg-mint" : "bg-sky")}
          aria-hidden="true"
        />
        Gana {isA ? "A" : "B"} en R neto
      </span>
    );
  }
  if (winner === "tie") {
    return (
      <span className="inline-flex items-center rounded-full border border-line px-2 py-1 font-mono text-[8.5px] font-semibold uppercase tracking-[0.06em] text-dim">
        Empate en R neto
      </span>
    );
  }
  return null;
}

function AssetSideHeader({
  side,
  system,
}: {
  side: "A" | "B";
  system: SystemComparisonSide;
}) {
  const isA = side === "A";
  return (
    <span
      className={cn(
        "flex min-w-0 flex-col items-center justify-center gap-0.5",
        isA ? "text-mint" : "text-sky",
      )}
    >
      <span className="inline-flex max-w-full items-center gap-2">
        <span
          className={cn("size-1.5 shrink-0 rounded-full", isA ? "bg-mint" : "bg-sky")}
          aria-hidden="true"
        />
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em]">
          Sistema {side}
        </span>
      </span>
      <span
        className="max-w-full truncate text-[9.5px] font-medium tracking-normal text-dim"
        title={system.nombre}
      >
        {system.nombre}
      </span>
    </span>
  );
}

function AssetTableCell({
  value,
  isBest,
  metricContext,
}: {
  value: string;
  isBest: boolean;
  metricContext: string;
}) {
  return (
    <td className="px-1 py-2 text-right align-middle">
      <span
        title={isBest ? `Mejor en ${metricContext}` : undefined}
        className={cn(
          "inline-flex items-center justify-end gap-1.5 rounded-lg px-2 py-1.5 font-mono text-[12px] leading-none tabular-nums",
          isBest
            ? "bg-veil-strong font-semibold text-ink ring-1 ring-inset ring-line-strong"
            : "font-medium text-mist",
        )}
      >
        {value}
        {isBest ? (
          <span className="inline-flex items-center text-ink">
            <Check className="size-3" strokeWidth={2.4} aria-hidden="true" />
            <span className="sr-only">Mejor en {metricContext}</span>
          </span>
        ) : null}
      </span>
    </td>
  );
}

function AssetSideMobileRow({
  label,
  value,
  isBest,
  metricContext,
}: {
  label: string;
  value: string;
  isBest: boolean;
  metricContext: string;
}) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-0.5">
      <dt className="text-[10px] font-medium uppercase tracking-[0.06em] text-dim">{label}</dt>
      <dd
        className={cn(
          "flex items-center gap-1 font-mono text-[11px] leading-none tabular-nums",
          isBest ? "font-semibold text-ink" : "font-medium text-mist",
        )}
      >
        {value}
        {isBest ? (
          <span className="inline-flex items-center text-ink">
            <Check className="size-3" strokeWidth={2.4} aria-hidden="true" />
            <span className="sr-only">Mejor en {metricContext}</span>
          </span>
        ) : null}
      </dd>
    </div>
  );
}

function AssetSideCard({
  side,
  system,
  data,
  winners,
  simbolo,
  overallWinner,
}: {
  side: "A" | "B";
  system: SystemComparisonSide;
  data: AssetComparisonMetrics;
  winners: AssetComparisonWinners;
  simbolo: string;
  overallWinner: ComparisonWinner;
}) {
  const isA = side === "A";
  const own: ComparisonWinner = isA ? "a" : "b";
  const winsOverall = overallWinner === own;

  return (
    <div
      className={cn(
        "min-w-0 rounded-2xl border px-3 py-2.5",
        isA
          ? winsOverall
            ? "border-mint/30 bg-mint/[0.055]"
            : "border-line bg-veil-soft"
          : winsOverall
            ? "border-sky/30 bg-sky/[0.055]"
            : "border-line bg-veil-soft",
      )}
    >
      <p className="flex items-center gap-1.5">
        <span
          className={cn("size-1.5 shrink-0 rounded-full", isA ? "bg-mint" : "bg-sky")}
          aria-hidden="true"
        />
        <span
          className={cn(
            "font-mono text-[9px] font-semibold uppercase tracking-[0.12em]",
            isA ? "text-mint" : "text-sky",
          )}
        >
          Sistema {side}
        </span>
      </p>
      <p className="mt-0.5 truncate text-[10px] text-dim" title={system.nombre}>
        {system.nombre}
      </p>

      <dl className="mt-2.5 space-y-2 border-t border-line pt-2">
        <AssetSideMobileRow
          label="Expectativa"
          value={assetExpectancy(data)}
          isBest={winners.expectancyR === own}
          metricContext={`expectativa de ${simbolo} en Sistema ${side}`}
        />
        <AssetSideMobileRow
          label="Acierto"
          value={assetWinRate(data)}
          isBest={winners.winRatePct === own}
          metricContext={`acierto de ${simbolo} en Sistema ${side}`}
        />
        <AssetSideMobileRow
          label="R neto"
          value={assetNetR(data)}
          isBest={winners.totalR === own}
          metricContext={`R neto de ${simbolo} en Sistema ${side}`}
        />
      </dl>
    </div>
  );
}

export function AssetComparisonTable({
  byAsset,
  systemA,
  systemB,
}: {
  byAsset: AssetComparisonRow[];
  systemA: SystemComparisonSide;
  systemB: SystemComparisonSide;
}) {
  return (
    <section
      className="surface-card mt-5 overflow-hidden"
      aria-labelledby="comparison-assets-title"
    >
      <div className="px-5 pt-5 sm:px-6 sm:pt-6">
        <p className="eyebrow text-mint">Desglose por activo</p>
        <h2
          id="comparison-assets-title"
          className="mt-2 text-[19px] font-semibold tracking-[-0.03em] text-ink sm:text-[22px]"
        >
          Dónde gana cada sistema
        </h2>
        <p className="mt-1.5 max-w-2xl text-[12.5px] leading-relaxed text-mist">
          Expectativa, acierto y R neto activo por activo, con los dos sistemas frente a frente. La
          marca de verificación resalta el mejor valor de cada métrica.
        </p>
      </div>

      {byAsset.length === 0 ? (
        <p className="px-5 pb-6 pt-4 text-[12.5px] leading-relaxed text-mist sm:px-6">
          No hay activos para mostrar con estos filtros.
        </p>
      ) : (
        <>
          <div className="mt-4 hidden px-4 pb-2 sm:px-6 lg:block">
            <table className="w-full table-fixed border-collapse text-left">
              <caption className="sr-only">
                Desglose por activo: expectativa en R, porcentaje de acierto y R neto de{" "}
                {systemA.nombre} frente a {systemB.nombre}. La marca de verificación indica el
                mejor valor de cada métrica.
              </caption>
              <colgroup>
                <col className="w-[21%]" />
                <col className="w-[13.16%]" />
                <col className="w-[13.16%]" />
                <col className="w-[13.16%]" />
                <col className="w-[13.16%]" />
                <col className="w-[13.16%]" />
                <col className="w-[13.16%]" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col" rowSpan={2} className="pb-2 align-bottom">
                    <span className="eyebrow text-faint">Activo</span>
                  </th>
                  <th
                    scope="colgroup"
                    colSpan={3}
                    className="border-l border-line pb-2 text-center font-normal"
                  >
                    <AssetSideHeader side="A" system={systemA} />
                  </th>
                  <th
                    scope="colgroup"
                    colSpan={3}
                    className="border-l border-line pb-2 text-center font-normal"
                  >
                    <AssetSideHeader side="B" system={systemB} />
                  </th>
                </tr>
                <tr>
                  <th
                    scope="col"
                    className="border-l border-line pb-2 text-right text-[10px] font-medium text-dim"
                  >
                    Expectativa
                  </th>
                  <th scope="col" className="pb-2 text-right text-[10px] font-medium text-dim">
                    Acierto
                  </th>
                  <th scope="col" className="pb-2 pr-1 text-right text-[10px] font-medium text-dim">
                    R neto
                  </th>
                  <th
                    scope="col"
                    className="border-l border-line pb-2 text-right text-[10px] font-medium text-dim"
                  >
                    Expectativa
                  </th>
                  <th scope="col" className="pb-2 text-right text-[10px] font-medium text-dim">
                    Acierto
                  </th>
                  <th scope="col" className="pb-2 pr-1 text-right text-[10px] font-medium text-dim">
                    R neto
                  </th>
                </tr>
              </thead>
              <tbody>
                {byAsset.map((row) => (
                  <tr key={row.simbolo} className="border-t border-line">
                    <th scope="row" className="py-3 pr-3 text-left align-middle font-normal">
                      <span className="block font-mono text-[12.5px] font-semibold tracking-[0.02em] text-ink">
                        {row.simbolo}
                      </span>
                      <span className="mt-1 block">
                        <AssetWinnerBadge winner={row.overallWinner} />
                      </span>
                      {row.overallWinner === "none" &&
                      (row.a.totalOps === 0 || row.b.totalOps === 0) ? (
                        <span className="mt-1 block text-[9px] leading-snug text-faint">
                          Muestra incompleta en un sistema
                        </span>
                      ) : null}
                    </th>
                    <AssetTableCell
                      value={assetExpectancy(row.a)}
                      isBest={row.winners.expectancyR === "a"}
                      metricContext={`expectativa de ${row.simbolo} en Sistema A`}
                    />
                    <AssetTableCell
                      value={assetWinRate(row.a)}
                      isBest={row.winners.winRatePct === "a"}
                      metricContext={`acierto de ${row.simbolo} en Sistema A`}
                    />
                    <AssetTableCell
                      value={assetNetR(row.a)}
                      isBest={row.winners.totalR === "a"}
                      metricContext={`R neto de ${row.simbolo} en Sistema A`}
                    />
                    <AssetTableCell
                      value={assetExpectancy(row.b)}
                      isBest={row.winners.expectancyR === "b"}
                      metricContext={`expectativa de ${row.simbolo} en Sistema B`}
                    />
                    <AssetTableCell
                      value={assetWinRate(row.b)}
                      isBest={row.winners.winRatePct === "b"}
                      metricContext={`acierto de ${row.simbolo} en Sistema B`}
                    />
                    <AssetTableCell
                      value={assetNetR(row.b)}
                      isBest={row.winners.totalR === "b"}
                      metricContext={`R neto de ${row.simbolo} en Sistema B`}
                    />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 space-y-3 px-4 pb-4 sm:px-6 lg:hidden">
            {byAsset.map((row) => (
              <article key={row.simbolo} className="surface-inset p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-mono text-[13px] font-semibold tracking-[0.03em] text-ink">
                    {row.simbolo}
                  </h3>
                  <AssetWinnerBadge winner={row.overallWinner} />
                  {row.overallWinner === "none" &&
                  (row.a.totalOps === 0 || row.b.totalOps === 0) ? (
                    <span className="text-[9.5px] leading-snug text-faint">
                      Muestra incompleta en un sistema
                    </span>
                  ) : null}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <AssetSideCard
                    side="A"
                    system={systemA}
                    data={row.a}
                    winners={row.winners}
                    simbolo={row.simbolo}
                    overallWinner={row.overallWinner}
                  />
                  <AssetSideCard
                    side="B"
                    system={systemB}
                    data={row.b}
                    winners={row.winners}
                    simbolo={row.simbolo}
                    overallWinner={row.overallWinner}
                  />
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      <p className="border-t border-line bg-veil-soft px-5 py-3.5 text-[10.5px] leading-[1.65] text-dim sm:px-6">
        Expectativa = R medio por operación · Acierto = % de operaciones ganadoras · R neto = suma
        de resultado_r. Solo se marca el mejor valor cuando ambos sistemas tienen muestra; si un
        sistema no operó el activo, la fila queda como muestra incompleta. «Gana A/B en R neto»
        resume el activo por resultado acumulado.
      </p>
    </section>
  );
}
