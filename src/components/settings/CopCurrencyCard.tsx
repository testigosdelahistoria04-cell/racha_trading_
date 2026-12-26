"use client";

import { Coins } from "lucide-react";
import { CopSwitch } from "@/components/currency/CopSwitch";
import { TrmRateEditor } from "@/components/currency/TrmRateEditor";
import { useCopCurrency } from "@/components/providers/CopCurrencyProvider";
import { formatCop } from "@/lib/currencyCop";

/**
 * Tarjeta de /ajustes para activar la conversión a COP y editar/consultar la
 * TRM. La preferencia se guarda en este navegador (localStorage), no en
 * Supabase.
 */
export function CopCurrencyCard() {
  const { enabled, trm, setEnabled } = useCopCurrency();

  return (
    <section
      className="surface-card rise-late overflow-hidden"
      aria-labelledby="cop-currency-title"
    >
      <div className="hairline-top" aria-hidden="true" />
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow text-mint">Moneda</p>
            <h2
              id="cop-currency-title"
              className="mt-2 text-[19px] font-semibold tracking-[-0.03em] text-ink"
            >
              Conversión a Pesos Colombianos (COP)
            </h2>
          </div>
          <span className="flex size-10 shrink-0 items-center justify-center rounded-[13px] border border-mint/15 bg-mint/[0.045] text-mint">
            <Coins className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
          </span>
        </div>

        <p className="mt-3 text-[13px] leading-[1.75] text-mist">
          Muestra el equivalente en COP junto al resultado neto, la ganancia neta retirable
          (Axi Select y Prop Firm) y el Reporte Ejecutivo PDF. La preferencia y la TRM se
          guardan solo en este navegador; no se envían a Supabase.
        </p>

        <div className="mt-5 flex items-center justify-between gap-4 rounded-2xl border border-line bg-inset px-4 py-3">
          <div className="min-w-0">
            <p className="text-[12.5px] font-semibold tracking-[-0.01em] text-ink">
              Mostrar equivalentes en COP
            </p>
            <p className="mt-1 text-[10.5px] leading-relaxed text-dim">
              {enabled
                ? `Activada · 1 USD = ${formatCop(trm)}`
                : "Desactivada · los informes vuelven a mostrar solo USD y R."}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.12em] text-dim">
              {enabled ? "Activada" : "Desactivada"}
            </span>
            <CopSwitch
              enabled={enabled}
              onChange={setEnabled}
              label={enabled ? "Desactivar conversión a COP" : "Activar conversión a COP"}
            />
          </div>
        </div>

        <TrmRateEditor />

        <p className="mt-3 text-[10.5px] leading-relaxed text-dim">
          La TRM es editable en cualquier momento. «Consultar TRM actual» usa una API pública
          sin clave; si no hay conexión, se conserva la tasa guardada.
        </p>
      </div>
    </section>
  );
}
