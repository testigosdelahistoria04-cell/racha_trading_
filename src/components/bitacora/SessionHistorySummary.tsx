"use client";

import { X } from "lucide-react";
import { cn, formatPercent, formatR } from "@/lib/format";
import type { SessionHistorySummary as SessionHistoryStats } from "@/lib/logbookHistory";

/**
 * Barra resumen compacta de la sesión filtrada en el historial de /bitacora.
 * Muestra Operaciones, Ganadas, Perdidas, BE, Win Rate (%) y PnL Neto (R)
 * sobre las operaciones ya filtradas por sistema y filtros visibles.
 */
export function SessionHistorySummaryBar({
  title,
  summary,
  onClear,
}: {
  title: string;
  summary: SessionHistoryStats;
  onClear: () => void;
}) {
  const netTone =
    summary.netR > 0 ? "text-mint" : summary.netR < 0 ? "text-coral" : "text-mist";
  const stats: Array<{ label: string; value: string; tone: string }> = [
    { label: "Operaciones", value: String(summary.total), tone: "text-ink" },
    { label: "Ganadas", value: String(summary.wins), tone: "text-mint" },
    { label: "Perdidas", value: String(summary.losses), tone: "text-coral" },
    { label: "BE", value: String(summary.breakeven), tone: "text-mist" },
    {
      label: "Win Rate",
      value:
        summary.winRate === null
          ? "—"
          : formatPercent(summary.winRate, { decimals: 1 }),
      tone: "text-ink",
    },
    { label: "PnL Neto", value: formatR(summary.netR), tone: netTone },
  ];

  return (
    <section
      aria-label={`Resumen de la sesión filtrada ${title}`}
      data-session-summary
      className="mx-5 mt-4 rounded-2xl border border-mint/20 bg-mint/[0.035] px-4 py-3 sm:mx-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="min-w-0">
          <p className="eyebrow text-mint">Sesión filtrada</p>
          <p
            className="mt-1 truncate font-mono text-[12.5px] font-semibold tracking-[0.005em] text-ink"
            title={title}
          >
            {title}
          </p>
        </div>
        <button
          type="button"
          onClick={onClear}
          className="inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-veil px-3 py-1.5 text-[10.5px] font-semibold text-mist transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
        >
          <X className="size-3.5" strokeWidth={2} aria-hidden="true" />
          Limpiar filtro
        </button>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="min-w-0 rounded-xl border border-line bg-inset px-3 py-2"
          >
            <dt className="truncate text-[9px] font-medium uppercase tracking-[0.08em] text-dim">
              {stat.label}
            </dt>
            <dd
              className={cn(
                "mt-1 truncate font-mono text-[15px] font-semibold leading-none tabular-nums",
                stat.tone,
              )}
              title={stat.value}
            >
              {stat.value}
            </dd>
          </div>
        ))}
      </dl>

      <p className="mt-2 text-[10px] leading-relaxed text-dim">
        Calculado con las operaciones visibles de esta sesión según los filtros actuales del
        historial (reales/demo y corte de cuenta).
      </p>
    </section>
  );
}
