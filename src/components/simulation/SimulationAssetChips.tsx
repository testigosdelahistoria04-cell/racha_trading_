"use client";

import { Layers, LoaderCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { cn, formatRR } from "@/lib/format";
import { rulePairKey, systemAssetMap } from "@/lib/portfolio/selection";
import {
  formatAssetSessionLabel,
  shouldShowSessionLabel,
} from "@/lib/portfolio/session";
import type { PortfolioRule, System, SystemAsset } from "@/types/trading";

type ChipItem = {
  rule: PortfolioRule;
  system: System;
  symbol: string;
  label: string;
  order: number;
  offset: number;
};

function buildItems(
  rules: readonly PortfolioRule[],
  systems: readonly System[],
  systemAssets: readonly SystemAsset[],
): ChipItem[] {
  const systemsById = new Map(systems.map((system) => [system.id, system]));
  const configuredByPair = systemAssetMap(systemAssets);

  return rules
    .map((rule): ChipItem | null => {
      const system = systemsById.get(rule.system_id);
      if (!system) return null;
      const configured = configuredByPair.get(rulePairKey(rule));
      const symbol = configured?.asset.simbolo ?? "—";
      return {
        rule,
        system,
        symbol,
        label: configured
          ? formatAssetSessionLabel(
              symbol,
              configured.sesion,
              shouldShowSessionLabel(configured, systemAssets),
            )
          : symbol,
        order: configured?.orden_intradia ?? Number.MAX_SAFE_INTEGER,
        offset: configured?.desplazamiento_dia ?? 0,
      };
    })
    .filter((item): item is ChipItem => item !== null)
    .sort(
      (a, b) =>
        Number(a.system.rr_objetivo) - Number(b.system.rr_objetivo) ||
        a.order - b.order ||
        a.label.localeCompare(b.label) ||
        a.rule.id - b.rule.id,
    );
}

/**
 * Interruptores táctiles de `portfolio_rules.incluido_en_simulacion`. Cada chip
 * representa un par (Activo + Sistema R:R). El cambio se aplica de inmediato en
 * WorkspaceProvider y recalcula Panel/Análisis sin recargar la página.
 */
export function SimulationAssetChips({ className }: { className?: string }) {
  const { activePortfolioRules, systems, systemAssets, activePortfolioId, setSimulation } =
    useWorkspace();
  const [savingId, setSavingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const items = useMemo(
    () =>
      activePortfolioId
        ? buildItems(
            activePortfolioRules.filter((rule) => rule.portfolio_id === activePortfolioId),
            systems,
            systemAssets,
          )
        : [],
    [activePortfolioRules, systems, systemAssets, activePortfolioId],
  );

  useEffect(() => {
    setError(null);
  }, [activePortfolioId]);

  if (items.length === 0) return null;

  const busy = savingId !== null;

  async function toggle(item: ChipItem) {
    if (busy || !item.system.activo) return;

    setError(null);
    setSavingId(item.rule.id);
    const result = await setSimulation(item.rule.id, !item.rule.incluido_en_simulacion);
    if (result.error) setError(result.error.message);
    setSavingId(null);
  }

  return (
    <section
          aria-label="Sesiones activo + sistema en la simulación"
      className={cn("surface-card rise-late mt-5 px-4 py-3.5 sm:px-5", className)}
      aria-busy={busy}
    >
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[10px] border border-mint/15 bg-mint/[0.05] text-mint">
            <Layers className="size-[15px]" strokeWidth={1.85} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="eyebrow text-mint">Simulador en vivo</p>
            <p className="mt-1 text-[11.5px] leading-snug text-mist">
              Toca una sesión Activo + Sistema R:R para incluirla o sacarla de los KPIs, la
              simulación, la salud y las gráficas de esta cuenta.
            </p>
          </div>
        </div>

        <div
          role="group"
          aria-label="Activar o desactivar sesiones activo + sistema en la simulación"
          className="flex flex-wrap gap-2 xl:justify-end"
        >
          {items.map((item) => {
            const systemActive = item.system.activo;
            const active = item.rule.incluido_en_simulacion && systemActive;
            const isSavingThis = savingId === item.rule.id;
            const systemLabel = formatRR(item.system.rr_objetivo);

            return (
              <button
                key={item.rule.id}
                type="button"
                aria-pressed={active}
                aria-label={`${item.label} en ${item.system.nombre}: ${
                  active ? "incluido" : "excluido"
                } de la simulación. Tocar para ${active ? "excluir" : "incluir"}.`}
                title={`${item.label} · ${item.system.nombre}${
                  systemActive ? "" : " · sistema pausado"
                }`}
                disabled={busy || !systemActive}
                onClick={() => toggle(item)}
                className={cn(
                  "inline-flex min-h-10 items-center gap-2 rounded-full border px-3 py-2 text-[12px] font-semibold transition-colors duration-150",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:cursor-not-allowed",
                  active
                    ? "border-mint/35 bg-mint/[0.09] text-mint hover:border-mint/50"
                    : "border-line bg-inset text-dim hover:border-line-strong hover:text-mist",
                  !systemActive && "opacity-55",
                  isSavingThis && "opacity-70",
                )}
              >
                {isSavingThis ? (
                  <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <span
                    className={cn("size-1.5 rounded-full", active ? "bg-mint" : "bg-faint")}
                    aria-hidden="true"
                  />
                )}
                <span className="font-mono tracking-[0.02em]">{item.label}</span>
                <span
                  className={cn(
                    "rounded-full border px-1.5 py-0.5 font-mono text-[8.5px] font-medium uppercase tracking-[0.05em]",
                    active ? "border-mint/25 text-mint" : "border-line text-dim",
                  )}
                >
                  {systemLabel}
                </span>
                <span className="font-mono text-[9px] font-medium uppercase tracking-[0.08em] opacity-60">
                  {!systemActive ? "Pausado" : active ? "Dentro" : "Fuera"}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {error ? (
        <p role="alert" className="mt-3 text-[11.5px] leading-relaxed text-coral">
          {error}
        </p>
      ) : null}
    </section>
  );
}
