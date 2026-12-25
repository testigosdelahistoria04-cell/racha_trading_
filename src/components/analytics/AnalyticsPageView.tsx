"use client";

import { WalletCards } from "lucide-react";
import Link from "next/link";
import { AnalyticsView } from "@/components/analytics/AnalyticsView";
import { AccountSwitcher } from "@/components/dashboard/AccountSwitcher";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { SimulationAssetChips } from "@/components/simulation/SimulationAssetChips";
import { PageHeader } from "@/components/ui/PageHeader";
import { calculateTradingAnalytics } from "@/lib/tradingAnalytics";

export function AnalyticsPageView() {
  const {
    portfolios,
    assignedPortfolioTrades,
    activeSimulationAssets,
    activePortfolio: selected,
  } = useWorkspace();

  const analytics = selected
    ? calculateTradingAnalytics({
        trades: assignedPortfolioTrades,
        portfolio: selected,
        assets: activeSimulationAssets,
        now: new Date(),
      })
    : null;

  return (
    <div className="pb-1">
      <PageHeader
        eyebrow="Motor estadístico"
        title={
          <>
            Tu ventaja, <span className="text-mint">en números.</span>
          </>
        }
        description="Salud de prop firm, edge por operación, riesgo diario y patrones. Calculado en vivo con tus operaciones reales y los pares Activo + Sistema R:R activos en esta cuenta."
        action={portfolios.length > 0 ? <AccountSwitcher /> : undefined}
      />

      {!selected || !analytics ? (
        <section className="surface-card rise-late mt-7 overflow-hidden" aria-labelledby="analytics-no-account-title">
          <div className="hairline-top" aria-hidden="true" />
          <div className="flex flex-col items-start gap-5 p-6 sm:p-8">
            <span className="flex size-12 items-center justify-center rounded-2xl border border-mint/15 bg-mint/[0.05] text-mint/85">
              <WalletCards className="size-5" strokeWidth={1.7} aria-hidden="true" />
            </span>
            <div>
              <p className="eyebrow text-mint/75">Cuenta pendiente</p>
              <h2
                id="analytics-no-account-title"
                className="mt-2.5 text-[22px] font-semibold tracking-[-0.035em] text-ink"
              >
                El motor necesita una cuenta activa
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-mist">
                No encontramos un portafolio para tu usuario. Vuelve a ejecutar{" "}
                <code className="rounded bg-white/[0.04] px-1.5 py-0.5 font-mono text-[12px] text-mist">
                  schema_supabase.sql
                </code>{" "}
                en el SQL Editor de Supabase y recarga la página.
              </p>
            </div>
            <Link href="/" className="btn-ghost px-4">
              Volver al panel
            </Link>
          </div>
        </section>
      ) : (
        <>
          <SimulationAssetChips key={selected.id} />
          <AnalyticsView analytics={analytics} />
        </>
      )}
    </div>
  );
}
