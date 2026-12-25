"use client";

import {
  Activity,
  CalendarDays,
  ChartNoAxesCombined,
  Clock,
  Info,
  Scale,
  ShieldCheck,
  Target,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { DailyCapitalChart } from "@/components/analytics/DailyCapitalChart";
import { MonthlyPerformanceChart } from "@/components/analytics/MonthlyPerformanceChart";
import { SimulationMoneyKpis } from "@/components/simulation/SimulationMoneyKpis";
import {
  cn,
  formatCurrency,
  formatDateLong,
  formatDateShort,
  formatNumber,
  formatPercent,
  formatR,
  formatRR,
} from "@/lib/format";
import {
  formatAssetSessionLabel,
  sessionOffsetLabel,
} from "@/lib/portfolio/session";
import { riskPercentDecimals } from "@/lib/trading/simulation";
import type {
  AssetPerformanceBreakdown,
  DailyAnalytics,
  EdgeAnalytics,
  LosingStreakAnalysis,
  NextDayAnalysis,
  PerformanceBucket,
  SessionPerformanceBreakdown,
  TradingAnalytics,
} from "@/lib/tradingAnalytics";

const DASH = "—";

function dashR(value: number | null, decimals = 2): string {
  return value === null ? DASH : formatR(value, decimals);
}

function dashNumber(value: number | null, decimals = 2): string {
  return value === null ? DASH : formatNumber(value, decimals).replace("-", "−");
}

function dashPercent(value: number | null, decimals = 1): string {
  return value === null ? DASH : formatPercent(value, { decimals }).replace("-", "−");
}

function dashMoney(value: number | null, currency: string): string {
  return value === null ? DASH : formatCurrency(value, currency);
}

function signedNumber(value: number | null, decimals = 2): string {
  if (value === null) return DASH;
  const formatted = formatNumber(value, decimals).replace("-", "−");
  return `${value > 0 ? "+" : ""}${formatted}`;
}

function signedPp(value: number | null): string {
  if (value === null) return DASH;
  const formatted = formatNumber(value, 1).replace("-", "−");
  return `${value > 0 ? "+" : ""}${formatted} pp`;
}

function signTone(value: number | null): string {
  if (value === null || Math.abs(value) < 1e-9) return "text-ink";
  return value > 0 ? "text-mint" : "text-coral";
}

function limitDecimals(value: number): number {
  return Number.isInteger(value) ? 0 : 2;
}

function plural(count: number, singular: string, pluralForm: string): string {
  return count === 1 ? singular : pluralForm;
}

/* ========================================================================== */
/*  Salud de la cuenta                                                        */
/* ========================================================================== */

function HealthCard({ kind, analytics }: { kind: "daily" | "total"; analytics: TradingAnalytics }) {
  const { accountHealth, meta } = analytics;
  const currency = meta.currency;
  const isDaily = kind === "daily";
  const daily = accountHealth.daily;
  const total = accountHealth.total;

  const drawdownPct = isDaily ? daily.drawdownPct : total.drawdownPct;
  const drawdownUsd = isDaily ? daily.drawdownUsd : total.drawdownUsd;
  const limitPct = isDaily ? daily.limitPct : total.limitPct;
  const limitUsd = isDaily ? daily.limitUsd : total.limitUsd;
  const remainingUsd = isDaily ? daily.remainingUsd : total.remainingUsd;
  const remainingR = isDaily ? daily.remainingR : total.remainingR;
  const breached = isDaily ? daily.breached : total.breached;
  const hasLimit = limitPct !== null;
  const riskThreshold = isDaily
    ? accountHealth.riskThresholds.daily
    : accountHealth.riskThresholds.total;
  const thresholdExceeded =
    riskThreshold !== null && meta.riskPerOperation >= riskThreshold - 1e-9;
  const hasHistory = accountHealth.countedTrades > 0;

  const title = isDaily ? "Drawdown diario" : "Drawdown total";
  const eyebrow = isDaily
    ? `Hoy · ${formatDateShort(daily.date)}`
    : total.drawdownType === "trailing"
      ? "Trailing · máximo histórico"
      : "Estático · capital base";
  const referenceLabel = isDaily
    ? `Inicio de hoy: ${formatCurrency(daily.startEquityUsd, currency)}`
    : total.drawdownType === "trailing"
      ? `Máximo histórico: ${formatCurrency(total.referenceEquityUsd, currency)}`
      : `Capital base: ${formatCurrency(total.referenceEquityUsd, currency)}`;

  const statusLabel = breached ? "Límite perforado" : hasLimit ? "Dentro del límite" : "Sin límite";
  const statusClass = breached
    ? "border-coral/20 bg-coral/[0.07] text-coral"
    : hasLimit
      ? "border-mint/15 bg-mint/[0.05] text-mint"
      : "border-line bg-veil text-mist";

  const drawdownTone = breached
    ? "text-coral"
    : drawdownUsd > 0
      ? "text-gold"
      : "text-ink";

  let barWidth = 0;
  if (breached) barWidth = 100;
  else if (hasLimit && drawdownPct !== null && limitPct > 0) {
    barWidth = Math.min(100, Math.max(0, (drawdownPct / limitPct) * 100));
  }
  const barColor = breached || barWidth >= 85 ? "bg-coral" : barWidth >= 50 ? "bg-gold" : "bg-mint";

  const dailyIntradayNote =
    isDaily &&
    daily.breached &&
    daily.maxDrawdownPct !== null &&
    daily.limitPct !== null &&
    (daily.drawdownPct ?? 0) < daily.limitPct;

  return (
    <article
      className={cn(
        "surface-card relative flex h-full flex-col overflow-hidden p-5 sm:p-6",
        breached && "border-coral/25",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow text-faint">{eyebrow}</p>
          <h3 className="mt-2 text-[18px] font-semibold tracking-[-0.03em] text-ink">{title}</h3>
        </div>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[9px] font-medium uppercase tracking-[0.1em]",
            statusClass,
          )}
        >
          <span
            className={cn(
              "size-1.5 rounded-full",
              breached ? "bg-coral" : hasLimit ? "bg-mint" : "bg-faint",
            )}
            aria-hidden="true"
          />
          {statusLabel}
        </span>
      </div>

      <div className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1.5">
        <p
          className={cn(
            "font-mono text-[2.15rem] font-medium leading-none tracking-[-0.06em] tabular-nums",
            drawdownTone,
          )}
        >
          {drawdownPct === null ? DASH : formatPercent(drawdownPct, { decimals: 2 })}
        </p>
        <p className="font-mono text-[13px] font-medium text-mist tabular-nums">
          {formatCurrency(drawdownUsd, currency)}
        </p>
      </div>

      <p className="mt-2 text-[11.5px] leading-snug text-dim">
        {referenceLabel}
        {isDaily
          ? ` · ${daily.tradesToday} ${plural(daily.tradesToday, "operación hoy", "operaciones hoy")}`
          : total.drawdownType === "trailing"
            ? " · el umbral sube con cada nuevo máximo"
            : " · el umbral no se mueve con las ganancias"}
      </p>

      {hasLimit ? (
        <div className="mt-5">
          <div className="flex items-center justify-between gap-2 text-[10.5px]">
            <span className="text-dim">Uso del límite</span>
            <span className="font-mono font-medium text-mist">
              Límite {formatPercent(limitPct, { decimals: limitDecimals(limitPct) })}
            </span>
          </div>
          <div
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-veil-strong"
            role="progressbar"
            aria-label={`Uso del límite de ${title.toLowerCase()}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(barWidth)}
          >
            <div
              className={cn("h-full rounded-full transition-[width] duration-500", barColor)}
              style={{ width: `${barWidth}%` }}
            />
          </div>
          {dailyIntradayNote ? (
            <p className="mt-2 text-[10.5px] leading-relaxed text-coral">
              El mínimo intradía de hoy llegó a {formatPercent(daily.maxDrawdownPct ?? 0, { decimals: 2 })}.
              El límite se tocó aunque el equity actual esté por encima del umbral.
            </p>
          ) : null}
        </div>
      ) : (
        <div className="surface-inset mt-5 px-3.5 py-3 text-[11px] leading-relaxed text-dim">
          Sin límite configurado. El drawdown se sigue midiendo, pero no hay margen de violación
          que calcular.
        </div>
      )}

      {hasLimit ? (
        <p
          className={cn(
            "mt-2.5 text-[10.5px] leading-relaxed",
            thresholdExceeded ? "text-coral" : "text-dim",
          )}
        >
          {!hasHistory ? (
            "Aún no hay historial para calcular el umbral de riesgo."
          ) : riskThreshold === null ? (
            "Con tu historial real, este límite no se violaría ni con un riesgo del 100 %."
          ) : (
            <>
              Con tu historial real, este límite se habría violado desde{" "}
              <span className="font-mono font-medium">
                {formatPercent(riskThreshold, {
                  fraction: true,
                  decimals: riskPercentDecimals(riskThreshold * 100),
                })}
              </span>{" "}
              de riesgo por operación
              {thresholdExceeded ? " · tu riesgo simulado ya supera ese umbral." : "."}
            </>
          )}
        </p>
      ) : null}

      <div className="mt-auto grid grid-cols-2 gap-3 pt-4">
        <div className="surface-inset px-3.5 py-3">
          <p className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
            Margen restante
          </p>
          <p className="mt-1.5 whitespace-nowrap font-mono text-[14px] font-medium tracking-[-0.025em] text-ink tabular-nums">
            {remainingUsd === null ? "Sin límite" : formatCurrency(remainingUsd, currency)}
          </p>
          <p className="mt-1 text-[10px] text-faint">
            {remainingR === null
              ? hasLimit
                ? "Sin 1R definido"
                : "Sin umbral"
              : `${formatNumber(remainingR, 2)} R`}
          </p>
        </div>

        <div className="surface-inset px-3.5 py-3">
          <p className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
            {isDaily ? "Límite diario" : "Límite total"}
          </p>
          <p className="mt-1.5 whitespace-nowrap font-mono text-[14px] font-medium tracking-[-0.025em] text-ink tabular-nums">
            {hasLimit ? formatPercent(limitPct, { decimals: limitDecimals(limitPct) }) : "Sin definir"}
          </p>
          <p className="mt-1 text-[10px] text-faint">
            {hasLimit && limitUsd !== null
              ? `${formatCurrency(limitUsd, currency)} de margen`
              : "No hay un umbral que respetar"}
          </p>
        </div>
      </div>
    </article>
  );
}

export function HealthSection({ analytics }: { analytics: TradingAnalytics }) {
  const { accountHealth, meta } = analytics;
  const symbolCounts = new Map<string, number>();
  for (const row of meta.operationalDates) {
    symbolCounts.set(row.simbolo, (symbolCounts.get(row.simbolo) ?? 0) + 1);
  }

  return (
    <section className="mt-6" aria-labelledby="health-title">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="eyebrow flex items-center gap-2.5 text-mint">
            <span className="h-px w-5 bg-mint/45" aria-hidden="true" />
            Riesgo en vivo
          </p>
          <h2
            id="health-title"
            className="mt-2.5 text-[24px] font-semibold leading-tight tracking-[-0.045em] text-ink sm:text-[28px]"
          >
            Salud de la cuenta
          </h2>
          <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-mist">
            Cuánto te separa del límite diario y del límite total. Los drawdowns se miden con tus
            operaciones reales y la configuración activa de la simulación, no con una aproximación.
          </p>
        </div>

        {meta.operationalDates.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 lg:justify-end">
            <span className="mr-1 font-mono text-[9px] font-medium uppercase tracking-[0.14em] text-faint">
              Fecha operativa hoy
            </span>
            {meta.operationalDates.map((row, index) => {
              const showSession =
                row.sesion !== "Única" || (symbolCounts.get(row.simbolo) ?? 0) > 1;
              return (
                <span
                  // El mismo activo puede repetirse por sesión o por sistema R:R.
                  key={`${row.systemAssetId ?? row.systemId ?? row.assetId}-${row.simbolo}-${index}`}
                  title={`${row.simbolo} · ${row.sesion}: ${sessionOffsetLabel(row.desplazamientoDia)} desde ${meta.bogotaToday}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-veil px-2.5 py-1 font-mono text-[10px] text-mist"
                >
                  {formatAssetSessionLabel(row.simbolo, row.sesion, showSession)}
                  <span className="text-faint">→</span>
                  <span className="text-ink">{formatDateShort(row.operationalDate)}</span>
                </span>
              );
            })}
          </div>
        ) : null}
      </div>

      <div className="mt-4 grid items-stretch gap-4 lg:grid-cols-2 xl:gap-5">
        <HealthCard kind="daily" analytics={analytics} />
        <HealthCard kind="total" analytics={analytics} />
      </div>

      <div className="mt-3 flex flex-col gap-1.5 text-[10.5px] leading-relaxed text-dim sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <p>
          1R al equity actual:{" "}
          <span className="font-mono text-mist">
            {formatCurrency(accountHealth.riskPerRUsd, meta.currency)}
          </span>{" "}
          · riesgo{" "}
          {formatPercent(meta.riskPerOperation, {
            fraction: true,
            decimals: riskPercentDecimals(meta.riskPerOperation * 100),
          })}{" "}
          ·{" "}
          {meta.interestedCompounded ? "interés compuesto" : "riesgo fijo sobre capital base"}.
        </p>
        {accountHealth.pendingFutureTrades > 0 ? (
          <p className="text-gold">
            {accountHealth.pendingFutureTrades}{" "}
            {plural(accountHealth.pendingFutureTrades, "operación con fecha futura pendiente", "operaciones con fecha futura pendientes")}{" "}
            de contar para la salud.
          </p>
        ) : null}
      </div>
    </section>
  );
}

/* ========================================================================== */
/*  Edge por operación                                                        */
/* ========================================================================== */

function EdgeKpi({
  icon: Icon,
  label,
  value,
  hint,
  tone = "text-ink",
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint: string;
  tone?: string;
}) {
  return (
    <article className="surface-card relative overflow-hidden p-4 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <p className="pt-0.5 text-[11px] font-semibold tracking-[-0.005em] text-mist sm:text-xs">
          {label}
        </p>
        <span className="flex size-8 shrink-0 items-center justify-center rounded-[10px] border border-line bg-veil text-mint">
          <Icon className="size-[15px]" strokeWidth={1.85} aria-hidden="true" />
        </span>
      </div>
      <p
        className={cn(
          "relative mt-4 whitespace-nowrap font-mono text-[1.45rem] font-medium leading-none tracking-[-0.055em] tabular-nums sm:text-[1.68rem]",
          tone,
        )}
      >
        {value}
      </p>
      <p className="relative mt-2.5 text-[10.5px] leading-snug text-dim sm:text-[11px]">{hint}</p>
    </article>
  );
}

function EdgeDetailRow({
  label,
  value,
  hint,
  tone = "text-ink",
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: string;
}) {
  return (
    <div className="border-b border-line py-3">
      <dt className="text-[10.5px] font-medium uppercase tracking-[0.07em] text-dim">{label}</dt>
      <dd className={cn("mt-1.5 font-mono text-[15px] font-medium tracking-[-0.025em] tabular-nums", tone)}>
        {value}
      </dd>
      {hint ? <p className="mt-1 text-[10.5px] leading-snug text-faint">{hint}</p> : null}
    </div>
  );
}

function EdgeSection({ edge, currency }: { edge: EdgeAnalytics; currency: string }) {
  const streakHint = "Un 0R corta ambas rachas";

  return (
    <section className="mt-8" aria-labelledby="edge-title">
      <div>
        <p className="eyebrow flex items-center gap-2.5 text-mint">
          <span className="h-px w-5 bg-mint/45" aria-hidden="true" />
          Ventaja estadística
        </p>
        <h2
          id="edge-title"
          className="mt-2.5 text-[24px] font-semibold leading-tight tracking-[-0.045em] text-ink sm:text-[28px]"
        >
          Edge por operación
        </h2>
        <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-mist">
          Lo que ganas cuando aciertas, lo que cedes cuando fallas y cuánta ventaja necesitas para
          no perder. Todo en múltiplos de R.
        </p>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4 xl:gap-4">
        <EdgeKpi
          icon={Activity}
          label="Total operaciones"
          value={String(edge.totalOps)}
          hint={`${edge.winningOps} ganadoras · ${edge.breakEvenOps} Break Even · ${edge.losingOps} perdedoras`}
        />
        <EdgeKpi
          icon={Target}
          label="% Acierto"
          value={dashPercent(edge.winRatePct, 1)}
          hint={`Equilibrio ${dashPercent(edge.breakEvenWinRatePct, 1)} · margen ${signedPp(edge.marginOverBreakEvenPct)}`}
          tone={edge.marginOverBreakEvenPct !== null && edge.marginOverBreakEvenPct > 0 ? "text-mint" : "text-ink"}
        />
        <EdgeKpi
          icon={TrendingUp}
          label="Expectativa"
          value={dashR(edge.expectancyR)}
          hint="R medio por operación"
          tone={signTone(edge.expectancyR)}
        />
        <EdgeKpi
          icon={Scale}
          label="Profit factor"
          value={edge.profitFactor === null ? DASH : `${formatNumber(edge.profitFactor, 2)}×`}
          hint="Ganancia bruta / pérdida bruta"
        />
      </div>

      <div className="surface-card mt-4 overflow-hidden p-5 sm:p-6">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-9">
          <div>
            <p className="eyebrow text-faint">Payoff real vs. objetivo</p>
            <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <p className="font-mono text-[2.4rem] font-medium leading-none tracking-[-0.06em] text-ink tabular-nums">
                {edge.payoffReal === null ? DASH : formatNumber(edge.payoffReal, 2)}
              </p>
              {edge.payoffReal !== null ? (
                <span className="font-mono text-[17px] text-dim">×</span>
              ) : null}
              <p className="ml-2 text-[11.5px] leading-relaxed text-dim">
                vs. R:R objetivo promedio{" "}
                <span className="font-mono font-medium text-mist">
                  {edge.averageRRObjetivo === null ? DASH : formatNumber(edge.averageRRObjetivo, 2)}
                </span>
              </p>
            </div>

            <p className="mt-3 max-w-md text-[12px] leading-[1.7] text-mist">
              Tu ganancia media es {dashR(edge.averageWinR)} y tu pérdida media es{" "}
              {dashR(edge.averageLossR)}. Frente al objetivo, tu payoff real va{" "}
              <span className={cn("font-mono font-medium", signTone(edge.payoffVsTargetRR))}>
                {signedNumber(edge.payoffVsTargetRR, 2)}
              </span>
              . Plan medio registrado:{" "}
              <span className="font-mono text-mist">{dashNumber(edge.averagePlannedRR, 2)}</span>.
            </p>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="surface-inset p-3.5">
                <p className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
                  Ganancia media
                </p>
                <p className="mt-1.5 font-mono text-[19px] font-medium tracking-[-0.035em] text-mint tabular-nums">
                  {dashR(edge.averageWinR)}
                </p>
                <p className="mt-1 text-[10px] text-faint">por operación ganadora</p>
              </div>
              <div className="surface-inset p-3.5">
                <p className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
                  Pérdida media
                </p>
                <p className="mt-1.5 font-mono text-[19px] font-medium tracking-[-0.035em] text-coral tabular-nums">
                  {dashR(edge.averageLossR)}
                </p>
                <p className="mt-1 text-[10px] text-faint">por operación perdedora</p>
              </div>
            </div>

            <div className="mt-4 flex items-start gap-2 text-[10.5px] leading-relaxed text-faint">
              <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <p>
                Payoff = ganancia media / |pérdida media|. El acierto de equilibrio es 1 / (1 +
                payoff); Kelly usa p − (1 − p) / payoff y puede ser negativo si no hay ventaja.
                Las operaciones en Break Even (0R) se contabilizan aparte: ni ganan ni pierden.
              </p>
            </div>
          </div>

          <dl className="grid content-start gap-x-6 sm:grid-cols-2">
            <EdgeDetailRow
              label="Acierto de equilibrio"
              value={dashPercent(edge.breakEvenWinRatePct, 1)}
              hint="1 / (1 + payoff real)"
            />
            <EdgeDetailRow
              label="Margen sobre equilibrio"
              value={signedPp(edge.marginOverBreakEvenPct)}
              hint="Acierto real − acierto de equilibrio"
              tone={signTone(edge.marginOverBreakEvenPct)}
            />
            <EdgeDetailRow
              label="Criterio de Kelly"
              value={dashPercent(edge.kellyPct, 1)}
              hint="Fracción óptima teórica · negativa = sin ventaja"
              tone={signTone(edge.kellyPct)}
            />
            <EdgeDetailRow
              label="Racha ganadora máx."
              value={`${edge.maxWinningStreak} ${plural(edge.maxWinningStreak, "op", "ops")}`}
              hint={streakHint}
            />
            <EdgeDetailRow
              label="Racha perdedora máx."
              value={`${edge.maxLosingStreak} ${plural(edge.maxLosingStreak, "op", "ops")}`}
              hint={streakHint}
            />
            <EdgeDetailRow
              label="Mejor operación"
              value={dashR(edge.bestR)}
              hint="Resultado individual"
              tone={signTone(edge.bestR)}
            />
            <EdgeDetailRow
              label="Peor operación"
              value={dashR(edge.worstR)}
              hint="Resultado individual"
              tone={edge.worstR !== null && edge.worstR < 0 ? "text-coral" : "text-ink"}
            />
            <EdgeDetailRow
              label="R acumulado"
              value={dashR(edge.totalR)}
              hint={`Ganancia bruta ${dashR(edge.grossProfitR)} · pérdida bruta ${dashR(edge.grossLossR)}`}
              tone={signTone(edge.totalR)}
            />
          </dl>
        </div>
      </div>

      <p className="sr-only">Moneda de la cuenta: {currency}.</p>
    </section>
  );
}

/* ========================================================================== */
/*  Curva diaria y riesgo                                                     */
/* ========================================================================== */

function RiskItem({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <p className="text-[10px] font-medium uppercase tracking-[0.07em] text-dim">{label}</p>
      <p className="mt-1.5 font-mono text-[14.5px] font-medium leading-tight tracking-[-0.025em] text-ink tabular-nums">
        {value}
      </p>
      {hint ? <p className="mt-0.5 text-[10px] text-faint">{hint}</p> : null}
    </div>
  );
}

function DailyRiskPanel({ daily, currency }: { daily: DailyAnalytics; currency: string }) {
  return (
    <aside className="surface-card flex h-full flex-col overflow-hidden" aria-labelledby="daily-risk-title">
      <div className="p-5 sm:p-6">
        <p className="eyebrow text-mint">Lectura cuantitativa</p>
        <h3
          id="daily-risk-title"
          className="mt-2 text-[19px] font-semibold tracking-[-0.03em] text-ink"
        >
          Riesgo y consistencia
        </h3>

        <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4">
          <RiskItem label="Días operativos" value={String(daily.tradingDays)} />
          <RiskItem
            label="Días + / − / 0R"
            value={`${daily.positiveDays} / ${daily.negativeDays} / ${daily.flatDays}`}
          />
          <RiskItem label="Promedio diario" value={dashR(daily.averageDailyR)} />
          <RiskItem label="Mediana diaria" value={dashR(daily.medianDailyR)} />
          <RiskItem label="Percentil 5" value={dashR(daily.percentile5DailyR)} />
          <RiskItem
            label="Desv. estándar"
            value={daily.stdDailyR === null ? DASH : `${formatNumber(daily.stdDailyR, 2)} R`}
          />
          <RiskItem
            label="Desv. a la baja"
            value={
              daily.downsideDeviationR === null
                ? DASH
                : `${formatNumber(daily.downsideDeviationR, 2)} R`
            }
          />
          <RiskItem label="Sharpe anual." value={dashNumber(daily.sharpeAnnualized, 2)} />
          <RiskItem label="Sortino anual." value={dashNumber(daily.sortinoAnnualized, 2)} />
          <RiskItem
            label="Drawdown máximo"
            value={`${formatNumber(daily.maxDrawdownR, 2)} R`}
            hint={`${formatCurrency(daily.maxDrawdownUsd, currency)} · ${formatPercent(daily.maxDrawdownPct, { decimals: 2 })}`}
          />
          <RiskItem
            label="Factor recuperación"
            value={dashNumber(daily.recoveryFactor, 2)}
            hint={`${dashNumber(daily.recoveryFactorR, 2)} en R`}
          />
          <RiskItem
            label="Días en drawdown"
            value={dashPercent(daily.pctDaysInDrawdown, 1)}
          />
        </div>
      </div>

      <div className="mt-auto border-t border-line bg-veil-soft px-5 py-3.5 text-[10.5px] leading-[1.65] text-dim sm:px-6">
        Anualización √{daily.annualizationDays} · desviación estándar muestral · desviación a la
        baja sobre MAR 0 · cierres diarios.
      </div>
    </aside>
  );
}

/* ========================================================================== */
/*  Desgloses                                                                 */
/* ========================================================================== */

function WeekendNote({ weekend }: { weekend: PerformanceBucket }) {
  if (weekend.days === 0) {
    return <span>Sin operaciones en fin de semana.</span>;
  }
  return (
    <span>
      Fin de semana (aparte): {weekend.trades} {plural(weekend.trades, "operación", "operaciones")} ·{" "}
      {dashR(weekend.totalR)} · {weekend.days} {plural(weekend.days, "día", "días")}
    </span>
  );
}

function WeekdayPanel({
  buckets,
  weekend,
}: {
  buckets: PerformanceBucket[];
  weekend: PerformanceBucket;
}) {
  const maxAbs = Math.max(...buckets.map((bucket) => Math.abs(bucket.totalR)), 1e-9);

  return (
    <section className="surface-card overflow-hidden p-5 sm:p-6" aria-labelledby="weekday-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow text-faint">Lunes a viernes</p>
          <h3
            id="weekday-title"
            className="mt-1.5 text-[19px] font-semibold tracking-[-0.03em] text-ink"
          >
            Por día de la semana
          </h3>
          <p className="mt-1.5 text-[12px] leading-relaxed text-mist">
            Total R por día; debajo, R medio por día operativo.
          </p>
        </div>
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[13px] border border-mint/15 bg-mint/[0.045] text-mint">
          <CalendarDays className="size-[17px]" strokeWidth={1.75} aria-hidden="true" />
        </span>
      </div>

      <div className="mt-5 space-y-4">
        {buckets.map((bucket) => {
          const hasData = bucket.days > 0 && bucket.totalR !== null;
          const width = hasData ? Math.max(4, (Math.abs(bucket.totalR) / maxAbs) * 100) : 0;
          const valueTone =
            !hasData || bucket.totalR === 0
              ? "text-mist"
              : bucket.totalR > 0
                ? "text-mint"
                : "text-coral";
          const barTone = bucket.totalR >= 0 ? "bg-mint/75" : "bg-coral/75";

          return (
            <div
              key={bucket.key}
              className="grid grid-cols-[58px_minmax(0,1fr)_92px] items-center gap-3"
            >
              <span className="text-[12px] font-semibold text-ink">{bucket.label}</span>
              <div className="h-2 overflow-hidden rounded-full bg-veil-strong" aria-hidden="true">
                {hasData && bucket.totalR !== 0 ? (
                  <div
                    className={cn("h-full rounded-full", barTone)}
                    style={{ width: `${width}%` }}
                  />
                ) : null}
              </div>
              <div className="text-right">
                <p className={cn("font-mono text-[12px] font-medium tabular-nums", valueTone)}>
                  {hasData ? formatR(bucket.totalR) : DASH}
                </p>
                <p className="mt-0.5 whitespace-nowrap text-[9.5px] text-dim">
                  {hasData
                    ? `${dashR(bucket.averageDailyR)}/día · ${bucket.trades} ${plural(bucket.trades, "op", "ops")}`
                    : "Sin operaciones"}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3.5 text-[10.5px] leading-relaxed text-dim">
        <WeekendNote weekend={weekend} />
      </div>
    </section>
  );
}

function PeriodList({
  eyebrow,
  title,
  description,
  buckets,
  emptyText,
  id,
}: {
  eyebrow: string;
  title: string;
  description: string;
  buckets: PerformanceBucket[];
  emptyText: string;
  id: string;
}) {
  return (
    <section className="surface-card overflow-hidden p-5 sm:p-6" aria-labelledby={id}>
      <p className="eyebrow text-faint">{eyebrow}</p>
      <h3 id={id} className="mt-1.5 text-[19px] font-semibold tracking-[-0.03em] text-ink">
        {title}
      </h3>
      <p className="mt-1.5 text-[12px] leading-relaxed text-mist">{description}</p>

      {buckets.length === 0 ? (
        <p className="mt-4 text-[12px] text-dim">{emptyText}</p>
      ) : (
        <div className="no-scrollbar mt-4 max-h-[292px] overflow-y-auto pr-1">
          {buckets.map((bucket) => {
            const hasData = bucket.days > 0;
            return (
              <div
                key={bucket.key}
                className="flex items-center justify-between gap-4 border-t border-line py-2.5 first:border-t-0 first:pt-0"
              >
                <div className="min-w-0">
                  <p
                    className={cn(
                      "truncate text-[12px] font-semibold tracking-[-0.005em]",
                      hasData ? "text-ink" : "text-dim",
                    )}
                  >
                    {bucket.label}
                  </p>
                  <p className="mt-0.5 text-[10px] text-dim">
                    {hasData
                      ? `${bucket.days} ${plural(bucket.days, "día", "días")} · ${bucket.trades} ${plural(bucket.trades, "op", "ops")}`
                      : "Sin operaciones"}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p
                    className={cn(
                      "font-mono text-[12px] font-medium tabular-nums",
                      !hasData
                        ? "text-faint"
                        : bucket.totalR > 0
                          ? "text-mint"
                          : bucket.totalR < 0
                            ? "text-coral"
                            : "text-mist",
                    )}
                  >
                    {hasData ? formatR(bucket.totalR) : DASH}
                  </p>
                  <p className="mt-0.5 whitespace-nowrap text-[9.5px] text-dim">
                    {hasData ? `${dashR(bucket.averageDailyR)}/día` : "—"}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function AssetBreakdownPanel({ assets }: { assets: AssetPerformanceBreakdown[] }) {
  return (
    <section
      className="surface-card overflow-hidden"
      aria-labelledby="asset-breakdown-title"
    >
      <div className="border-b border-line px-5 py-5 sm:px-6">
        <p className="eyebrow text-faint">Por activo</p>
        <h3
          id="asset-breakdown-title"
          className="mt-1.5 text-[19px] font-semibold tracking-[-0.03em] text-ink"
        >
          Rendimiento por activo y sesión
        </h3>
        <p className="mt-1.5 max-w-3xl text-[12px] leading-relaxed text-mist">
          Se conserva el detalle por activo y se separa cada sesión configurada. Si JP225 opera
          en Noche y en Día, verás dos filas con su propia muestra, acierto, expectativa y R neto.
        </p>
      </div>

      {assets.length === 0 ? (
        <p className="px-5 py-6 text-[12px] text-dim sm:px-6">
          Aún no hay operaciones en las sesiones activas de esta cuenta.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left">
            <thead>
              <tr className="border-b border-line bg-veil-soft font-mono text-[9px] uppercase tracking-[0.1em] text-faint">
                <th scope="col" className="px-5 py-3 font-medium sm:px-6">Activo · sesión</th>
                <th scope="col" className="px-3 py-3 text-right font-medium">Ops</th>
                <th scope="col" className="px-3 py-3 text-right font-medium">Acierto</th>
                <th scope="col" className="px-3 py-3 text-right font-medium">Expectativa</th>
                <th scope="col" className="px-3 py-3 text-right font-medium">Profit factor</th>
                <th scope="col" className="px-5 py-3 text-right font-medium sm:px-6">Total R</th>
              </tr>
            </thead>
            <tbody>
              {assets.map((row) => (
                <tr
                  key={row.key}
                  className="border-b border-line last:border-b-0"
                >
                  <td className="px-5 py-3.5 sm:px-6">
                    <p className="font-mono text-[12.5px] font-semibold tracking-[0.005em] text-ink">
                      {formatAssetSessionLabel(row.simbolo, row.sesion, true)}
                    </p>
                    <p className="mt-1 text-[10px] leading-snug text-dim">
                      R:R {formatRR(row.rrObjetivo)} · {sessionOffsetLabel(row.desplazamientoDia)} ·
                      orden {String(row.ordenIntradia).padStart(2, "0")}
                    </p>
                  </td>
                  <td className="px-3 py-3.5 text-right font-mono text-[12px] text-mist tabular-nums">
                    {row.trades}
                  </td>
                  <td className="px-3 py-3.5 text-right font-mono text-[12px] text-mist tabular-nums">
                    {dashPercent(row.winRatePct, 1)}
                  </td>
                  <td
                    className={cn(
                      "px-3 py-3.5 text-right font-mono text-[12px] tabular-nums",
                      signTone(row.expectancyR),
                    )}
                  >
                    {dashR(row.expectancyR)}
                  </td>
                  <td className="px-3 py-3.5 text-right font-mono text-[12px] text-mist tabular-nums">
                    {row.profitFactor === null
                      ? DASH
                      : `${formatNumber(row.profitFactor, 2)}×`}
                  </td>
                  <td
                    className={cn(
                      "px-5 py-3.5 text-right font-mono text-[12.5px] font-semibold tabular-nums sm:px-6",
                      signTone(row.totalR),
                    )}
                  >
                    {formatR(row.totalR)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="border-t border-line bg-veil-soft px-5 py-3 text-[10.5px] leading-relaxed text-dim sm:px-6">
        Solo aparecen sesiones activas en la simulación y con operaciones. Las pausadas quedan
        fuera del cálculo hasta que vuelvas a activarlas.
      </p>
    </section>
  );
}

function SessionBreakdownPanel({
  sessions,
}: {
  sessions: SessionPerformanceBreakdown[];
}) {
  const maxAbsR = Math.max(
    1e-9,
    ...sessions.map((session) => Math.abs(session.totalR)),
  );

  return (
    <section
      className="surface-card overflow-hidden p-5 sm:p-6"
      aria-labelledby="session-breakdown-title"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow text-faint">Sesión / Horario</p>
          <h3
            id="session-breakdown-title"
            className="mt-1.5 text-[19px] font-semibold tracking-[-0.03em] text-ink"
          >
            ¿Qué horario aporta tu R?
          </h3>
          <p className="mt-1.5 max-w-3xl text-[12px] leading-relaxed text-mist">
            Compara el rendimiento de cada etiqueta de sesión y su desplazamiento operativo:
            por ejemplo, Noche +1d frente a Día 0d. Se agrupan todas las sesiones activas que
            comparten horario.
          </p>
        </div>
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[13px] border border-mint/15 bg-mint/[0.045] text-mint">
          <Clock className="size-[17px]" strokeWidth={1.75} aria-hidden="true" />
        </span>
      </div>

      {sessions.length === 0 ? (
        <p className="mt-5 text-[12px] text-dim">
          Aún no hay muestra para comparar sesiones.
        </p>
      ) : (
        <div className="mt-5 grid gap-3 lg:grid-cols-2">
          {sessions.map((session, index) => {
            const barWidth = Math.max(
              4,
              (Math.abs(session.totalR) / maxAbsR) * 100,
            );
            return (
              <article key={session.key} className="surface-inset flex flex-col p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="break-words text-[13px] font-semibold leading-snug tracking-[-0.01em] text-ink">
                      {session.sesion}
                    </h4>
                    <p className="mt-1 font-mono text-[10px] text-mist">
                      {sessionOffsetLabel(session.desplazamientoDia)}
                    </p>
                  </div>
                  {sessions.length > 1 ? (
                    <span className="shrink-0 rounded-full border border-line bg-veil px-2 py-0.5 font-mono text-[9px] text-dim">
                      #{index + 1} por R
                    </span>
                  ) : null}
                </div>

                <p
                  className="mt-2 line-clamp-2 text-[10.5px] leading-relaxed text-dim"
                  title={session.assets.join(" · ")}
                >
                  {session.assets.join(" · ")}
                </p>

                <div className="mt-4 flex items-end justify-between gap-3">
                  <div>
                    <p className="text-[9px] font-medium uppercase tracking-[0.11em] text-faint">
                      Total R
                    </p>
                    <p
                      className={cn(
                        "mt-1 font-mono text-[1.65rem] font-medium leading-none tracking-[-0.05em] tabular-nums",
                        signTone(session.totalR),
                      )}
                    >
                      {formatR(session.totalR)}
                    </p>
                  </div>
                  <p className="pb-0.5 text-right text-[10.5px] leading-relaxed text-dim">
                    {session.trades} {plural(session.trades, "operación", "operaciones")}
                    <br />
                    {session.days} {plural(session.days, "día", "días")} con actividad
                  </p>
                </div>

                <div className="mt-3 h-2 overflow-hidden rounded-full bg-veil-strong" aria-hidden="true">
                  <div
                    className={cn(
                      "h-full rounded-full",
                      session.totalR >= 0 ? "bg-mint/75" : "bg-coral/75",
                    )}
                    style={{ width: `${barWidth}%` }}
                  />
                </div>

                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-3.5 sm:grid-cols-4">
                  <div>
                    <dt className="text-[9.5px] text-dim">Acierto</dt>
                    <dd className="mt-1 font-mono text-[12px] font-medium text-ink tabular-nums">
                      {dashPercent(session.winRatePct, 1)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[9.5px] text-dim">Expectativa</dt>
                    <dd className="mt-1 font-mono text-[12px] font-medium text-ink tabular-nums">
                      {dashR(session.expectancyR)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[9.5px] text-dim">Profit factor</dt>
                    <dd className="mt-1 font-mono text-[12px] font-medium text-ink tabular-nums">
                      {session.profitFactor === null
                        ? DASH
                        : `${formatNumber(session.profitFactor, 2)}×`}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[9.5px] text-dim">Mejor / peor</dt>
                    <dd className="mt-1 whitespace-nowrap font-mono text-[11px] font-medium text-mist tabular-nums">
                      {dashR(session.bestR, 1)} / {dashR(session.worstR, 1)}
                    </dd>
                  </div>
                </dl>
              </article>
            );
          })}
        </div>
      )}

      <p className="mt-4 border-t border-line pt-3.5 text-[10.5px] leading-relaxed text-dim">
        Agrupado por etiqueta de sesión + desplazamiento_dia. El signo y la longitud de la barra
        representan el Total R; las tarjetas se ordenan por R acumulado. Muestra pequeña: interpreta
        la comparación con cautela.
      </p>
    </section>
  );
}

function BreakdownsSection({ analytics }: { analytics: TradingAnalytics }) {
  const { breakdowns } = analytics;

  return (
    <section className="mt-8" aria-labelledby="breakdowns-title">
      <div>
        <p className="eyebrow flex items-center gap-2.5 text-mint">
          <span className="h-px w-5 bg-mint/45" aria-hidden="true" />
          Patrones
        </p>
        <h2
          id="breakdowns-title"
          className="mt-2.5 text-[24px] font-semibold leading-tight tracking-[-0.045em] text-ink sm:text-[28px]"
        >
          Dónde aparece tu ventaja
        </h2>
        <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-mist">
          El mismo diario, mirado por activo, por sesión y horario, por día de la semana, por
          semana de lunes a domingo y por mes.
        </p>
      </div>

      <div className="mt-4 space-y-4">
        <AssetBreakdownPanel assets={breakdowns.byAsset} />
        <SessionBreakdownPanel sessions={breakdowns.bySession} />
      </div>

      <div className="mt-4">
        <MonthlyPerformanceChart
          buckets={breakdowns.byMonth}
          currency={analytics.meta.currency}
        />
      </div>

      <div className="mt-4 grid items-start gap-4 xl:grid-cols-2 xl:gap-5">
        <WeekdayPanel buckets={breakdowns.byWeekday} weekend={breakdowns.weekend} />

        <div className="space-y-4 xl:space-y-5">
          <PeriodList
            id="weekly-title"
            eyebrow="Lunes a domingo"
            title="Semana a semana"
            description="Semanas naturales, con huecos en cero si no hubo actividad."
            buckets={breakdowns.byWeek}
            emptyText="Aún no hay semanas con operaciones."
          />
          <PeriodList
            id="monthly-title"
            eyebrow="Calendario"
            title="Mes a mes"
            description="Del primer al último mes con actividad."
            buckets={breakdowns.byMonth}
            emptyText="Aún no hay meses con operaciones."
          />
        </div>
      </div>
    </section>
  );
}

/* ========================================================================== */
/*  Rachas perdedoras y día siguiente                                         */
/* ========================================================================== */

function LosingStreaksPanel({ streaks }: { streaks: LosingStreakAnalysis }) {
  const maxCount = Math.max(
    1,
    ...streaks.buckets.map((bucket) => Math.max(bucket.realCount, bucket.expectedCount)),
  );

  return (
    <section className="surface-card flex h-full flex-col overflow-hidden p-5 sm:p-6" aria-labelledby="streaks-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow text-faint">Rachas perdedoras</p>
          <h3
            id="streaks-title"
            className="mt-1.5 text-[19px] font-semibold tracking-[-0.03em] text-ink"
          >
            Real vs. esperado
          </h3>
          <p className="mt-1.5 text-[12px] leading-relaxed text-mist">
            Cuántas rachas de cada longitud ocurrieron y cuántas predice el azar con tu
            probabilidad histórica de pérdida.
          </p>
        </div>
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[13px] border border-mint/15 bg-mint/[0.045] text-mint">
          <ShieldCheck className="size-[17px]" strokeWidth={1.75} aria-hidden="true" />
        </span>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 text-[10.5px] text-dim">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-veil px-2.5 py-1">
          <span className="size-1.5 rounded-full bg-mint" aria-hidden="true" />
          Real: {streaks.realRuns} {plural(streaks.realRuns, "racha", "rachas")}
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-veil px-2.5 py-1">
          <span className="size-1.5 rounded-full bg-dim" aria-hidden="true" />
          Esperado: {formatNumber(streaks.expectedRuns, 2)}
        </span>
        <span className="font-mono text-[10px] text-faint">
          q = {streaks.lossProbability === null ? DASH : formatNumber(streaks.lossProbability, 2)}
        </span>
      </div>

      <div className="mt-5 space-y-4">
        {streaks.buckets.map((bucket) => {
          const realWidth = bucket.realCount > 0 ? Math.max(4, (bucket.realCount / maxCount) * 100) : 0;
          const expectedWidth =
            bucket.expectedCount > 0 ? Math.max(3, (bucket.expectedCount / maxCount) * 100) : 0;

          return (
            <div key={bucket.key} className="grid grid-cols-[50px_minmax(0,1fr)] items-start gap-3">
              <p className="pt-0.5 font-mono text-[11px] font-medium text-mist">{bucket.label}</p>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2.5">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-veil-strong" aria-hidden="true">
                    <div className="h-full rounded-full bg-mint/80" style={{ width: `${realWidth}%` }} />
                  </div>
                  <span className="w-5 shrink-0 text-right font-mono text-[11px] font-medium text-ink tabular-nums">
                    {bucket.realCount}
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-veil" aria-hidden="true">
                    <div
                      className="h-full rounded-full bg-dim"
                      style={{ width: `${expectedWidth}%` }}
                    />
                  </div>
                  <span className="w-9 shrink-0 text-right font-mono text-[9.5px] text-dim tabular-nums">
                    {formatNumber(bucket.expectedCount, 2)}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-auto border-t border-line bg-veil-soft px-5 py-3.5 text-[10.5px] leading-[1.65] text-dim sm:px-6">
        Racha = operaciones consecutivas con resultado {"<"} 0R; una ganadora o un 0R la corta. El
        modelo es Bernoulli con q = pérdidas / operaciones; la barra superior es real y la inferior,
        esperada.
      </div>
    </section>
  );
}

function NextDayPanel({ nextDay }: { nextDay: NextDayAnalysis }) {
  return (
    <section className="surface-card flex h-full flex-col overflow-hidden p-5 sm:p-6" aria-labelledby="nextday-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow text-faint">Día siguiente</p>
          <h3
            id="nextday-title"
            className="mt-1.5 text-[19px] font-semibold tracking-[-0.03em] text-ink"
          >
            ¿Qué pasa después?
          </h3>
          <p className="mt-1.5 text-[12px] leading-relaxed text-mist">
            Rendimiento de la siguiente fecha operativa registrada, según cómo cerró la anterior.
          </p>
        </div>
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[13px] border border-mint/15 bg-mint/[0.045] text-mint">
          <ChartNoAxesCombined className="size-[17px]" strokeWidth={1.75} aria-hidden="true" />
        </span>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        {nextDay.buckets.map((bucket) => (
          <article key={bucket.state} className="surface-inset flex flex-col p-4">
            <div className="flex items-start justify-between gap-2">
              <p className="text-[11.5px] font-semibold leading-snug text-ink">{bucket.label}</p>
              <span className="shrink-0 rounded-full border border-line px-2 py-0.5 font-mono text-[9px] text-dim">
                {bucket.occurrences} {plural(bucket.occurrences, "vez", "veces")}
              </span>
            </div>
            <p
              className={cn(
                "mt-4 font-mono text-[1.55rem] font-medium leading-none tracking-[-0.05em] tabular-nums",
                signTone(bucket.averageNextDayR),
              )}
            >
              {dashR(bucket.averageNextDayR)}
            </p>
            <p className="mt-1.5 text-[10px] leading-snug text-faint">R medio del día siguiente</p>
            <div className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-3 text-[10.5px]">
              <span className="text-dim">Días positivos</span>
              <span className="font-mono font-medium text-mist">
                {dashPercent(bucket.positivePct, 1)}
              </span>
            </div>
          </article>
        ))}
      </div>

      <div className="mt-auto flex items-start gap-2 border-t border-line bg-veil-soft px-5 py-3.5 text-[10.5px] leading-[1.65] text-dim sm:px-6">
        <Info className="mt-0.5 size-3.5 shrink-0 text-faint" aria-hidden="true" />
        <span>
          Un día es «siguiente» si es la próxima fecha operativa con operaciones en la serie. Un
          cierre en 0R cuenta como día plano.
        </span>
      </div>
    </section>
  );
}

/* ========================================================================== */
/*  Estado sin muestra                                                        */
/* ========================================================================== */

function EmptyAnalytics({ analytics }: { analytics: TradingAnalytics }) {
  const { meta, accountHealth } = analytics;

  return (
    <section className="surface-card mt-5 overflow-hidden p-6 sm:p-8" aria-labelledby="analytics-empty-title">
      <div className="flex flex-col items-start gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-4">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-mint/15 bg-mint/[0.05] text-mint">
            <ChartNoAxesCombined className="size-5" strokeWidth={1.7} aria-hidden="true" />
          </span>
          <div>
            <p className="eyebrow text-mint">Sin muestra todavía</p>
            <h2
              id="analytics-empty-title"
              className="mt-2 text-[22px] font-semibold leading-tight tracking-[-0.035em] text-ink"
            >
              Tu edge empieza con la primera operación
            </h2>
            <p className="mt-2 max-w-2xl text-[13px] leading-[1.75] text-mist">
              La salud de la cuenta ya está calculada arriba con tus reglas actuales. Cuando
              registres operaciones reales en las sesiones activas, aquí verás el edge, la curva
              diaria, los desgloses por día/semana/mes, las rachas y el análisis de día siguiente.
            </p>
            {meta.excludedInactiveAssetTrades > 0 ? (
              <p className="mt-2 text-[11.5px] leading-relaxed text-gold">
                Hay {meta.excludedInactiveAssetTrades}{" "}
                {plural(meta.excludedInactiveAssetTrades, "operación excluida", "operaciones excluidas")}{" "}
                porque su sesión Activo + Sistema R:R está fuera de la simulación. Actívala en la cuenta para volver a
                incluirlo.
              </p>
            ) : null}
          </div>
        </div>

        <Link href="/" prefetch={true} className="btn-ghost shrink-0 px-4">
          Volver al panel
        </Link>
      </div>
      <p className="mt-5 border-t border-line pt-4 text-[10.5px] leading-relaxed text-dim">
        {meta.includedTrades} operaciones incluidas · {meta.activeAssets.length} sesiones activas ·{" "}
        {meta.bogotaToday} en Bogotá
        {accountHealth.pendingFutureTrades > 0
          ? ` · ${accountHealth.pendingFutureTrades} con fecha operativa futura pendientes`
          : ""}
        .
      </p>
    </section>
  );
}

/* ========================================================================== */
/*  Vista completa                                                            */
/* ========================================================================== */

export function AnalyticsView({ analytics }: { analytics: TradingAnalytics }) {
  const { meta, edge, daily, accountHealth } = analytics;
  const hasTrades = edge.totalOps > 0;

  return (
    <div className="pb-1">
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[10.5px] leading-relaxed text-dim">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-mint" aria-hidden="true" />
          {meta.includedTrades} {plural(meta.includedTrades, "operación incluida", "operaciones incluidas")}
        </span>
        <span className="hidden text-faint sm:inline" aria-hidden="true">
          /
        </span>
        <span>{meta.activeAssets.length} {plural(meta.activeAssets.length, "sesión activa", "sesiones activas")} en simulación</span>
        <span className="hidden text-faint sm:inline" aria-hidden="true">
          /
        </span>
        <span className="inline-flex items-center gap-1.5">
          <CalendarDays className="size-3.5 text-dim" aria-hidden="true" />
          Hoy en Bogotá: {formatDateLong(meta.bogotaToday)}
        </span>
        {meta.excludedInactiveAssetTrades > 0 ? (
          <span className="text-gold">
            · {meta.excludedInactiveAssetTrades} {plural(meta.excludedInactiveAssetTrades, "excluida", "excluidas")} por sesión pausada
          </span>
        ) : null}
        {accountHealth.pendingFutureTrades > 0 ? (
          <span className="text-gold">
            · {accountHealth.pendingFutureTrades} {plural(accountHealth.pendingFutureTrades, "pendiente", "pendientes")} de fecha futura
          </span>
        ) : null}
      </div>

      <SimulationMoneyKpis analytics={analytics} className="mt-4" />

      <HealthSection analytics={analytics} />

      {hasTrades ? (
        <>
          <EdgeSection edge={edge} currency={meta.currency} />

          <section className="mt-8" aria-labelledby="daily-title">
            <div>
              <p className="eyebrow flex items-center gap-2.5 text-mint">
                <span className="h-px w-5 bg-mint/45" aria-hidden="true" />
                Curva y riesgo
              </p>
              <h2
                id="daily-title"
                className="mt-2.5 text-[24px] font-semibold leading-tight tracking-[-0.045em] text-ink sm:text-[28px]"
              >
                La curva, día a día
              </h2>
              <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-mist">
                De dónde sale cada R y cuánto pesa cada jornada en tu equity. Cambia entre R y
                dinero cuando quieras.
              </p>
            </div>

            <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,0.85fr)] xl:gap-5">
              <DailyCapitalChart
                series={daily.series}
                currency={meta.currency}
                violationLevelUsd={accountHealth.total.limitEquityUsd}
                totalLimitPct={accountHealth.total.limitPct}
                drawdownType={accountHealth.total.drawdownType}
              />
              <DailyRiskPanel daily={daily} currency={meta.currency} />
            </div>
          </section>

          <BreakdownsSection analytics={analytics} />

          <section className="mt-8" aria-labelledby="advanced-title">
            <div>
              <p className="eyebrow flex items-center gap-2.5 text-mint">
                <span className="h-px w-5 bg-mint/45" aria-hidden="true" />
                Lectura avanzada
              </p>
              <h2
                id="advanced-title"
                className="mt-2.5 text-[24px] font-semibold leading-tight tracking-[-0.045em] text-ink sm:text-[28px]"
              >
                Rachas y día siguiente
              </h2>
              <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-mist">
                Lo que tu secuencia de resultados dice sobre la persistencia de las pérdidas y el
                comportamiento después de cerrar el día.
              </p>
            </div>

            <div className="mt-4 grid items-stretch gap-4 xl:grid-cols-2 xl:gap-5">
              <LosingStreaksPanel streaks={analytics.losingStreaks} />
              <NextDayPanel nextDay={analytics.nextDay} />
            </div>
          </section>
        </>
      ) : (
        <EmptyAnalytics analytics={analytics} />
      )}
    </div>
  );
}
