import { CheckCircle2, Circle, Landmark } from "lucide-react";
import { PropFirmBadge } from "@/components/prop-firm/PropFirmBadge";
import {
  buildPropFirmLiveProgress,
  propFirmPayoutFrequencyLabel,
  type PropFirmDdMeter,
  type PropFirmLiveProgress,
} from "@/lib/propFirmAccount";
import { cn, formatCurrency, formatPercent } from "@/lib/format";
import type { TradingAnalytics } from "@/lib/tradingAnalytics";
import type { Portfolio } from "@/types/trading";

function percentPoints(value: number): string {
  return formatPercent(value, { decimals: Number.isInteger(value) ? 0 : 2 });
}

function money(value: number, currency: string): string {
  return formatCurrency(value, currency);
}

function DdMeterCard({
  title,
  meter,
  currency,
  hint,
}: {
  title: string;
  meter: PropFirmDdMeter;
  currency: string;
  hint: string;
}) {
  const low = meter.remainingPctOfLimit <= 25;
  const tone = meter.breached ? "text-coral" : low ? "text-gold" : "text-ink";
  const bar = meter.breached ? "bg-coral" : low ? "bg-gold" : "bg-mint";
  return (
    <div
      className={cn(
        "min-w-0 rounded-2xl border bg-inset px-3.5 py-3",
        meter.breached ? "border-coral/30" : "border-line",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <dt className="text-[10px] font-medium leading-snug text-dim">{title}</dt>
        {meter.breached ? (
          <span className="shrink-0 rounded-full border border-coral/25 bg-coral/[0.08] px-1.5 py-0.5 font-mono text-[7.5px] font-semibold uppercase tracking-[0.06em] text-coral">
            Límite tocado
          </span>
        ) : null}
      </div>
      <dd
        className={cn(
          "mt-1.5 whitespace-nowrap font-mono text-[clamp(0.95rem,3.8vw,1.16rem)] font-medium leading-none tracking-[-0.035em] tabular-nums",
          tone,
        )}
      >
        {money(meter.remainingUsd, currency)}
      </dd>
      <div
        role="meter"
        aria-label={`${title}: margen restante`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(meter.remainingPctOfLimit)}
        aria-valuetext={`${money(meter.remainingUsd, currency)} de margen restante; límite ${money(meter.limitUsd, currency)}`}
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-veil-strong"
      >
        <span
          className={cn("block h-full rounded-full transition-[width] duration-300", bar)}
          style={{ width: `${meter.remainingPctOfLimit}%` }}
        />
      </div>
      <dd className="mt-1.5 text-[9.5px] leading-relaxed text-dim">{hint}</dd>
    </div>
  );
}

function ProgressBlock({ progress }: { progress: PropFirmLiveProgress }) {
  const { currency, settings } = progress;
  const targetPct = progress.targetPct ?? 0;
  const targetUsd = progress.targetUsd ?? 0;
  const progressWidth = progress.progressPct ?? 0;
  const rawProgress = Math.max(0, progress.progressRawPct ?? 0);
  const minDays = progress.minTradingDays;
  return (
    <div className="relative mt-4 rounded-2xl border border-gold/15 bg-gold/[0.035] px-4 py-4">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1.5">
        <div className="min-w-0">
          <p className="font-mono text-[8.5px] font-semibold uppercase tracking-[0.13em] text-dim">
            Progreso hacia el objetivo · Fase {progress.stage} ({percentPoints(targetPct)})
          </p>
          <p className="mt-1.5 font-mono text-[clamp(1.12rem,4.2vw,1.55rem)] font-medium leading-none tracking-[-0.04em] tabular-nums text-ink">
            {money(progress.profitUsd, currency)}{" "}
            <span className="text-dim">
              / {money(targetUsd, currency)} {currency}
            </span>
          </p>
        </div>
        <p
          className={cn(
            "shrink-0 font-mono text-[11px] font-semibold tabular-nums",
            rawProgress >= 100 ? "text-mint" : "text-gold",
          )}
        >
          {formatPercent(rawProgress, { decimals: 0 })} completado
        </p>
      </div>
      <div
        role="progressbar"
        aria-label={`Progreso de la Fase ${progress.stage}: ${percentPoints(targetPct)} de objetivo`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progressWidth)}
        aria-valuetext={`${money(progress.profitUsd, currency)} de ${money(targetUsd, currency)}, ${formatPercent(rawProgress, { decimals: 0 })} completado`}
        className="mt-3 h-2.5 overflow-hidden rounded-full bg-veil-strong"
      >
        <span
          className={cn(
            "block h-full rounded-full transition-[width] duration-300",
            progressWidth >= 100 ? "bg-mint" : "bg-gold",
          )}
          style={{ width: `${progressWidth}%` }}
        />
      </div>
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 text-[10.5px] font-medium",
            progress.daysMet ? "text-mint" : "text-mist",
          )}
        >
          {progress.daysMet ? (
            <CheckCircle2 className="size-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
          ) : (
            <Circle className="size-3.5 shrink-0" strokeWidth={1.9} aria-hidden="true" />
          )}
          {minDays === 0
            ? "Sin mínimo de días"
            : `${progress.tradingDays}/${minDays} días mínimos`}
        </span>
        <span className="text-[10px] leading-snug text-dim">
          Ganancia actual {formatPercent(progress.profitPct, { decimals: 2 })} · objetivo{" "}
          {percentPoints(targetPct)} · split {percentPoints(settings.profitSplit * 100)}
        </span>
      </div>
      {progress.profitUsd < 0 ? (
        <p className="mt-2 text-[10px] leading-relaxed text-coral">
          La etapa está en pérdida: el progreso hacia el objetivo es 0 %.
        </p>
      ) : null}
    </div>
  );
}

function FundedBlock({ progress }: { progress: PropFirmLiveProgress }) {
  const { currency, settings } = progress;
  const net = progress.netWithdrawableUsd ?? 0;
  return (
    <div className="relative mt-4 flex flex-col gap-3 rounded-2xl border border-mint/20 bg-mint/[0.05] px-4 py-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="font-mono text-[8.5px] font-semibold uppercase tracking-[0.13em] text-dim">
          Ganancia Neta Retirable · Fondeada
        </p>
        <p className="mt-1.5 break-words font-mono text-[clamp(1.55rem,6vw,2.15rem)] font-medium leading-none tracking-[-0.045em] tabular-nums text-mint">
          {money(net, currency)}
        </p>
        <p className="mt-2 max-w-xl text-[10.5px] leading-relaxed text-mist">
          {progress.breached
            ? `Límite de drawdown superado en algún momento de esta etapa: la cuenta queda marcada como quemada y el retiro estimado es $0,00. Ganancia actual ${money(progress.profitUsd, currency)}.`
            : progress.profitUsd > 0
            ? `Ganancia actual ${money(progress.profitUsd, currency)} × ${percentPoints(settings.profitSplit * 100)} Profit Split. Solo se reparte la ganancia positiva.`
            : `Sin ganancia positiva acumulada en esta etapa: todavía no hay retiro estimado. Ganancia actual ${money(progress.profitUsd, currency)}.`}
        </p>
      </div>
      <div className="shrink-0 sm:text-right">
        <p className="font-mono text-[8px] font-semibold uppercase tracking-[0.12em] text-dim">
          Profit Split
        </p>
        <p className="mt-1 font-mono text-[20px] font-medium leading-none tracking-[-0.035em] text-gold">
          {percentPoints(settings.profitSplit * 100)}
        </p>
        <p className="mt-1.5 text-[9.5px] leading-snug text-dim">
          Pago {propFirmPayoutFrequencyLabel(settings.frecuenciaPago).toLowerCase()} · fee{" "}
          {money(settings.feeMonto, currency)}
        </p>
      </div>
    </div>
  );
}

/**
 * Tarjeta del Panel para la cuenta activa de Fondeo CFD. Muestra la insignia
 * con la etapa, el progreso hacia el objetivo de la fase, los DD restantes
 * exactos con su referencia y, si ya está fondeada, la Ganancia Neta Retirable.
 * Todos los datos salen del motor estadístico de la cuenta; no guarda nada.
 */
export function PropFirmSummaryCard({
  portfolio,
  analytics,
  riskPct,
}: {
  portfolio: Portfolio;
  analytics: TradingAnalytics;
  /** Riesgo vigente de la etapa (puntos porcentuales), incluido el simulado en vivo. */
  riskPct?: number;
}) {
  const progress = buildPropFirmLiveProgress(
    portfolio,
    analytics,
    riskPct !== undefined ? { riskPct } : undefined,
  );
  if (!progress) return null;

  const { currency, settings, dailyDd, totalDd } = progress;
  const dailyHint = `Límite ${percentPoints(settings.ddDiarioPct)} sobre el equity de apertura (${money(dailyDd.referenceEquityUsd, currency)}) · usado hoy ${formatPercent(dailyDd.drawdownPct, { decimals: 2 })}.`;
  const totalHint = `Límite ${percentPoints(settings.ddTotalPct)} ${settings.ddTipo === "trailing" ? "trailing sobre el máximo" : "estático sobre el capital"} (${money(totalDd.referenceEquityUsd, currency)}) · usado ${formatPercent(totalDd.drawdownPct, { decimals: 2 })}.`;

  return (
    <section
      aria-labelledby="prop-firm-summary-title"
      className="surface-card relative overflow-hidden p-4 sm:p-5"
    >
      <div
        className="pointer-events-none absolute -right-12 -top-12 size-36 rounded-full bg-gold/[0.05] blur-3xl"
        aria-hidden="true"
      />
      <div className="relative min-w-0">
        <p className="eyebrow flex items-center gap-2 text-gold">
          <Landmark className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
          Cuenta de Fondeo CFD
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <h2
            id="prop-firm-summary-title"
            className="min-w-0 max-w-full break-words text-[19px] font-semibold tracking-[-0.03em] text-ink"
          >
            {portfolio.nombre}
          </h2>
          <PropFirmBadge label={progress.badgeLabel} />
        </div>
        <p className="mt-1.5 max-w-xl text-[11px] leading-relaxed text-dim">
          El progreso se mide desde el inicio de la etapa o ciclo de retiro vigente
          ({progress.cycleStartDate ?? "fecha general"}). Los DD restantes usan las reglas
          guardadas en esta cuenta; no modifican tus operaciones.
        </p>
      </div>

      {progress.isFunded ? (
        <FundedBlock progress={progress} />
      ) : (
        <ProgressBlock progress={progress} />
      )}

      <dl className="relative mt-3 grid grid-cols-1 gap-2.5 min-[430px]:grid-cols-2">
        <DdMeterCard
          title="DD diario restante"
          meter={dailyDd}
          currency={currency}
          hint={dailyHint}
        />
        <DdMeterCard
          title={`DD total restante · ${settings.ddTipo === "trailing" ? "Trailing" : "Estático"}`}
          meter={totalDd}
          currency={currency}
          hint={totalHint}
        />
      </dl>

      <p className="relative mt-3 text-[10px] leading-relaxed text-dim">
        {progress.breached
          ? "El límite de drawdown se tocó en esta etapa: queda latched (persistente) y no se estima retiro aunque el equity se haya recuperado. Reinicia la etapa solo si tu prop firm confirma un ciclo nuevo."
          : progress.isFunded
          ? `Retiro estimado = ganancia positiva del ciclo vigente × ${percentPoints(settings.profitSplit * 100)} Profit Split. No descuenta fee ni impuestos.`
          : `Datos de la etapa: capital ${money(progress.capitalBase, currency)} · equity actual ${money(progress.currentEquityUsd, currency)}.`}
        {settings.feeMonto > 0
          ? ` Fee pagado: ${money(settings.feeMonto, currency)}.`
          : ""}
        {!progress.isFunded
          ? ` Payout ${propFirmPayoutFrequencyLabel(settings.frecuenciaPago).toLowerCase()} una vez fondeada.`
          : ""}
      </p>
    </section>
  );
}
