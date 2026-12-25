import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { cn, formatRR } from "@/lib/format";
import { rulePairKey, systemAssetMap } from "@/lib/portfolio/selection";
import {
  formatAssetSessionLabel,
  shouldShowSessionLabel,
} from "@/lib/portfolio/session";
import type { PortfolioRule, System, SystemAsset } from "@/types/trading";

type AccountAssetsCardProps = {
  rules: PortfolioRule[];
  systems: System[];
  systemAssets: SystemAsset[];
};

/**
 * Pares activo + sistema configurados en la cuenta activa. Una misma cuenta
 * puede combinar varios sistemas R:R; se muestra cada regla por separado.
 */
export function AccountAssetsCard({ rules, systems, systemAssets }: AccountAssetsCardProps) {
  const systemsById = new Map(systems.map((system) => [system.id, system]));
  const configuredByPair = systemAssetMap(systemAssets);
  const items = rules
    .map((rule) => {
      const system = systemsById.get(rule.system_id);
      const configured = configuredByPair.get(rulePairKey(rule));
      if (!system || !configured) return null;
      return { rule, system, configured };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort(
      (a, b) =>
        Number(a.system.rr_objetivo) - Number(b.system.rr_objetivo) ||
        a.configured.orden_intradia - b.configured.orden_intradia ||
        a.configured.asset.simbolo.localeCompare(b.configured.asset.simbolo) ||
        a.configured.sesion.localeCompare(b.configured.sesion),
    );

  return (
    <section
      className="surface-card flex h-full flex-col overflow-hidden"
      aria-labelledby="account-assets-title"
    >
      <div className="flex items-start justify-between gap-4 px-5 pb-3 pt-5 sm:px-6 sm:pt-6">
        <div>
          <p className="eyebrow text-mint">Universo</p>
          <h2
            id="account-assets-title"
            className="mt-2 text-[19px] font-semibold tracking-[-0.03em] text-ink"
          >
            Pares de la cuenta
          </h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-mist">
            Qué combinaciones de activo y sistema R:R alimentan esta cuenta.
          </p>
        </div>

        <Link
          href="/cuentas"
          prefetch={true}
          className="group inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-[11px] font-semibold text-mist transition-colors duration-150 hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
        >
          Reglas
          <ArrowUpRight
            className="size-3.5 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
            strokeWidth={1.9}
            aria-hidden="true"
          />
        </Link>
      </div>

      {items.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 py-9 text-center">
          <p className="text-[13.5px] font-semibold text-ink">Sin pares asignados</p>
          <p className="mt-2 max-w-[260px] text-xs leading-relaxed text-dim">
            Esta cuenta todavía no tiene combinaciones activo + sistema asignadas.
          </p>
        </div>
      ) : (
        <ul className="mt-1 px-5 sm:px-6">
            {items.map(({ rule, system, configured }) => {
              const isActive = rule.incluido_en_simulacion && system.activo;
              const displayLabel = formatAssetSessionLabel(
                configured.asset.simbolo,
                configured.sesion,
                shouldShowSessionLabel(configured, systemAssets),
              );
            const offsetLabel =
              configured.desplazamiento_dia === 1 ? "Día siguiente" : "Mismo día";

            return (
              <li
                key={rule.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-2.5 border-t border-line py-[0.9rem] first:border-t-0"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span
                    className={cn(
                      "flex size-9 shrink-0 items-center justify-center rounded-[11px] border font-mono text-[10px] font-medium tabular-nums",
                      isActive
                        ? "border-mint/15 bg-mint/[0.055] text-mint"
                        : "border-line bg-veil text-dim",
                    )}
                    title={`Orden intradía ${configured.orden_intradia} en ${system.nombre}`}
                  >
                    {String(configured.orden_intradia).padStart(2, "0")}
                  </span>
                  <div className="min-w-0">
                    <p className="font-mono text-[13px] font-semibold tracking-[0.005em] text-ink">
                      {displayLabel}
                    </p>
                    <p className="mt-0.5 text-[10.5px] text-dim">
                      {system.nombre}{" "}
                      <span className="text-mist">· R:R {formatRR(system.rr_objetivo)}</span>
                    </p>
                  </div>
                </div>

                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-medium",
                    isActive
                      ? "border-line bg-veil text-mist"
                      : "border-gold/15 bg-gold/[0.05] text-gold",
                  )}
                >
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      isActive ? "bg-mint" : "bg-gold/70",
                    )}
                    aria-hidden="true"
                  />
                  {!system.activo ? "Sistema pausado" : isActive ? offsetLabel : "Pausado"}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-auto border-t border-line bg-veil-soft px-5 py-3.5 text-[11px] leading-[1.6] text-dim sm:px-6">
        El orden intradía es propio de cada par activo + sistema. Pausar un par no borra sus
        operaciones de la Bitácora.
      </div>
    </section>
  );
}
