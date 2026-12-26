"use client";

import { ChevronDown, WalletCards } from "lucide-react";
import type { ChangeEvent } from "react";
import { AxiSelectBadge } from "@/components/axi/AxiSelectBadge";
import { PropFirmBadge } from "@/components/prop-firm/PropFirmBadge";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { axiSelectBadgeLabel, resolveAxiSelectSettings } from "@/lib/axiSelect";
import {
  propFirmBadgeLabel,
  resolvePropFirmAccountSettings,
} from "@/lib/propFirmAccount";

/**
 * Selector de cuenta activa. Cambia el WorkspaceProvider en memoria y
 * actualiza cookie + `?cuenta=` con history.replaceState: no pide datos al
 * servidor ni provoca una navegación RSC.
 */
export function AccountSwitcher() {
  const { portfolios, activePortfolioId, setActivePortfolio } = useWorkspace();

  if (portfolios.length === 0) return null;

  const selectedId = activePortfolioId ?? portfolios[0]?.id ?? "";
  const selectedPortfolio =
    portfolios.find((portfolio) => portfolio.id === selectedId) ?? null;
  const axiSettings = selectedPortfolio
    ? resolveAxiSelectSettings(selectedPortfolio)
    : null;
  const propFirmSettings = selectedPortfolio
    ? resolvePropFirmAccountSettings(selectedPortfolio)
    : null;

  function handleChange(event: ChangeEvent<HTMLSelectElement>) {
    setActivePortfolio(event.target.value);
  }

  return (
    <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
      <span className="hidden font-mono text-[9px] font-medium uppercase tracking-[0.17em] text-faint sm:block">
        Cuenta activa
      </span>
      <div className="relative flex h-12 w-full min-w-[220px] items-center gap-2.5 rounded-2xl border border-line bg-inset pl-3.5 pr-2 transition-[border-color,box-shadow] duration-150 focus-within:border-mint focus-within:ring-4 focus-within:ring-mint/25 sm:w-auto">
        <WalletCards className="size-4 shrink-0 text-mint" strokeWidth={1.9} aria-hidden="true" />
        <label htmlFor="account-switcher" className="sr-only">
          Cuenta activa
        </label>
        <select
          id="account-switcher"
          value={selectedId}
          onChange={handleChange}
          disabled={portfolios.length <= 1}
          className="h-full min-w-0 flex-1 cursor-pointer appearance-none truncate bg-transparent pr-7 text-[13px] font-semibold tracking-[-0.01em] text-ink outline-none disabled:cursor-default disabled:opacity-100"
        >
          {portfolios.map((portfolio) => (
            <option key={portfolio.id} value={portfolio.id} className="bg-surface text-ink">
              {portfolio.nombre}
            </option>
          ))}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-dim"
          strokeWidth={1.8}
          aria-hidden="true"
        />
      </div>
      {propFirmSettings?.activa ? (
        <PropFirmBadge
          label={propFirmBadgeLabel(propFirmSettings)}
          className="sm:self-end"
        />
      ) : axiSettings?.activa ? (
        <AxiSelectBadge
          label={axiSelectBadgeLabel(axiSettings)}
          className="sm:self-end"
        />
      ) : null}
    </div>
  );
}
