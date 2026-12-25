"use client";

import { Check, LoaderCircle, Sparkles, Trash2, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { isDemoPortfolio } from "@/lib/demo/demoPortfolio";

function plural(count: number, singular: string, pluralForm: string): string {
  return count === 1 ? singular : pluralForm;
}

/**
 * Botón de emergencia para restos de la cuenta demo: borra en Supabase todas
 * las operaciones `es_demo = true` (aunque su cuenta demo ya no exista) y las
 * cuentas demo. Nunca toca operaciones ni cuentas reales.
 */
export function DemoDataCard() {
  const { trades, portfolios, purgeDemoData } = useWorkspace();
  const [confirming, setConfirming] = useState(false);
  const [isCleaning, setIsCleaning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const demoOperations = trades.filter((trade) => trade.es_demo).length;
  const demoAccounts = portfolios.filter((portfolio) => isDemoPortfolio(portfolio)).length;
  const hasOrphanTrades = demoOperations > 0 && demoAccounts === 0;

  async function handleCleanup() {
    if (isCleaning) return;
    setError(null);
    setNotice(null);
    setIsCleaning(true);

    try {
      const result = await purgeDemoData();
      if (result.error) {
        setError(result.error.message);
        return;
      }

      setConfirming(false);
      setNotice(
        result.removedTrades === 0 && result.removedPortfolios === 0
          ? "No quedaban datos demo por limpiar. Tus operaciones reales siguen intactas."
          : `Limpieza completa: ${result.removedTrades} ${plural(result.removedTrades, "operación demo", "operaciones demo")} y ${result.removedPortfolios} ${plural(result.removedPortfolios, "cuenta demo", "cuentas demo")} eliminadas. Tus operaciones y cuentas reales siguen intactas.`,
      );
    } catch (caught) {
      console.error("[racha] Error inesperado limpiando datos demo:", caught);
      setError("No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setIsCleaning(false);
    }
  }

  return (
    <section className="surface-card rise-later overflow-hidden" aria-labelledby="demo-cleanup-title">
      <div className="hairline-top" aria-hidden="true" />
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow text-gold/80">Datos de prueba</p>
            <h2
              id="demo-cleanup-title"
              className="mt-2 text-[19px] font-semibold tracking-[-0.03em] text-ink"
            >
              Limpieza de datos demo
            </h2>
          </div>
          <span className="flex size-10 shrink-0 items-center justify-center rounded-[13px] border border-gold/20 bg-gold/[0.06] text-gold/85">
            <Sparkles className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
          </span>
        </div>

        <p className="mt-3 text-[12.5px] leading-[1.75] text-mist">
          Las operaciones marcadas con{" "}
          <code className="rounded bg-white/[0.04] px-1.5 py-0.5 font-mono text-[11px] text-mist">
            es_demo = true
          </code>{" "}
          y las cuentas demo son datos de prueba. Si borraste la cuenta demo y quedaron operaciones
          sueltas en la Bitácora, este botón las elimina de Supabase. Nunca toca tus operaciones ni
          cuentas reales.
        </p>

        <dl className="mt-4 grid grid-cols-2 gap-2.5">
          <div className="surface-inset px-4 py-3">
            <dt className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
              Operaciones demo
            </dt>
            <dd className="mt-1 font-mono text-[22px] font-semibold leading-none tracking-[-0.04em] text-ink tabular-nums">
              {demoOperations}
            </dd>
          </div>
          <div className="surface-inset px-4 py-3">
            <dt className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
              Cuentas demo
            </dt>
            <dd className="mt-1 font-mono text-[22px] font-semibold leading-none tracking-[-0.04em] text-ink tabular-nums">
              {demoAccounts}
            </dd>
          </div>
        </dl>

        {hasOrphanTrades ? (
          <p className="mt-3 flex items-start gap-2 rounded-2xl border border-gold/20 bg-gold/[0.055] px-4 py-3 text-[11.5px] leading-relaxed text-[#e5d2a7]">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-gold" aria-hidden="true" />
            <span>
              Hay {demoOperations} {plural(demoOperations, "operación demo huérfana", "operaciones demo huérfanas")}{" "}
              sin cuenta demo. La limpieza las elimina junto con cualquier cuenta demo restante.
            </span>
          </p>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-2xl border border-coral/20 bg-coral/[0.065] px-4 py-3 text-[12px] leading-relaxed text-[#ffc1b8]"
          >
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-coral" aria-hidden="true" />
            <p>{error}</p>
          </div>
        ) : null}

        {notice ? (
          <div
            role="status"
            className="mt-4 flex items-start gap-2.5 rounded-2xl border border-mint/15 bg-mint/[0.05] px-4 py-3 text-[12px] leading-relaxed text-mint/90"
          >
            <Check className="mt-0.5 size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
            <p>{notice}</p>
          </div>
        ) : null}

        {confirming ? (
          <div className="mt-4 rounded-2xl border border-coral/20 bg-coral/[0.05] px-4 py-3.5">
            <p className="text-[12.5px] font-semibold text-[#ffc1b8]">
              ¿Eliminar todos los datos demo?
            </p>
            <p className="mt-1 text-[11.5px] leading-[1.7] text-mist">
              Se borrarán de Supabase todas las operaciones con{" "}
              <span className="font-mono text-[11px]">es_demo = true</span> y todas las cuentas
              demo que existan
              {demoOperations > 0 || demoAccounts > 0
                ? ` (ahora mismo: ${demoOperations} ${plural(demoOperations, "operación", "operaciones")} y ${demoAccounts} ${plural(demoAccounts, "cuenta", "cuentas")})`
                : ""}
              . Tus operaciones y cuentas reales no se tocan. Esta acción no se puede deshacer.
            </p>
            <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={isCleaning}
                className="btn-ghost w-full cursor-pointer px-4 sm:w-auto"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleCleanup}
                disabled={isCleaning}
                className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-[12px] border border-coral/30 bg-coral/[0.12] px-4 text-[12.5px] font-bold text-[#ffc1b8] transition-colors duration-150 hover:border-coral/45 hover:bg-coral/[0.17] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral/55 disabled:cursor-wait disabled:opacity-55 sm:w-auto"
              >
                {isCleaning ? (
                  <>
                    <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                    Limpiando…
                  </>
                ) : (
                  <>
                    <Trash2 className="size-4" strokeWidth={1.9} aria-hidden="true" />
                    Sí, limpiar demo
                  </>
                )}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setNotice(null);
              setError(null);
              setConfirming(true);
            }}
            disabled={isCleaning}
            className="btn-ghost mt-4 w-full cursor-pointer px-4 sm:w-auto"
          >
            <Trash2 className="size-4" strokeWidth={1.9} aria-hidden="true" />
            Limpiar datos demo residuales
          </button>
        )}
      </div>
    </section>
  );
}
