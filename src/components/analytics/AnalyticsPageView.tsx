"use client";

import { Dices, GitCompareArrows, WalletCards } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { AnalyticsView } from "@/components/analytics/AnalyticsView";
import { MonteCarloPanel } from "@/components/analytics/MonteCarloPanel";
import { SystemComparator } from "@/components/analytics/SystemComparator";
import { AccountSwitcher } from "@/components/dashboard/AccountSwitcher";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { LiveRiskControl } from "@/components/simulation/LiveRiskControl";
import { SimulationAssetChips } from "@/components/simulation/SimulationAssetChips";
import { PageHeader } from "@/components/ui/PageHeader";
import { cn } from "@/lib/format";
import { calculateTradingAnalytics } from "@/lib/tradingAnalytics";

type AnalyticsMode = "account" | "compare" | "montecarlo";

export function AnalyticsPageView() {
  const {
    portfolios,
    assignedPortfolioTrades,
    activeSimulationAssets,
    activePortfolio: selected,
    simulationPortfolio,
  } = useWorkspace();

  const [mode, setMode] = useState<AnalyticsMode>("account");
  const [compareMounted, setCompareMounted] = useState(false);
  const [montecarloMounted, setMontecarloMounted] = useState(false);

  function showMode(nextMode: AnalyticsMode) {
    if (nextMode === "compare") setCompareMounted(true);
    if (nextMode === "montecarlo") setMontecarloMounted(true);
    setMode(nextMode);
  }

  const analytics = selected
    ? calculateTradingAnalytics({
        trades: assignedPortfolioTrades,
        portfolio: simulationPortfolio ?? selected,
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
        description="Salud de la cuenta, edge por operación, riesgo diario y patrones. Compara tus sistemas R:R lado a lado o simula 1.000 futuros con Montecarlo para medir la probabilidad de meta y de ruina. Calculado en vivo con tus datos y la Bitácora Maestra."
        action={portfolios.length > 0 ? <AccountSwitcher /> : undefined}
      />

      {selected && analytics ? (
        <>
          <SimulationAssetChips key={`assets-${selected.id}`} />
          <LiveRiskControl key={`live-risk-${selected.id}`} />
        </>
      ) : null}

      <div className="surface-card mt-6 p-1.5" role="group" aria-label="Vista de análisis">
        <div className="grid gap-1.5 sm:grid-cols-3">
          <button
            type="button"
            aria-pressed={mode === "account"}
            onClick={() => showMode("account")}
            className={cn(
              "flex min-h-[62px] items-center gap-3 rounded-[18px] border px-3.5 py-3 text-left transition-colors duration-150",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
              mode === "account"
                ? "border-mint/25 bg-mint/[0.07]"
                : "border-transparent hover:bg-veil",
            )}
          >
            <span
              className={cn(
                "flex size-9 shrink-0 items-center justify-center rounded-xl border",
                mode === "account"
                  ? "border-mint/20 bg-mint/[0.08] text-mint"
                  : "border-line bg-veil text-dim",
              )}
            >
              <WalletCards className="size-4" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span
                className={cn(
                  "block text-[13px] font-semibold tracking-[-0.015em]",
                  mode === "account" ? "text-ink" : "text-mist",
                )}
              >
                Análisis de Cuenta
              </span>
              <span className="mt-0.5 block text-[10.5px] leading-snug text-dim">
                Salud, edge, curva y patrones de la cuenta activa
              </span>
            </span>
          </button>

          <button
            type="button"
            aria-pressed={mode === "compare"}
            onClick={() => showMode("compare")}
            className={cn(
              "flex min-h-[62px] items-center gap-3 rounded-[18px] border px-3.5 py-3 text-left transition-colors duration-150",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
              mode === "compare"
                ? "border-mint/25 bg-mint/[0.07]"
                : "border-transparent hover:bg-veil",
            )}
          >
            <span
              className={cn(
                "flex size-9 shrink-0 items-center justify-center rounded-xl border",
                mode === "compare"
                  ? "border-mint/20 bg-mint/[0.08] text-mint"
                  : "border-line bg-veil text-dim",
              )}
            >
              <GitCompareArrows className="size-4" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span
                className={cn(
                  "block text-[13px] font-semibold leading-snug tracking-[-0.015em]",
                  mode === "compare" ? "text-ink" : "text-mist",
                )}
              >
                Comparador de Sistemas{" "}
                <span className="font-mono text-[10px] font-medium tracking-normal text-dim">
                  (1:0.5 vs 1:0.75)
                </span>
              </span>
              <span className="mt-0.5 block text-[10.5px] leading-snug text-dim">
                Dos sistemas frente a frente, en R y por activo
              </span>
            </span>
          </button>

          <button
            type="button"
            aria-pressed={mode === "montecarlo"}
            onClick={() => showMode("montecarlo")}
            className={cn(
              "flex min-h-[62px] items-center gap-3 rounded-[18px] border px-3.5 py-3 text-left transition-colors duration-150",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
              mode === "montecarlo"
                ? "border-mint/25 bg-mint/[0.07]"
                : "border-transparent hover:bg-veil",
            )}
          >
            <span
              className={cn(
                "flex size-9 shrink-0 items-center justify-center rounded-xl border",
                mode === "montecarlo"
                  ? "border-mint/20 bg-mint/[0.08] text-mint"
                  : "border-line bg-veil text-dim",
              )}
            >
              <Dices className="size-4" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span
                className={cn(
                  "block text-[13px] font-semibold leading-snug tracking-[-0.015em]",
                  mode === "montecarlo" ? "text-ink" : "text-mist",
                )}
              >
                Montecarlo
              </span>
              <span className="mt-0.5 block text-[10.5px] leading-snug text-dim">
                1.000 futuros: probabilidad de meta y de ruina
              </span>
            </span>
          </button>
        </div>
      </div>

      <div hidden={mode !== "account"}>
        {!selected || !analytics ? (
          <section className="surface-card rise-late mt-7 overflow-hidden" aria-labelledby="analytics-no-account-title">
            <div className="hairline-top" aria-hidden="true" />
            <div className="flex flex-col items-start gap-5 p-6 sm:p-8">
              <span className="flex size-12 items-center justify-center rounded-2xl border border-mint/15 bg-mint/[0.05] text-mint">
                <WalletCards className="size-5" strokeWidth={1.7} aria-hidden="true" />
              </span>
              <div>
                <p className="eyebrow text-mint">Cuenta pendiente</p>
                <h2
                  id="analytics-no-account-title"
                  className="mt-2.5 text-[22px] font-semibold tracking-[-0.035em] text-ink"
                >
                  El motor necesita una cuenta activa
                </h2>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-mist">
                  No encontramos un portafolio para tu usuario. Vuelve a ejecutar{" "}
                  <code className="rounded bg-veil-strong px-1.5 py-0.5 font-mono text-[12px] text-mist">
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
          <AnalyticsView analytics={analytics} />
        )}
      </div>

      {compareMounted ? (
        <div hidden={mode !== "compare"} className="mt-5">
          <SystemComparator />
        </div>
      ) : null}

      {montecarloMounted ? (
        <div hidden={mode !== "montecarlo"} className="mt-5">
          {selected && analytics ? (
            <MonteCarloPanel
              key={selected.id}
              analytics={analytics}
              trades={assignedPortfolioTrades}
              portfolio={simulationPortfolio ?? selected}
              assets={activeSimulationAssets}
            />
          ) : (
            <section
              className="surface-card rise-late overflow-hidden"
              aria-labelledby="montecarlo-no-account-title"
            >
              <div className="hairline-top" aria-hidden="true" />
              <div className="flex flex-col items-start gap-5 p-6 sm:p-8">
                <span className="flex size-12 items-center justify-center rounded-2xl border border-mint/15 bg-mint/[0.05] text-mint">
                  <Dices className="size-5" strokeWidth={1.7} aria-hidden="true" />
                </span>
                <div>
                  <p className="eyebrow text-mint">Cuenta pendiente</p>
                  <h2
                    id="montecarlo-no-account-title"
                    className="mt-2.5 text-[22px] font-semibold tracking-[-0.035em] text-ink"
                  >
                    El simulador necesita una cuenta activa
                  </h2>
                  <p className="mt-2 max-w-xl text-sm leading-relaxed text-mist">
                    Crea o activa una cuenta para que Montecarlo use su capital base, riesgo,
                    interés compuesto y límite de drawdown máximo. También puedes simular con
                    parámetros manuales cuando haya una cuenta seleccionada.
                  </p>
                </div>
                <Link href="/cuentas" className="btn-ghost px-4">
                  Ir a Cuentas
                </Link>
              </div>
            </section>
          )}
        </div>
      ) : null}
    </div>
  );
}
