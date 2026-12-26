"use client";

import { LoaderCircle, RefreshCw } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useCopCurrency } from "@/components/providers/CopCurrencyProvider";
import {
  MAX_COP_TRM,
  MIN_COP_TRM,
  formatCop,
  formatCopUpdatedAt,
  isValidCopTrm,
  normalizeCopTrm,
} from "@/lib/currencyCop";
import { cn } from "@/lib/format";

type Feedback = { tone: "ok" | "warn"; message: string };

/**
 * Editor reutilizable de la TRM: input numérico (se aplica al teclear un valor
 * válido), botón «Consultar TRM actual» y fecha de última actualización.
 * Se usa en la tarjeta de Ajustes y en el chip de Informes.
 */
export function TrmRateEditor({ compact = false }: { compact?: boolean }) {
  const { trm, updatedAt, setTrm, refreshRate, refreshing } = useCopCurrency();
  const inputId = useId();
  const [draft, setDraft] = useState(() => String(trm));
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  useEffect(() => {
    setDraft(String(trm));
  }, [trm]);

  const parsedDraft =
    draft.trim() === "" ? null : Number(draft.trim().replace(",", "."));
  const draftInvalid = parsedDraft !== null && !isValidCopTrm(parsedDraft);

  function handleChange(next: string) {
    setDraft(next);
    if (feedback) setFeedback(null);
    const parsed = next.trim() === "" ? null : Number(next.trim().replace(",", "."));
    if (parsed !== null && isValidCopTrm(parsed)) setTrm(parsed);
  }

  function handleBlur() {
    if (parsedDraft !== null && isValidCopTrm(parsedDraft)) {
      setDraft(String(normalizeCopTrm(parsedDraft)));
    } else {
      setDraft(String(trm));
    }
  }

  async function handleRefresh() {
    setFeedback(null);
    const rate = await refreshRate();
    if (rate === null) {
      setFeedback({
        tone: "warn",
        message: "No se pudo consultar la TRM en línea. Se mantiene la tasa actual.",
      });
      return;
    }
    setFeedback({ tone: "ok", message: `TRM actualizada: ${formatCop(rate)} por USD.` });
  }

  return (
    <div className={cn("w-full", compact ? "mt-3" : "mt-4")}>
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <label
            htmlFor={inputId}
            className="block font-mono text-[9px] font-semibold uppercase tracking-[0.13em] text-dim"
          >
            TRM · COP por 1 USD
          </label>
          <div className="relative mt-1.5">
            <span
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[12px] text-dim"
              aria-hidden="true"
            >
              $
            </span>
            <input
              id={inputId}
              type="number"
              inputMode="decimal"
              min={MIN_COP_TRM}
              max={MAX_COP_TRM}
              step="any"
              value={draft}
              onChange={(event) => handleChange(event.target.value)}
              onBlur={handleBlur}
              aria-invalid={draftInvalid ? "true" : undefined}
              aria-describedby={`${inputId}-meta`}
              className="field h-11 min-h-11 w-full pl-7 pr-3 font-mono text-[14px] font-semibold tabular-nums"
            />
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          aria-busy={refreshing}
          className="btn-ghost min-h-11 shrink-0 justify-center gap-1.5 px-3 text-[11.5px]"
        >
          {refreshing ? (
            <LoaderCircle className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="size-3.5 shrink-0" strokeWidth={1.9} aria-hidden="true" />
          )}
          {refreshing ? "Consultando…" : "Consultar TRM actual"}
        </button>
      </div>

      {draftInvalid ? (
        <p className="mt-1.5 text-[10.5px] leading-snug text-coral" role="status">
          Escribe una TRM entre $1 y $1.000.000 COP por USD.
        </p>
      ) : null}

      <div
        id={`${inputId}-meta`}
        className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10.5px] leading-relaxed text-dim"
      >
        <span>
          Última actualización:{" "}
          <span className="font-medium text-mist">{formatCopUpdatedAt(updatedAt)}</span>
        </span>
        <span className="font-mono text-[10px] text-mist">
          1.000 USD ≈ {formatCop(1000 * trm)}
        </span>
      </div>

      {feedback ? (
        <p
          role="status"
          aria-live="polite"
          className={cn(
            "mt-1.5 text-[10.5px] leading-snug",
            feedback.tone === "warn" ? "text-gold" : "text-mint",
          )}
        >
          {feedback.message}
        </p>
      ) : null}
    </div>
  );
}
