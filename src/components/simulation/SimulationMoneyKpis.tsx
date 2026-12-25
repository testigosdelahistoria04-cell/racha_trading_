import {
  ArrowDownRight,
  Target,
  TrendingUp,
  WalletCards,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { cn, formatCurrency, formatPercent } from "@/lib/format";
import { riskPercentDecimals } from "@/lib/trading/simulation";
import type { TradingAnalytics } from "@/lib/tradingAnalytics";

function signedMoney(value: number, currency: string): string {
  if (Math.abs(value) < 0.005) return formatCurrency(0, currency);
  return `${value > 0 ? "+" : "\u2212"}${formatCurrency(Math.abs(value), currency)}`;
}

function signedPercent(value: number | null): string {
  if (value === null) return "—";
  const formatted = formatPercent(value, { decimals: 1 });
  return value > 0 ? `+${formatted}` : formatted;
}

/**
 * KPIs en dinero del motor estadístico. Reciben el `analytics` calculado con
 * `simulationPortfolio`, así que cualquier cambio de riesgo o de interés
 * compuesto en vivo se refleja aquí sin tocar Supabase.
 */
export function SimulationMoneyKpis({
  analytics,
  className,
}: {
  analytics: TradingAnalytics;
  className?: string;
}) {
  const { meta, daily } = analytics;
  const currency = meta.currency || "USD";
  const hasTrades = meta.includedTrades > 0;
  const finalEquity = daily.finalEquityUsd;
  const netProfit = daily.netProfitUsd;
  const oneR =
    Math.max(0, meta.interestedCompounded ? finalEquity : meta.capitalBase) *
    meta.riskPerOperation;
  const drawdownUsd = daily.maxDrawdownUsd;
  const drawdownPct = daily.maxDrawdownPct;

  const netTone =
    netProfit > 0 ? "text-mint" : netProfit < 0 ? "text-coral" : "text-ink";
  const drawdownTone = drawdownUsd > 0 ? "text-gold" : "text-ink";

  const cards: Array<{
    label: string;
    value: string;
    hint: ReactNode;
    icon: LucideIcon;
    tone: string;
  }> = [
    {
      label: "Capital actual",
      value: formatCurrency(finalEquity, currency),
      hint: hasTrades
        ? `${signedPercent(daily.netReturnPct)} sobre ${formatCurrency(meta.capitalBase, currency)}`
        : `Capital base ${formatCurrency(meta.capitalBase, currency)}`,
      icon: WalletCards,
      tone: "text-ink",
    },
    {
      label: "Beneficio neto",
      value: signedMoney(netProfit, currency),
      hint: hasTrades
        ? `Resultado acumulado en ${currency}`
        : `Aún sin operaciones incluidas en ${currency}`,
      icon: TrendingUp,
      tone: netTone,
    },
    {
      label: "Valor de 1R",
      value: formatCurrency(oneR, currency),
      hint: `Riesgo ${formatPercent(meta.riskPerOperation, {
        fraction: true,
        decimals: riskPercentDecimals(meta.riskPerOperation * 100),
      })} · ${meta.interestedCompounded ? "interés compuesto" : "sobre capital base"}`,
      icon: Target,
      tone: "text-ink",
    },
    {
      label: "Drawdown máximo",
      value: formatCurrency(drawdownUsd, currency),
      hint: hasTrades ? (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="inline-flex rounded-full border border-gold/20 bg-gold/[0.06] px-2 py-0.5 font-mono text-[10px] font-medium text-gold tabular-nums">
            {formatPercent(drawdownPct, { decimals: 2 })}
          </span>
          <span>desde el máximo de equity</span>
        </span>
      ) : (
        "Aún sin caída registrada"
      ),
      icon: ArrowDownRight,
      tone: drawdownTone,
    },
  ];

  return (
    <section
      aria-label="KPIs en dinero de la simulación en vivo"
      className={cn("grid grid-cols-2 gap-3 xl:grid-cols-4 xl:gap-4", className)}
    >
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <article key={card.label} className="surface-card relative overflow-hidden p-4 sm:p-5">
            <div
              className="pointer-events-none absolute -right-9 -top-9 size-24 rounded-full bg-mint/[0.045] blur-2xl"
              aria-hidden="true"
            />
            <div className="relative flex items-start justify-between gap-2">
              <p className="pt-0.5 text-[11px] font-semibold tracking-[-0.005em] text-mist sm:text-xs">
                {card.label}
              </p>
              <span className="flex size-8 shrink-0 items-center justify-center rounded-[10px] border border-line bg-veil text-mint">
                <Icon className="size-[15px]" strokeWidth={1.85} aria-hidden="true" />
              </span>
            </div>
            <p
              title={card.value}
              className={cn(
                "relative mt-4 whitespace-nowrap font-mono text-[clamp(0.92rem,4.2vw,1.56rem)] font-medium leading-none tracking-[-0.055em] tabular-nums",
                card.tone,
              )}
            >
              {card.value}
            </p>
            <div className="relative mt-2.5 text-[10.5px] leading-snug text-dim sm:text-[11px]">
              {card.hint}
            </div>
          </article>
        );
      })}
    </section>
  );
}
