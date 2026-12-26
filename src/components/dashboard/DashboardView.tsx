"use client";

import { WalletCards } from "lucide-react";
import Link from "next/link";
import { DailyCapitalChart } from "@/components/analytics/DailyCapitalChart";
import { HealthSection } from "@/components/analytics/AnalyticsView";
import { AxiSelectSummaryCard } from "@/components/axi/AxiSelectSummaryCard";
import { PropFirmSummaryCard } from "@/components/prop-firm/PropFirmSummaryCard";
import { AccountAssetsCard } from "@/components/dashboard/AccountAssetsCard";
import { AccountDnaCard } from "@/components/dashboard/AccountDnaCard";
import { AccountStartDateBadge } from "@/components/dashboard/AccountStartDateBadge";
import { AccountSwitcher } from "@/components/dashboard/AccountSwitcher";
import { MetricsGrid } from "@/components/dashboard/MetricsGrid";
import { RecentTradesCard } from "@/components/dashboard/RecentTradesCard";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { LiveRiskControl } from "@/components/simulation/LiveRiskControl";
import { SimulationAssetChips } from "@/components/simulation/SimulationAssetChips";
import { SimulationMoneyKpis } from "@/components/simulation/SimulationMoneyKpis";
import { QuickTradeButton } from "@/components/trades/QuickTradeControls";
import { PageHeader } from "@/components/ui/PageHeader";
import { calculateTradingMetrics, toMetricTrades } from "@/lib/trading/metrics";
import { calculateTradingAnalytics } from "@/lib/tradingAnalytics";

export function DashboardView() {
  const {
    portfolioTrades,
    assignedPortfolioTrades,
    activePortfolioRules,
    activeSimulationAssets,
    systems,
    systemAssets,
    activePortfolio: selected,
    simulationPortfolio,
    simulationRiskFraction,
    isSimulationDirty,
  } = useWorkspace();

  // KPIs y curva del panel: solo las operaciones que hoy alimentan la cuenta,
  // es decir, las que coinciden con sus pares (sistema + activo) activos.
  const metrics = calculateTradingMetrics(toMetricTrades(portfolioTrades));

  const analytics = selected
    ? calculateTradingAnalytics({
        // La entrada incluye los pares asignados aunque estén pausados para que
        // el motor pueda informar cuántas operaciones quedan fuera.
        trades: assignedPortfolioTrades,
        portfolio: simulationPortfolio ?? selected,
        assets: activeSimulationAssets,
        now: new Date(),
      })
    : null;

  return (
    <div className="pb-1">
      <PageHeader
        eyebrow="Panel general"
        title={
          <>
            Tu proceso, <span className="text-mint">en claro.</span>
          </>
        }
        description="Una lectura honesta de tu diario: solo lo que registras, sin ruido ni datos de ejemplo."
        action={
          <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:items-end">
            <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:items-center">
              <QuickTradeButton />
              <AccountSwitcher />
            </div>
            <AccountStartDateBadge />
          </div>
        }
      />

      {selected ? <SimulationAssetChips key={selected.id} /> : null}
      {selected ? <LiveRiskControl key={`live-risk-${selected.id}`} /> : null}

      {!selected || !analytics ? (
        <section className="surface-card rise-late mt-7 overflow-hidden" aria-labelledby="no-account-title">
          <div className="hairline-top" aria-hidden="true" />
          <div className="flex flex-col items-start gap-5 p-6 sm:p-8">
            <span className="flex size-12 items-center justify-center rounded-2xl border border-mint/15 bg-mint/[0.05] text-mint">
              <WalletCards className="size-5" strokeWidth={1.7} aria-hidden="true" />
            </span>
            <div>
              <p className="eyebrow text-mint">Cuenta pendiente</p>
              <h2
                id="no-account-title"
                className="mt-2.5 text-[22px] font-semibold tracking-[-0.035em] text-ink"
              >
                Aún no hay una cuenta en este espacio
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-mist">
                Crea tu primera cuenta desde{" "}
                <Link href="/cuentas" className="text-mint underline decoration-mint/30 underline-offset-2 hover:text-mint-bright">
                  Cuentas
                </Link>{" "}
                o vuelve a ejecutar{" "}
                <code className="rounded bg-veil-strong px-1.5 py-0.5 font-mono text-[12px] text-mist">
                  schema_supabase.sql
                </code>{" "}
                en el SQL Editor de Supabase y recarga la página.
              </p>
            </div>
            <Link href="/cuentas" className="btn-ghost px-4">
              Ir a Cuentas
            </Link>
          </div>
        </section>
      ) : (
        <div className="mt-4 space-y-4 sm:mt-5 sm:space-y-5">
          <SimulationMoneyKpis analytics={analytics} />

          <PropFirmSummaryCard
            portfolio={simulationPortfolio ?? selected}
            analytics={analytics}
            riskPct={simulationRiskFraction * 100}
          />

          <AxiSelectSummaryCard
            portfolio={simulationPortfolio ?? selected}
            analytics={analytics}
          />

          <MetricsGrid metrics={metrics} />

          <HealthSection analytics={analytics} />

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.62fr)_minmax(310px,0.88fr)] xl:gap-5">
            <DailyCapitalChart
              series={analytics.daily.series}
              currency={analytics.meta.currency || "USD"}
              violationLevelUsd={analytics.accountHealth.total.limitEquityUsd}
              totalLimitPct={analytics.accountHealth.total.limitPct}
              drawdownType={analytics.accountHealth.total.drawdownType}
            />
            <AccountDnaCard
              portfolio={simulationPortfolio ?? selected}
              simulated={isSimulationDirty}
            />
          </div>

          <div className="grid gap-4 xl:grid-cols-2 xl:gap-5">
            <AccountAssetsCard
              rules={activePortfolioRules}
              systems={systems}
              systemAssets={systemAssets}
            />
            <RecentTradesCard
              trades={portfolioTrades}
              historyHref={`/historial?cuenta=${encodeURIComponent(selected.id)}`}
            />
          </div>
        </div>
      )}
    </div>
  );
}
