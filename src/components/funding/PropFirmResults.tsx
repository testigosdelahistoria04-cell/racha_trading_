"use client";

import {
  Banknote,
  CircleCheck,
  CircleDashed,
  CircleX,
  Flag,
  Flame,
  Gauge,
  Hourglass,
  ReceiptText,
  Route,
  ShieldExclamationPoint,
  Trophy,
  type LucideIcon,
} from "lucide-react";
import {
  summarizePropFirmPayoutsByYear,
  type PropFirmConfig,
  type PropFirmOutcome,
  type PropFirmPhaseResult,
  type PropFirmRiskRow,
  type PropFirmSimulation,
} from "@/lib/propFirmSimulator";
import { useState } from "react";
import { PropFirmBalanceChart } from "@/components/funding/PropFirmBalanceChart";
import {
  cn,
  formatCurrency,
  formatDateWithYear,
  formatNumber,
  formatPercent,
  formatR,
} from "@/lib/format";

type ToneName = "mint" | "coral" | "gold" | "neutral";

const TONE: Record<
  ToneName,
  { pill: string; icon: string; text: string; dot: string; border: string; bar: string }
> = {
  mint: {
    pill: "border-mint/30 bg-mint/[0.08] text-mint",
    icon: "border-mint/20 bg-mint/[0.07] text-mint",
    text: "text-mint",
    dot: "bg-mint",
    border: "border-mint/25",
    bar: "bg-mint",
  },
  coral: {
    pill: "border-coral/30 bg-coral/[0.08] text-coral",
    icon: "border-coral/20 bg-coral/[0.07] text-coral",
    text: "text-coral",
    dot: "bg-coral",
    border: "border-coral/25",
    bar: "bg-coral",
  },
  gold: {
    pill: "border-gold/30 bg-gold/[0.08] text-gold",
    icon: "border-gold/20 bg-gold/[0.07] text-gold",
    text: "text-gold",
    dot: "bg-gold",
    border: "border-gold/25",
    bar: "bg-gold",
  },
  neutral: {
    pill: "border-line bg-veil text-mist",
    icon: "border-line bg-veil text-dim",
    text: "text-mist",
    dot: "bg-faint",
    border: "border-line",
    bar: "bg-dim",
  },
};

const OUTCOME_META: Record<
  PropFirmOutcome,
  { title: string; badge: string; tone: ToneName; icon: LucideIcon }
> = {
  fondeada: { title: "Challenge superado", badge: "Fondeada", tone: "mint", icon: Trophy },
  quemada: { title: "Cuenta quemada", badge: "Quemada", tone: "coral", icon: Flame },
  "en-curso": {
    title: "Evaluación en curso",
    badge: "En curso",
    tone: "gold",
    icon: Hourglass,
  },
  "sin-datos": {
    title: "Sin trades en esta selección",
    badge: "Sin datos",
    tone: "neutral",
    icon: CircleDashed,
  },
};

const usd = (value: number): string => formatCurrency(value, "USD");

function points(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return formatPercent(value, { decimals: Number.isInteger(value) ? 0 : 2 });
}

function signedPercent(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return "—";
  const absolute = formatPercent(Math.abs(value), { decimals });
  if (Math.abs(value) < 0.5 * 10 ** -decimals) return absolute;
  return `${value > 0 ? "+" : "−"}${absolute}`;
}

function plural(count: number, one: string, many: string): string {
  return `${formatNumber(count, 0)} ${count === 1 ? one : many}`;
}

function outcomeDescription(simulation: PropFirmSimulation, config: PropFirmConfig): string {
  switch (simulation.outcome) {
    case "fondeada": {
      const intro =
        config.phases === 0
          ? "Acceso directo a la cuenta fondeada."
          : `Fases superadas en ${plural(simulation.totalDaysToFunded ?? 0, "día operativo", "días operativos")}.`;
      const paid =
        simulation.totalWithdrawn > 0
          ? ` Ya fondeado simulamos ${plural(simulation.totalPayouts, "retiro", "retiros")} por ${usd(simulation.totalWithdrawn)} netos.`
          : " La cuenta sigue viva al final del histórico, aunque aún no cierra un ciclo con retiro.";
      return intro + paid;
    }
    case "quemada":
      return simulation.reachedFunded
        ? "La evaluación se superó, pero la cuenta fondeada tocó un límite de drawdown. Se conservan los retiros cobrados antes del quiebre."
        : "La cuenta tocó un límite de drawdown antes de completar la evaluación. Abajo tienes el día exacto, el activo que la provocó y el drawdown alcanzado.";
    case "en-curso":
      return `Con los trades reales disponibles hasta el ${formatDateWithYear(
        simulation.lastTradeDate ?? "",
      )} todavía no se completa la evaluación. Puedes seguir la fase pendiente en la línea de tiempo.`;
    default:
      return "Ningún trade real coincide con el sistema, las sesiones y la fecha de inicio elegidos. Ajusta la selección o amplía el periodo para simular.";
  }
}

function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: string;
}) {
  return (
    <div className="surface-inset min-w-0 px-3 py-2.5">
      <dt className="font-mono text-[8.5px] font-medium uppercase tracking-[0.1em] text-dim">
        {label}
      </dt>
      <dd
        title={value}
        className={cn(
          "mt-1 truncate font-mono text-[17px] font-semibold leading-none tabular-nums tracking-[-0.035em] 2xl:text-[19px]",
          tone ?? "text-ink",
        )}
      >
        {value}
      </dd>
      {sub ? <dd className="mt-1.5 truncate text-[9px] leading-tight text-faint">{sub}</dd> : null}
    </div>
  );
}

function BreachDetail({
  config,
  simulation,
}: {
  config: PropFirmConfig;
  simulation: PropFirmSimulation;
}) {
  const breach = simulation.breach;
  if (!breach) return null;

  const stageLabel = breach.stage === "fondeada" ? "la etapa fondeada" : `la Fase ${breach.phaseNumber ?? 1}`;
  const hitDaily = breach.limitTypes.includes("diaria");
  const hitTotal = breach.limitTypes.includes("total");
  const limitCopy =
    breach.limitTypes.length === 2
      ? "la operación tocó a la vez el límite diario y el total."
      : hitDaily
        ? "la operación tocó el límite de pérdida diaria."
        : "la operación tocó el límite de pérdida total.";

  return (
    <div className="mt-4 rounded-[18px] border border-coral/25 bg-coral/[0.055] p-4">
      <div className="flex items-start gap-2.5">
        <ShieldExclamationPoint
          className="mt-0.5 size-4 shrink-0 text-coral"
          strokeWidth={1.9}
          aria-hidden="true"
        />
        <div className="min-w-0">
          <p className="text-[12.5px] font-semibold leading-snug text-ink">
            Cuenta quemada en {stageLabel} el {formatDateWithYear(breach.date)}
          </p>
          <p className="mt-1 text-[10.5px] leading-snug text-dim">
            Día {breach.tradingDayInStage}{" "}
            {breach.stage === "evaluacion" ? "de la fase" : "de la etapa fondeada"} · {limitCopy}
            {breach.stage === "fondeada" ? " Se conservan los retiros anteriores." : ""}
          </p>
        </div>
      </div>

      <dl className="mt-3.5 grid gap-3 sm:grid-cols-3">
        <div className="min-w-0">
          <dt className="font-mono text-[8.5px] font-medium uppercase tracking-[0.1em] text-dim">
            Activo que la provocó
          </dt>
          <dd
            className="mt-1 truncate font-mono text-[12.5px] font-semibold text-ink"
            title={breach.assetLabel}
          >
            {breach.assetLabel}
          </dd>
          <dd className="mt-0.5 text-[10px] text-dim">
            Operación de {formatR(breach.resultadoR)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="font-mono text-[8.5px] font-medium uppercase tracking-[0.1em] text-dim">
            DD diario alcanzado
          </dt>
          <dd
            className={cn(
              "mt-1 font-mono text-[13px] font-semibold tabular-nums",
              hitDaily ? "text-coral" : "text-mist",
            )}
          >
            {formatPercent(breach.dailyDrawdownPct)}
          </dd>
          <dd className="mt-0.5 text-[10px] text-dim">
            Límite {formatPercent(breach.maxDailyLossPct)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="font-mono text-[8.5px] font-medium uppercase tracking-[0.1em] text-dim">
            DD total alcanzado
          </dt>
          <dd
            className={cn(
              "mt-1 font-mono text-[13px] font-semibold tabular-nums",
              hitTotal ? "text-coral" : "text-mist",
            )}
          >
            {formatPercent(breach.totalDrawdownPct)}
          </dd>
          <dd className="mt-0.5 text-[10px] text-dim">
            {config.totalDdType === "trailing" ? "Trailing" : "Estático"} · límite{" "}
            {formatPercent(breach.maxTotalLossPct)}
          </dd>
        </div>
      </dl>

      <p className="mt-3 border-t border-coral/15 pt-2.5 text-[10px] leading-relaxed text-dim">
        Balance al inicio del día {usd(breach.startOfDayEquity)} → {usd(breach.equityAfter)} ·
        máximo de la etapa {usd(breach.peakEquity)}. La quema se detectó en la operación de{" "}
        {formatR(breach.resultadoR)}; no se procesaron más trades.
      </p>
    </div>
  );
}

function OutcomeHero({
  config,
  simulation,
}: {
  config: PropFirmConfig;
  simulation: PropFirmSimulation;
}) {
  const meta = OUTCOME_META[simulation.outcome];
  const tone = TONE[meta.tone];
  const Icon = meta.icon;
  const daysValue =
    simulation.totalDaysToFunded !== null
      ? formatNumber(simulation.totalDaysToFunded, 0)
      : "—";
  const daysSub =
    simulation.totalDaysToFunded === null
      ? "aún sin fondeo"
      : config.phases === 0
        ? "acceso directo"
        : "días operativos";
  const withdrawalSub =
    simulation.totalRefund > 0
      ? `incluye ${usd(simulation.totalRefund)} de fee`
      : simulation.totalWithdrawn > 0
        ? "ganancia × profit split"
        : "aún sin retiros";

  return (
    <section
      className="surface-card rise overflow-hidden"
      aria-labelledby="fondeo-outcome-title"
      data-outcome={simulation.outcome}
    >
      <div className="hairline-top" aria-hidden="true" />
      <div className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <span
              className={cn(
                "flex size-11 shrink-0 items-center justify-center rounded-[14px] border",
                tone.icon,
              )}
            >
              <Icon className="size-5" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="eyebrow text-mint">Veredicto de la simulación</p>
              <h2
                id="fondeo-outcome-title"
                className="mt-1 text-[26px] font-semibold leading-[1.05] tracking-[-0.045em] text-ink sm:text-[30px]"
              >
                {meta.title}
              </h2>
            </div>
          </div>
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[9px] font-medium uppercase tracking-[0.1em]",
              tone.pill,
            )}
          >
            <span className={cn("size-1.5 rounded-full", tone.dot)} aria-hidden="true" />
            {meta.badge}
          </span>
        </div>

        <p className="mt-3 text-[12.5px] leading-relaxed text-mist sm:text-[13px]">
          {outcomeDescription(simulation, config)}
        </p>

        <dl className="mt-5 grid grid-cols-2 gap-2 2xl:grid-cols-4">
          <Stat
            label="Días hasta fondeo"
            value={daysValue}
            sub={daysSub}
            tone={simulation.reachedFunded ? "text-mint" : undefined}
          />
          <Stat
            label="Retiros simulados"
            value={formatNumber(simulation.totalPayouts, 0)}
            sub="pagos liquidados"
          />
          <Stat
            label="Total neto retirado"
            value={usd(simulation.totalWithdrawn)}
            sub={withdrawalSub}
            tone={simulation.totalWithdrawn > 0 ? "text-mint" : undefined}
          />
          <Stat label="Balance final" value={usd(simulation.finalBalance)} sub="equity al cierre" />
        </dl>

        <BreachDetail config={config} simulation={simulation} />
      </div>
    </section>
  );
}

function MetricBar({
  label,
  valueLabel,
  percent,
  barClass,
}: {
  label: string;
  valueLabel: string;
  percent: number;
  barClass: string;
}) {
  const width = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0));
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[9px] font-medium uppercase tracking-[0.06em] text-dim">{label}</span>
        <span className="whitespace-nowrap font-mono text-[10px] font-semibold tabular-nums text-ink">
          {valueLabel}
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-veil-strong" aria-hidden="true">
        <div
          className={cn("h-full rounded-full transition-[width] duration-300", barClass)}
          style={{ width: `${width}%` }}
        />
      </div>
    </div>
  );
}

function PhaseCard({ phase }: { phase: PropFirmPhaseResult }) {
  const toneName: ToneName =
    phase.status === "aprobada" ? "mint" : phase.status === "quemada" ? "coral" : "gold";
  const tone = TONE[toneName];
  const StatusIcon =
    phase.status === "aprobada" ? CircleCheck : phase.status === "quemada" ? CircleX : CircleDashed;
  const statusLabel =
    phase.status === "aprobada" ? "Aprobada" : phase.status === "quemada" ? "Quemada" : "Pendiente";

  const headline =
    phase.status === "aprobada"
      ? `Aprobada en ${plural(phase.tradingDays, "día operativo", "días operativos")}`
      : phase.status === "quemada"
        ? `Quemada el ${formatDateWithYear(phase.endDate ?? "")}`
        : phase.tradingDays > 0
          ? `En curso · ${plural(phase.tradingDays, "día operativo", "días operativos")}`
          : "Pendiente de iniciar";

  const targetProgress =
    phase.targetPct > 0 ? (phase.gainPct / phase.targetPct) * 100 : 0;
  const daysProgress =
    phase.minTradingDays > 0 ? (phase.tradingDays / phase.minTradingDays) * 100 : 100;
  const start = phase.startDate;
  const end = phase.endDate ?? phase.startDate;

  return (
    <li>
      <article className={cn("rounded-[18px] border bg-inset/60 p-4", tone.border)}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2.5">
            <span
              className={cn(
                "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border font-mono text-[10px] font-semibold",
                tone.icon,
              )}
              aria-hidden="true"
            >
              {phase.number}
            </span>
            <div className="min-w-0">
              <p className="font-mono text-[8px] font-medium uppercase tracking-[0.14em] text-dim">
                Fase {phase.number}
              </p>
              <h3 className="mt-0.5 text-[13.5px] font-semibold leading-snug tracking-[-0.02em] text-ink">
                {headline}
              </h3>
            </div>
          </div>
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[8.5px] font-medium uppercase tracking-[0.09em]",
              tone.pill,
            )}
          >
            <StatusIcon className="size-3" strokeWidth={2} aria-hidden="true" />
            {statusLabel}
          </span>
        </div>

        {start ? (
          <p className="mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[9.5px] text-dim">
            <span className="text-mist">{formatDateWithYear(start)}</span>
            {end && end !== start ? (
              <>
                <span aria-hidden="true">→</span>
                <span className="text-mist">{formatDateWithYear(end)}</span>
              </>
            ) : null}
            <span className="text-faint">
              · {plural(phase.tradesCount, "operación", "operaciones")}
            </span>
          </p>
        ) : null}

        <div className="mt-3.5 grid gap-2.5 sm:grid-cols-2">
          <MetricBar
            label={`Objetivo +${points(phase.targetPct)}`}
            valueLabel={signedPercent(phase.gainPct)}
            percent={targetProgress}
            barClass={tone.bar}
          />
          <MetricBar
            label="Días mínimos"
            valueLabel={
              phase.minTradingDays > 0
                ? `${phase.tradingDays} / ${phase.minTradingDays}`
                : `${phase.tradingDays} días · sin mínimo`
            }
            percent={daysProgress}
            barClass={tone.bar}
          />
        </div>

        {phase.tradesCount > 0 ? (
          <p className="mt-3 border-t border-line/70 pt-2.5 font-mono text-[9.5px] text-dim">
            Balance de fase {usd(phase.startBalance)} → {usd(phase.endBalance ?? phase.startBalance)}
            <span className="text-faint"> · objetivo {usd(phase.targetAmount)}</span>
          </p>
        ) : (
          <p className="mt-3 border-t border-line/70 pt-2.5 text-[10px] leading-snug text-faint">
            {phase.number === 2
              ? "Se activa el día siguiente de aprobar la Fase 1."
              : "Todavía no hay operaciones en esta fase."}
          </p>
        )}
      </article>
    </li>
  );
}

function FundedCard({
  config,
  simulation,
}: {
  config: PropFirmConfig;
  simulation: PropFirmSimulation;
}) {
  const funded = simulation.funded;

  if (!funded) {
    return (
      <li>
        <div className="rounded-[18px] border border-dashed border-line-strong bg-veil-soft p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-line bg-veil text-dim">
                <Flag className="size-3.5" strokeWidth={1.9} aria-hidden="true" />
              </span>
              <div>
                <p className="font-mono text-[8px] font-medium uppercase tracking-[0.14em] text-dim">
                  Etapa 3 · Cuenta fondeada
                </p>
                <h3 className="mt-0.5 text-[13px] font-semibold leading-snug text-mist">
                  Aún no alcanzada
                </h3>
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center rounded-full border border-line px-2.5 py-1 font-mono text-[8.5px] font-medium uppercase tracking-[0.09em] text-dim">
              Por alcanzar
            </span>
          </div>
          <p className="mt-2 text-[10.5px] leading-relaxed text-dim">
            {simulation.burned
              ? "La cuenta se quemó antes de llegar a la etapa fondeada; no se simularon retiros."
              : "Se activa el día siguiente de aprobar la última fase. Desde ese momento corre el calendario de payouts."}
          </p>
        </div>
      </li>
    );
  }

  const burned = funded.status === "quemada";
  const tone = TONE[burned ? "coral" : "mint"];
  const nextCopy = burned
    ? "La etapa fondeada tocó un límite de drawdown. Los retiros cobrados antes del quiebre se conservan en la tabla."
    : config.payoutFrequency === "a-demanda"
      ? `Próximo retiro a demanda: al alcanzar ${usd(funded.onDemandTargetBalance ?? 0)} de balance (+${points(config.onDemandTargetPct)} sobre el capital inicial).`
      : funded.nextPayoutDate
        ? `Próximo corte programado: ${formatDateWithYear(funded.nextPayoutDate)}. Se liquida al cierre del primer día operativo que alcance esa fecha.`
        : "La cuenta fondeada está activa.";

  return (
    <li>
      <article className={cn("rounded-[18px] border bg-inset/60 p-4", tone.border)}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2.5">
            <span
              className={cn(
                "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border",
                tone.icon,
              )}
            >
              <Flag className="size-3.5" strokeWidth={1.9} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="font-mono text-[8px] font-medium uppercase tracking-[0.14em] text-dim">
                Etapa 3 · Cuenta fondeada
              </p>
              <h3 className="mt-0.5 text-[13.5px] font-semibold leading-snug tracking-[-0.02em] text-ink">
                {burned
                  ? "Cuenta fondeada quemada"
                  : simulation.totalPayouts > 0
                    ? `Cuenta fondeada activa · ${plural(simulation.totalPayouts, "retiro", "retiros")}`
                    : "Cuenta fondeada activa · sin retiros aún"}
              </h3>
            </div>
          </div>
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[8.5px] font-medium uppercase tracking-[0.09em]",
              tone.pill,
            )}
          >
            {burned ? (
              <CircleX className="size-3" strokeWidth={2} aria-hidden="true" />
            ) : (
              <CircleCheck className="size-3" strokeWidth={2} aria-hidden="true" />
            )}
            {burned ? "Quemada" : "Activa"}
          </span>
        </div>

        <p className="mt-2.5 font-mono text-[9.5px] text-dim">
          <span className="text-mist">Desde {formatDateWithYear(funded.startDate)}</span>
          {funded.lastTradeDate ? (
            <span> · último trade {formatDateWithYear(funded.lastTradeDate)}</span>
          ) : (
            <span> · aún sin operaciones fondeadas</span>
          )}
        </p>

        <p className="mt-2 text-[11px] leading-relaxed text-mist">{nextCopy}</p>

        <p className="mt-2.5 border-t border-line/70 pt-2.5 font-mono text-[9.5px] text-dim">
          {plural(funded.tradingDays, "día operativo", "días operativos")} en fondeada ·{" "}
          {plural(funded.tradesCount, "operación", "operaciones")} · balance{" "}
          {usd(funded.endBalance)}
        </p>
      </article>
    </li>
  );
}

function PhaseTimeline({
  config,
  simulation,
}: {
  config: PropFirmConfig;
  simulation: PropFirmSimulation;
}) {
  const total = simulation.totalDaysToFunded;
  return (
    <section className="surface-card p-5 sm:p-6" aria-labelledby="fondeo-timeline-title">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-[11px] border border-mint/15 bg-mint/[0.05] text-mint">
            <Route className="size-4" strokeWidth={1.85} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="eyebrow text-mint">Recorrido</p>
            <h2
              id="fondeo-timeline-title"
              className="mt-1 text-[18px] font-semibold tracking-[-0.03em] text-ink sm:text-[20px]"
            >
              Línea de tiempo de aprobación
            </h2>
          </div>
        </div>
        <div
          className={cn(
            "shrink-0 rounded-[16px] border px-3.5 py-2.5",
            simulation.reachedFunded ? "border-mint/25 bg-mint/[0.05]" : "border-line bg-veil-soft",
          )}
        >
          <p className="font-mono text-[8px] font-medium uppercase tracking-[0.12em] text-dim">
            Total hasta fondeo
          </p>
          <p
            className={cn(
              "mt-0.5 font-mono text-[20px] font-semibold leading-none tabular-nums",
              simulation.reachedFunded ? "text-mint" : "text-mist",
            )}
          >
            {total !== null ? formatNumber(total, 0) : "—"}{" "}
            <span className="font-sans text-[9.5px] font-medium tracking-normal text-dim">
              días operativos
            </span>
          </p>
        </div>
      </div>

      <ol className="mt-4 grid gap-2.5">
        {simulation.phases.map((phase) => (
          <PhaseCard key={phase.number} phase={phase} />
        ))}
        <FundedCard config={config} simulation={simulation} />
      </ol>

      <p className="mt-3 text-[10px] leading-relaxed text-faint">
        Un día operativo es una fecha con al menos una operación tuya dentro de la selección.
        Cada fase se evalúa y aprueba al cierre del día; la Fase 2 empieza a operar el día
        siguiente con el capital inicial.
      </p>
    </section>
  );
}

function payoutEmptyMessage(config: PropFirmConfig, simulation: PropFirmSimulation): string {
  if (!simulation.reachedFunded) {
    return simulation.burned
      ? "La cuenta se quemó antes de llegar a la etapa fondeada, así que no hubo retiros."
      : "La cuenta aún no está fondeada. Los retiros aparecen cuando se supera la evaluación.";
  }
  if (simulation.funded?.status === "quemada") {
    return "La cuenta fondeada se quemó antes de cerrar un ciclo con ganancia positiva.";
  }
  if (config.payoutFrequency === "a-demanda") {
    return `Se cobrará al cierre del primer día que alcance ${usd(
      simulation.funded?.onDemandTargetBalance ?? 0,
    )} de balance (+${points(config.onDemandTargetPct)} sobre el capital).`;
  }
  if (simulation.funded?.nextPayoutDate) {
    return `El próximo corte vence el ${formatDateWithYear(
      simulation.funded.nextPayoutDate,
    )}. Solo paga si ese ciclo cierra por encima del capital inicial.`;
  }
  return "Todavía no se completó un ciclo de pago con ganancia positiva.";
}

function payoutFrequencyCopy(config: PropFirmConfig): string {
  if (config.payoutFrequency === "quincenal") return "Cortes cada 14 días";
  if (config.payoutFrequency === "mensual") return "Cortes cada 30 días";
  return `A demanda al +${points(config.onDemandTargetPct)}`;
}

function PayoutsCard({
  config,
  simulation,
}: {
  config: PropFirmConfig;
  simulation: PropFirmSimulation;
}) {
  const annual = summarizePropFirmPayoutsByYear(simulation.payouts);
  const payouts = simulation.payouts;
  const th = "whitespace-nowrap px-2 py-2.5 font-mono text-[8px] font-medium uppercase tracking-[0.08em] text-dim";

  return (
    <section className="surface-card p-5 sm:p-6" aria-labelledby="fondeo-payouts-title">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-[11px] border border-mint/15 bg-mint/[0.05] text-mint">
            <Banknote className="size-4" strokeWidth={1.85} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="eyebrow text-mint">Payouts</p>
            <h2
              id="fondeo-payouts-title"
              className="mt-1 text-[18px] font-semibold tracking-[-0.03em] text-ink sm:text-[20px]"
            >
              Retiros simulados
            </h2>
            <p className="mt-1 text-[10.5px] leading-snug text-dim">
              {payoutFrequencyCopy(config)} · Profit split{" "}
              {points(config.profitSplitPct)}
            </p>
          </div>
        </div>
        <div
          className={cn(
            "shrink-0 self-start rounded-[16px] border px-3.5 py-2.5 text-left sm:text-right",
            payouts.length > 0
              ? "border-mint/25 bg-mint/[0.05]"
              : "border-line bg-veil-soft",
          )}
        >
          <p className="font-mono text-[8px] font-medium uppercase tracking-[0.12em] text-dim">
            Total neto retirado
          </p>
          <p
            className={cn(
              "mt-0.5 font-mono text-[17px] font-semibold leading-none tabular-nums",
              payouts.length > 0 ? "text-mint" : "text-mist",
            )}
          >
            {usd(simulation.totalWithdrawn)}
          </p>
        </div>
      </div>

      {payouts.length === 0 ? (
        <div className="mt-4 flex items-start gap-3 rounded-[18px] border border-dashed border-line-strong bg-veil-soft px-4 py-4">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-[10px] border border-line bg-veil text-dim">
            <Banknote className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[12px] font-semibold text-ink">Todavía no hay retiros simulados</p>
            <p className="mt-1 text-[10.5px] leading-relaxed text-dim">
              {payoutEmptyMessage(config, simulation)}
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className="mt-4 overflow-hidden rounded-[18px] border border-line bg-inset">
            <div
              role="region"
              aria-label="Tabla de retiros simulados"
              tabIndex={0}
              className="max-h-[26rem] overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
            >
              <table className="w-full min-w-[560px] border-collapse text-left text-[10.5px]">
                <caption className="sr-only">
                  Retiros simulados: fecha, ganancia bruta, parte del trader, reembolso, total
                  del retiro y acumulado del año.
                </caption>
                <thead className="sticky top-0 z-10 bg-raised">
                  <tr className="border-b border-line">
                    <th scope="col" className={cn(th, "text-right")}>
                      Nº
                    </th>
                    <th scope="col" className={th}>
                      Fecha
                    </th>
                    <th scope="col" className={cn(th, "text-right")}>
                      Ganancia bruta
                    </th>
                    <th scope="col" className={cn(th, "text-right")}>
                      Tu parte ({points(config.profitSplitPct)})
                    </th>
                    <th scope="col" className={cn(th, "text-right")}>
                      Reembolso
                    </th>
                    <th scope="col" className={cn(th, "text-right")}>
                      Total retiro
                    </th>
                    <th scope="col" className={cn(th, "text-right")}>
                      Acumulado del año
                    </th>
                  </tr>
                </thead>
                <tbody className="font-mono tabular-nums text-mist">
                  {payouts.map((payout) => (
                    <tr
                      key={payout.number}
                      className="border-b border-line/70 transition-colors last:border-b-0 hover:bg-veil-soft"
                    >
                      <td className="whitespace-nowrap px-1.5 py-2.5 text-right text-[9px] text-faint">
                        {payout.number}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-[10px] font-semibold text-ink">
                        {formatDateWithYear(payout.date)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right">
                        {usd(payout.grossProfit)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right text-mint">
                        {usd(payout.traderShare)}
                      </td>
                      <td
                        className={cn(
                          "whitespace-nowrap px-2 py-2.5 text-right",
                          payout.refund > 0 ? "text-gold" : "text-faint",
                        )}
                      >
                        {payout.refund > 0 ? usd(payout.refund) : "—"}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right font-semibold text-ink">
                        {usd(payout.total)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right text-[10px] text-mist">
                        {usd(payout.annualNet)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-raised font-mono text-[10.5px] font-semibold tabular-nums">
                  <tr className="border-t border-line-strong">
                    <td colSpan={2} className="whitespace-nowrap px-2 py-2.5 font-sans text-[10px] font-semibold text-mist">
                      Total simulado
                    </td>
                    <td className="whitespace-nowrap px-2 py-2.5 text-right text-ink">
                      {usd(simulation.grossPayoutProfit)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2.5 text-right text-mint">
                      {usd(simulation.totalTraderShare)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2.5 text-right text-gold">
                      {simulation.totalRefund > 0 ? usd(simulation.totalRefund) : "—"}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2.5 text-right text-ink">
                      {usd(simulation.totalWithdrawn)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2.5 text-right text-faint">—</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          <div className="mt-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="flex items-center gap-2 text-[11.5px] font-semibold text-ink">
                <ReceiptText className="size-3.5 text-mint" strokeWidth={1.85} aria-hidden="true" />
                Resumen anual
              </h3>
              <p className="font-mono text-[8.5px] uppercase tracking-[0.1em] text-dim">
                {plural(payouts.length, "retiro", "retiros")} · {plural(annual.length, "año", "años")}
              </p>
            </div>
            <div className="mt-2 overflow-x-auto rounded-[16px] border border-line bg-inset">
              <table className="w-full min-w-[570px] border-collapse text-left text-[11px]">
                <caption className="sr-only">
                  Total neto retirado por año natural, incluyendo reembolsos de matrícula.
                </caption>
                <thead>
                  <tr className="border-b border-line">
                    <th scope="col" className={th}>
                      Año
                    </th>
                    <th scope="col" className={cn(th, "text-right")}>
                      Retiros
                    </th>
                    <th scope="col" className={cn(th, "text-right")}>
                      Ganancia bruta
                    </th>
                    <th scope="col" className={cn(th, "text-right")}>
                      Tu parte
                    </th>
                    <th scope="col" className={cn(th, "text-right")}>
                      Reembolso
                    </th>
                    <th scope="col" className={cn(th, "text-right")}>
                      Total neto retirado en el año
                    </th>
                  </tr>
                </thead>
                <tbody className="font-mono tabular-nums text-mist">
                  {annual.map((row) => (
                    <tr key={row.year} className="border-b border-line/70 last:border-b-0">
                      <th
                        scope="row"
                        className="whitespace-nowrap px-2 py-2.5 text-left font-mono text-[11px] font-semibold text-ink"
                      >
                        {row.year}
                      </th>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right">
                        {formatNumber(row.payouts, 0)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right">
                        {usd(row.grossProfit)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right text-mint">
                        {usd(row.traderShare)}
                      </td>
                      <td
                        className={cn(
                          "whitespace-nowrap px-2 py-2.5 text-right",
                          row.refund > 0 ? "text-gold" : "text-faint",
                        )}
                      >
                        {row.refund > 0 ? usd(row.refund) : "—"}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right font-semibold text-ink">
                        {usd(row.totalNet)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <p className="mt-3 text-[10px] leading-relaxed text-dim">
        {config.payoutFrequency === "a-demanda"
          ? `A demanda: se liquida al cierre del primer día en que la ganancia sobre el capital inicial alcanza +${points(
              config.onDemandTargetPct,
            )}.`
          : `Los cortes vencen por calendario (${
              config.payoutFrequency === "quincenal" ? "cada 14" : "cada 30"
            } días naturales desde el inicio de la fondeada) y se liquidan al cierre del primer día operativo que alcanza la fecha.`}{" "}
        Si un ciclo cierra en pérdidas o plano no hay retiro y la pérdida se arrastra hasta
        recuperar el capital inicial. Después de cada retiro, el balance y el trailing vuelven al
        capital inicial. El reembolso del fee se suma una sola vez al primer retiro.
      </p>
    </section>
  );
}

function riskResultCopy(simulation: PropFirmSimulation): { label: string; tone: ToneName } {
  switch (simulation.outcome) {
    case "fondeada":
      return { label: "Fondeada", tone: "mint" };
    case "quemada":
      return simulation.breach?.stage === "fondeada"
        ? { label: "Quemada ya fondeada", tone: "coral" }
        : { label: `Quemada · Fase ${simulation.breach?.phaseNumber ?? 1}`, tone: "coral" };
    case "en-curso":
      return { label: "En curso", tone: "gold" };
    default:
      return { label: "Sin datos", tone: "neutral" };
  }
}

type RiskOptimizerMode = "grid" | "evaluation" | "funded";

function compactRiskPct(value: number): string {
  const decimals = Number.isInteger(value)
    ? 0
    : Number.isInteger(value * 10)
      ? 1
      : Number.isInteger(value * 100)
        ? 2
        : 3;
  return `${formatNumber(value, decimals)}%`;
}

function RiskOptimizer({
  config,
  rows,
}: {
  config: PropFirmConfig;
  rows: PropFirmRiskRow[];
}) {
  const [mode, setMode] = useState<RiskOptimizerMode>("grid");
  if (rows.length === 0) return null;

  const sameRisk = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  // En Directo a Fondeada no existe el riesgo de evaluación: si el usuario
  // venía del modo «Varía evaluación», se vuelve a la matriz completa.
  const activeMode: RiskOptimizerMode =
    config.phases === 0 && mode === "evaluation" ? "grid" : mode;
  const visibleRows =
    activeMode === "grid"
      ? rows
      : activeMode === "evaluation"
        ? rows.filter((row) => sameRisk(row.fundedRiskPct, config.fundedRiskPct))
        : rows.filter((row) => sameRisk(row.evaluationRiskPct, config.evaluationRiskPct));
  const noFastest = visibleRows.every((row) => !row.fastest);
  const noHighest = visibleRows.every((row) => !row.highestPayout);
  const th = "whitespace-nowrap px-3 py-2.5 font-mono text-[8px] font-medium uppercase tracking-[0.08em] text-dim";
  const modeOptions: Array<{ id: RiskOptimizerMode; label: string; title: string }> = [
    {
      id: "grid",
      label: "Matriz completa",
      title: "Combina todos los riesgos de evaluación con todos los de fondeada",
    },
    ...(config.phases === 0
      ? []
      : [
          {
            id: "evaluation" as const,
            label: "Varía evaluación",
            title: `Fija el riesgo de fondeada en ${compactRiskPct(
              config.fundedRiskPct,
            )} y varía el de evaluación`,
          },
        ]),
    {
      id: "funded",
      label: "Varía fondeada",
      title: `Fija el riesgo de evaluación en ${compactRiskPct(
        config.evaluationRiskPct,
      )} y varía el de fondeada`,
    },
  ];
  const modeDescription =
    activeMode === "grid"
      ? "Cada fila combina un riesgo de evaluación (Fase 1 y Fase 2) con uno de cuenta fondeada (desde su primer trade)."
      : activeMode === "evaluation"
        ? `Con el riesgo de fondeada fijo en ${compactRiskPct(
            config.fundedRiskPct,
          )}, cambia solo el riesgo de evaluación.`
        : `Con el riesgo de evaluación fijo en ${compactRiskPct(
            config.evaluationRiskPct,
          )}, cambia solo el riesgo de fondeada.`;

  return (
    <section className="surface-card p-5 sm:p-6" aria-labelledby="fondeo-risk-title">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-[11px] border border-mint/15 bg-mint/[0.05] text-mint">
          <Gauge className="size-4" strokeWidth={1.85} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="eyebrow text-mint">Comparativa automática</p>
          <h2
            id="fondeo-risk-title"
            className="mt-1 text-[18px] font-semibold tracking-[-0.03em] text-ink sm:text-[20px]"
          >
            Buscador de riesgo óptimo
          </h2>
          <p className="mt-1 text-[11px] leading-relaxed text-dim">
            Misma selección de activos, reglas, capital y split. {modeDescription}
          </p>
        </div>
      </div>

      <div
        role="group"
        aria-label="Modos del buscador de riesgo"
        className="mt-3 flex flex-wrap gap-1.5"
      >
        {modeOptions.map((option) => {
          const active = activeMode === option.id;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              title={option.title}
              onClick={() => setMode(option.id)}
              className={cn(
                "min-h-9 rounded-full border px-3 font-mono text-[9.5px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                active
                  ? "border-mint/40 bg-mint/[0.1] text-mint"
                  : "border-line bg-veil text-mist hover:border-line-strong hover:text-ink",
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      <div className="mt-3 overflow-x-auto rounded-[18px] border border-line bg-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint" tabIndex={0} role="region" aria-label="Comparativa de doble riesgo: evaluación y cuenta fondeada">
        <table className="w-full min-w-[600px] border-collapse text-left text-[11px]">
          <caption className="sr-only">
            Comparativa del mismo challenge combinando riesgos de evaluación y de cuenta
            fondeada: resultado, días hasta fondeo y total neto retirado.
          </caption>
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className={th}>
                Riesgo evaluación
              </th>
              <th scope="col" className={th}>
                Riesgo fondeada
              </th>
              <th scope="col" className={th}>
                Resultado
              </th>
              <th scope="col" className={cn(th, "text-right")}>
                Días hasta fondeo
              </th>
              <th scope="col" className={cn(th, "text-right")}>
                Total neto retirado
              </th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => {
              const result = riskResultCopy(row.simulation);
              const tone = TONE[result.tone];
              const isCurrent =
                sameRisk(row.evaluationRiskPct, config.evaluationRiskPct) &&
                sameRisk(row.fundedRiskPct, config.fundedRiskPct);
              return (
                <tr
                  key={`${row.evaluationRiskPct}-${row.fundedRiskPct}`}
                  className={cn(
                    "border-b border-line/70 align-top last:border-b-0",
                    row.fastest ? "bg-mint/[0.035]" : isCurrent ? "bg-veil" : "",
                  )}
                >
                  <th scope="row" className="px-3 py-3 text-left align-top font-normal">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={cn(
                          "font-mono text-[13px] font-semibold tabular-nums",
                          isCurrent ? "text-mint" : "text-ink",
                        )}
                      >
                        {compactRiskPct(row.evaluationRiskPct)}
                      </span>
                      {isCurrent ? (
                        <span className="rounded-full border border-mint/30 bg-mint/[0.08] px-1.5 py-0.5 font-mono text-[7.5px] font-medium uppercase tracking-[0.08em] text-mint">
                          Tu combinación
                        </span>
                      ) : null}
                    </span>
                    {row.fastest || row.highestPayout ? (
                      <span className="mt-1.5 flex flex-wrap gap-1">
                        {row.fastest ? (
                          <span className="rounded-full border border-mint/30 bg-mint/[0.08] px-2 py-0.5 text-[8.5px] font-semibold leading-tight text-mint">
                            Más rápida
                          </span>
                        ) : null}
                        {row.highestPayout ? (
                          <span className="rounded-full border border-gold/30 bg-gold/[0.08] px-2 py-0.5 text-[8.5px] font-semibold leading-tight text-gold">
                            Mayor retiro
                          </span>
                        ) : null}
                      </span>
                    ) : null}
                  </th>
                  <td className="px-3 py-3 align-top font-mono text-[13px] font-semibold tabular-nums text-ink">
                    {compactRiskPct(row.fundedRiskPct)}
                  </td>
                  <td className="px-3 py-3 align-top">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 text-[11.5px] font-semibold leading-snug",
                        tone.text,
                      )}
                    >
                      <span
                        className={cn("size-1.5 shrink-0 rounded-full", tone.dot)}
                        aria-hidden="true"
                      />
                      {result.label}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right align-top font-mono text-[12px] font-semibold tabular-nums text-ink">
                    {row.totalDaysToFunded !== null
                      ? formatNumber(row.totalDaysToFunded, 0)
                      : "—"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right align-top">
                    <span
                      className={cn(
                        "font-mono text-[12px] font-semibold tabular-nums",
                        row.totalWithdrawn > 0 ? "text-ink" : "text-faint",
                      )}
                    >
                      {usd(row.totalWithdrawn)}
                    </span>
                    <span className="mt-0.5 block text-[9px] text-dim">
                      {plural(row.totalPayouts, "retiro", "retiros")}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {visibleRows.length === 0 ? (
        <p className="mt-3 text-[10.5px] leading-relaxed text-dim">
          No hay combinaciones para este modo con los riesgos actuales. Prueba «Matriz
          completa».
        </p>
      ) : null}

      <p className="mt-3 text-[10px] leading-relaxed text-dim">
        <span className="font-semibold text-mint">Más rápida</span> = menor tiempo hasta fondeo
        entre las combinaciones que siguen fondeadas al final del histórico.{" "}
        <span className="font-semibold text-gold">Mayor retiro</span> = mayor total neto retirado
        (incluye el reembolso del fee). Las combinaciones que se queman no optan a «más rápida».
        {noFastest
          ? " Ninguna combinación de la lista termina fondeada y viva con este histórico."
          : ""}
        {noHighest ? " Ninguna combinación genera retiros con este histórico." : ""}
      </p>
    </section>
  );
}

export function PropFirmResults({
  config,
  simulation,
  riskRows,
}: {
  config: PropFirmConfig;
  simulation: PropFirmSimulation;
  riskRows: PropFirmRiskRow[];
}) {
  return (
    <div className="rise-late flex min-w-0 flex-col gap-4">
      <OutcomeHero config={config} simulation={simulation} />
      {simulation.outcome !== "sin-datos" ? (
        <>
          <PhaseTimeline config={config} simulation={simulation} />
          <PropFirmBalanceChart config={config} simulation={simulation} />
          <PayoutsCard config={config} simulation={simulation} />
          <RiskOptimizer config={config} rows={riskRows} />
        </>
      ) : null}
      <div className="xl:hidden">
        <a href="#fondeo-configurador" className="btn-ghost w-full">
          Ajustar reglas de la simulación
        </a>
      </div>
    </div>
  );
}
