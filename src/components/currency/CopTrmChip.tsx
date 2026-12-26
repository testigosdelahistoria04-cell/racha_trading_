"use client";

import { ChevronDown, Coins } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { CopSwitch } from "@/components/currency/CopSwitch";
import { TrmRateEditor } from "@/components/currency/TrmRateEditor";
import { useCopCurrency } from "@/components/providers/CopCurrencyProvider";
import { formatCopTrmLabel } from "@/lib/currencyCop";
import { cn } from "@/lib/format";

/**
 * Chip discreto de /informes: «TRM: $3.850 COP». Al pulsarlo abre un panel
 * embebido para editar la TRM, activar/desactivar la conversión o consultar la
 * tasa en línea sin salir de la pantalla.
 */
export function CopTrmChip({ className }: { className?: string }) {
  const { enabled, trm, setEnabled } = useCopCurrency();
  const [open, setOpen] = useState(false);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  return (
    <div className={cn("flex w-full flex-col items-end gap-2", className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        title="Editar la TRM o consultar la tasa actual"
        className="inline-flex items-center gap-1.5 rounded-full border border-line bg-inset px-2.5 py-1 font-mono text-[10px] font-semibold tracking-[-0.01em] text-mist transition-colors hover:border-mint/30 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
      >
        <Coins className="size-3 shrink-0 text-mint" strokeWidth={1.9} aria-hidden="true" />
        <span>{enabled ? formatCopTrmLabel(trm) : "COP desactivado"}</span>
        <ChevronDown
          className={cn(
            "size-3 shrink-0 text-dim transition-transform duration-150",
            open && "rotate-180",
          )}
          strokeWidth={2}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div
          id={panelId}
          className="w-full rounded-2xl border border-line bg-veil-soft p-3.5 shadow-card"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-mono text-[8.5px] font-semibold uppercase tracking-[0.14em] text-mint">
                Equivalente en pesos
              </p>
              <p className="mt-1 text-[12.5px] font-semibold tracking-[-0.015em] text-ink">
                Conversión USD → COP
              </p>
            </div>
            <CopSwitch
              enabled={enabled}
              onChange={setEnabled}
              label={enabled ? "Desactivar conversión a COP" : "Activar conversión a COP"}
            />
          </div>

          <p className="mt-2 text-[10.5px] leading-relaxed text-dim">
            {enabled
              ? "Informes, infografía PNG y Reporte Ejecutivo muestran su equivalente en COP con esta TRM."
              : "La conversión está desactivada. Actívala para volver a mostrar los equivalentes en COP."}
          </p>

          <TrmRateEditor compact />

          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-line pt-2">
            <Link
              href="/ajustes"
              className="text-[10.5px] font-semibold text-mint hover:underline"
            >
              Abrir Ajustes
            </Link>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-[10.5px] font-semibold text-mist hover:text-ink"
            >
              Cerrar
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
