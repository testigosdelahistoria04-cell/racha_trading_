import { WalletCards } from "lucide-react";
import { AxiSelectBadge } from "@/components/axi/AxiSelectBadge";
import {
  buildAxiSelectProjection,
  formatAxiMultiplier,
  formatAxiProfitShare,
  resolveAxiSelectSettings,
} from "@/lib/axiSelect";
import { cn, formatCurrency } from "@/lib/format";
import type { TradingAnalytics } from "@/lib/tradingAnalytics";
import type { Portfolio } from "@/types/trading";

const MINUS = "\u2212";

function signedMoney(value: number, currency: string): string {
  if (Math.abs(value) < 0.005) return formatCurrency(0, currency);
  return `${value > 0 ? "+" : MINUS}${formatCurrency(Math.abs(value), currency)}`;
}

function toneFor(value: number): string {
  if (value > 0.005) return "text-mint";
  if (value < -0.005) return "text-coral";
  return "text-ink";
}

/**
 * Tarjeta del Panel para cuentas Axi Select. Usa el mismo PnL acumulado del
 * motor estadístico (con la simulación en vivo de riesgo/interés compuesto) y
 * proyecta la Ganancia Neta Retirable estimada. No modifica datos.
 */
export function AxiSelectSummaryCard({
  portfolio,
  analytics,
}: {
  portfolio: Portfolio;
  analytics: TradingAnalytics;
}) {
  const settings = resolveAxiSelectSettings(portfolio);
  const projection = buildAxiSelectProjection(settings, {
    capitalBase: analytics.meta.capitalBase,
    basePnlUsd: analytics.daily.netProfitUsd,
  });
  if (!projection) return null;

  const currency = analytics.meta.currency || portfolio.moneda || "USD";
  const stats: Array<{ label: string; value: string; hint: string; tone: string }> = [
    {
      label: "PnL de la cuenta base",
      value: signedMoney(projection.basePnlUsd, currency),
      hint: "Resultado acumulado de la cuenta",
      tone: toneFor(projection.basePnlUsd),
    },
    {
      label: "Capital de asignación simulado",
      value: formatCurrency(projection.capitalAsignacion, currency),
      hint: `${formatCurrency(analytics.meta.capitalBase, currency)} × ${formatAxiMultiplier(projection.multiplicador)}`,
      tone: "text-ink",
    },
    {
      label: "PnL de asignación",
      value: signedMoney(projection.pnlAsignacion, currency),
      hint: `${signedMoney(projection.basePnlUsd, currency)} × ${formatAxiMultiplier(projection.multiplicador)}`,
      tone: toneFor(projection.pnlAsignacion),
    },
    {
      label: "Ganancia Neta Retirable",
      value: signedMoney(projection.gananciaNetaRetirable, currency),
      hint: `PnL de asignación × ${formatAxiProfitShare(projection.profitShare)}`,
      tone: projection.gananciaNetaRetirable > 0.005 ? "text-mint" : "text-ink",
    },
  ];

  return (
    <section
      aria-labelledby="axi-select-summary-title"
      className="surface-card relative overflow-hidden p-4 sm:p-5"
    >
      <div
        className="pointer-events-none absolute -right-12 -top-12 size-36 rounded-full bg-sky/[0.05] blur-3xl"
        aria-hidden="true"
      />
      <div className="relative flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <p className="eyebrow flex items-center gap-2 text-sky">
            <WalletCards className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
            Axi Select
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <h2
              id="axi-select-summary-title"
              className="min-w-0 max-w-full break-words text-[19px] font-semibold tracking-[-0.03em] text-ink"
            >
              {portfolio.nombre}
            </h2>
            <AxiSelectBadge label={projection.badgeLabel} />
          </div>
          <p className="mt-1.5 max-w-xl text-[11px] leading-relaxed text-dim">
            Proyección con el rendimiento acumulado de la cuenta base y el Profit Share de tu
            fase. Los importes son estimados y no modifican tus operaciones.
          </p>
        </div>

        <div className="shrink-0 rounded-2xl border border-mint/15 bg-mint/[0.05] px-4 py-3.5 lg:min-w-[245px] lg:text-right">
          <p className="font-mono text-[8.5px] font-semibold uppercase tracking-[0.13em] text-dim">
            Ganancia Neta Retirable estimada
          </p>
          <p
            className={cn(
              "mt-1.5 whitespace-nowrap font-mono text-[clamp(1.35rem,5vw,1.9rem)] font-medium leading-none tracking-[-0.05em] tabular-nums",
              projection.gananciaNetaRetirable > 0.005 ? "text-mint" : "text-ink",
            )}
          >
            {signedMoney(projection.gananciaNetaRetirable, currency)}
          </p>
          <p className="mt-1.5 text-[10px] leading-snug text-dim">
            Solo sobre ganancias netas positivas
          </p>
        </div>
      </div>

      <dl className="relative mt-4 grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="min-w-0 rounded-2xl border border-line bg-inset px-3.5 py-3"
          >
            <dt className="text-[10px] font-medium leading-snug text-dim">{stat.label}</dt>
            <dd
              className={cn(
                "mt-1.5 whitespace-nowrap font-mono text-[clamp(0.88rem,3.6vw,1.08rem)] font-medium leading-none tracking-[-0.035em] tabular-nums",
                stat.tone,
              )}
            >
              {stat.value}
            </dd>
            <dd className="mt-1.5 text-[9.5px] leading-snug text-faint">{stat.hint}</dd>
          </div>
        ))}
      </dl>

      {projection.esNegativo ? (
        <p className="relative mt-3 rounded-xl border border-gold/20 bg-gold/[0.055] px-3.5 py-2.5 text-[10.5px] leading-relaxed text-gold">
          {signedMoney(projection.basePnlUsd, currency)} de pérdida en tu cuenta base. En Axi
          Select las pérdidas solo afectan tu cuenta propia; el Profit Share no se aplica sobre
          resultados negativos, así que lo retirable es {formatCurrency(0, currency)}.
        </p>
      ) : (
        <p className="relative mt-3 text-[10px] leading-relaxed text-dim">
          Cálculo: PnL base × multiplicador × Profit Share (solo si el PnL neto es positivo).
        </p>
      )}
    </section>
  );
}
