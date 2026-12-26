"use client";

import {
  CalendarDays,
  LoaderCircle,
  Pencil,
  RotateCcw,
  TriangleAlert,
  X,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useModalDialog } from "@/components/ui/useModalDialog";
import { formatDateWithYear, formatNumber } from "@/lib/format";
import { resolveEffectivePortfolioStartDate } from "@/lib/propFirmAccount";
import {
  getBogotaDateTime,
  isValidIsoDate,
  normalizePortfolioStartDate,
} from "@/lib/tradingAnalytics";
import type { Portfolio } from "@/types/trading";

/**
 * Insignia discreta del Panel: solo aparece cuando la cuenta activa tiene un
 * corte operativo. Resume la fecha y cuántos trades históricos quedan fuera,
 * y permite ajustar o quitar el corte sin salir del Panel.
 */
export function AccountStartDateBadge() {
  const { activePortfolio } = useWorkspace();
  const startDate = resolveEffectivePortfolioStartDate(activePortfolio);

  if (!activePortfolio || !startDate) return null;

  return (
    <ActiveStartDateBadge
      key={activePortfolio.id}
      portfolio={activePortfolio}
      startDate={startDate}
    />
  );
}

function ActiveStartDateBadge({
  portfolio,
  startDate,
}: {
  portfolio: Portfolio;
  startDate: string;
}) {
  const { activePortfolioRules, excludedHistoricalTrades, updatePortfolio } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(startDate);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useModalDialog(open);

  const excludedLabel = `${formatNumber(excludedHistoricalTrades, 0)} ${
    excludedHistoricalTrades === 1
      ? "trade histórico excluido"
      : "trades históricos excluidos"
  }`;

  async function persist(nextDate: string | null): Promise<boolean> {
    setError(null);
    const pairs = activePortfolioRules.map((rule) => ({
      system_id: rule.system_id,
      asset_id: rule.asset_id,
      system_asset_id: rule.system_asset_id,
    }));
    const hasStageStart =
      portfolio.es_prop_firm &&
      normalizePortfolioStartDate(portfolio.prop_fecha_inicio_etapa) !== null;
    const nextBaseStart =
      nextDate === null ? null : hasStageStart ? portfolio.fecha_inicio : nextDate;
    const result = await updatePortfolio(
      portfolio.id,
      {
        nombre: portfolio.nombre,
        capital_base: portfolio.capital_base,
        riesgo_por_operacion: portfolio.riesgo_por_operacion,
        interes_compuesto: portfolio.interes_compuesto,
        moneda: portfolio.moneda,
        max_daily_dd_pct: portfolio.max_daily_dd_pct,
        max_total_dd_pct: portfolio.max_total_dd_pct,
        tipo_dd_total: portfolio.tipo_dd_total,
        // Si el corte efectivo es el de la etapa, «Ajustar» lo actualiza a él;
        // «Quitar corte» limpia ambos para volver a todo el historial.
        fecha_inicio: nextBaseStart,
        es_axi_select: portfolio.es_axi_select,
        axi_fase: portfolio.axi_fase,
        axi_multiplicador: portfolio.axi_multiplicador,
        axi_profit_share: portfolio.axi_profit_share,
        es_prop_firm: portfolio.es_prop_firm,
        prop_fases: portfolio.prop_fases,
        prop_fase_actual: portfolio.prop_fase_actual,
        prop_objetivo_f1_pct: portfolio.prop_objetivo_f1_pct,
        prop_objetivo_f2_pct: portfolio.prop_objetivo_f2_pct,
        prop_dias_minimos: portfolio.prop_dias_minimos,
        prop_dd_diario_pct: portfolio.prop_dd_diario_pct,
        prop_dd_total_pct: portfolio.prop_dd_total_pct,
        prop_dd_tipo: portfolio.prop_dd_tipo,
        prop_profit_split: portfolio.prop_profit_split,
        prop_frecuencia_pago: portfolio.prop_frecuencia_pago,
        prop_fee_monto: portfolio.prop_fee_monto,
        prop_riesgo_evaluacion_pct: portfolio.prop_riesgo_evaluacion_pct,
        prop_riesgo_fondeada_pct: portfolio.prop_riesgo_fondeada_pct,
        prop_fecha_inicio_etapa:
          nextDate === null || !hasStageStart ? null : nextDate,
      },
      pairs,
    );
    if (result.error) {
      setError(result.error.message);
      return false;
    }
    return true;
  }

  function openEditor() {
    setDraft(startDate);
    setError(null);
    setOpen(true);
  }

  async function handleRemoveCutoff() {
    if (saving) return;
    setSaving(true);
    const ok = await persist(null);
    if (!ok) setSaving(false);
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const nextDate = draft.trim();
    if (nextDate && !isValidIsoDate(nextDate)) {
      setError("Elige una fecha válida o pulsa «Todo el historial (Sin corte)».");
      return;
    }
    setSaving(true);
    const ok = await persist(nextDate || null);
    if (ok) {
      setOpen(false);
      setSaving(false);
    } else {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="flex w-full flex-wrap items-center gap-x-2 gap-y-1.5 text-[10.5px] sm:justify-end">
        <span className="inline-flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-full border border-mint/15 bg-mint/[0.045] px-3 py-1.5 leading-snug text-mint">
          <CalendarDays className="size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
          <span>
            Activa desde {formatDateWithYear(startDate)}
            <span className="mx-1.5 text-faint" aria-hidden="true">
              ·
            </span>
            <span className="text-mist">{excludedLabel}</span>
          </span>
        </span>
        <button
          type="button"
          onClick={openEditor}
          disabled={saving}
          className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-lg px-1.5 font-semibold text-mint transition-colors hover:text-mint-bright focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:cursor-wait disabled:opacity-50"
        >
          <Pencil className="size-3" strokeWidth={1.9} aria-hidden="true" />
          Ajustar
        </button>
        <button
          type="button"
          onClick={handleRemoveCutoff}
          disabled={saving}
          title="Quitar el corte para volver a ver todo el histórico de la cuenta"
          className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-lg px-1.5 font-semibold text-dim transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:cursor-wait disabled:opacity-50"
        >
          {saving ? (
            <LoaderCircle className="size-3 animate-spin" aria-hidden="true" />
          ) : (
            <RotateCcw className="size-3" strokeWidth={1.9} aria-hidden="true" />
          )}
          Quitar corte
        </button>
      </div>

      {error && !open ? (
        <p
          role="alert"
          className="mt-1.5 flex items-start gap-1.5 text-[10.5px] leading-relaxed text-coral sm:justify-end"
        >
          <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
          {error}
        </p>
      ) : null}

      <dialog
        ref={dialogRef}
        aria-labelledby="start-date-dialog-title"
        className="asset-dialog m-auto max-h-none w-[calc(100%-1rem)] max-w-[500px] overflow-hidden rounded-[26px] border border-line bg-surface p-0 text-ink shadow-dialog sm:w-[calc(100%-2rem)]"
        onClose={() => {
          if (!saving) setOpen(false);
        }}
        onCancel={(event) => {
          if (saving) event.preventDefault();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget && !saving) setOpen(false);
        }}
      >
        {open ? (
          <form onSubmit={handleSave} noValidate className="p-5 sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="eyebrow text-mint">Corte operativo</p>
                <h2
                  id="start-date-dialog-title"
                  className="mt-2 text-[21px] font-semibold leading-tight tracking-[-0.035em] text-ink"
                >
                  Fecha de inicio de «{portfolio.nombre}»
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                disabled={saving}
                aria-label="Cerrar ajuste de fecha de inicio"
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-dim transition-colors hover:bg-veil-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:opacity-40"
              >
                <X className="size-[18px]" strokeWidth={1.8} aria-hidden="true" />
              </button>
            </div>

            <p className="mt-3 text-[12px] leading-relaxed text-mist">
              Los trades anteriores a esta fecha siguen en la Bitácora, pero esta cuenta los
              ignora en el Panel, la Salud de Cuenta, el Calendario, el Análisis, Montecarlo y
              el Reporte Mensual. El día indicado sí cuenta.
            </p>

            <label
              htmlFor="dashboard-start-date"
              className="mt-4 block text-[12.5px] font-semibold text-ink"
            >
              Contar operaciones desde (Fecha de inicio)
            </label>
            <input
              id="dashboard-start-date"
              name="fecha_inicio"
              type="date"
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                setError(null);
              }}
              disabled={saving}
              className="field mt-2 h-12 min-h-12 w-full px-3.5 font-mono text-[13px]"
            />
            <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setDraft(getBogotaDateTime(new Date()).date);
                  setError(null);
                }}
                disabled={saving}
                className="btn-ghost min-h-10 cursor-pointer px-3.5 text-[12px] disabled:cursor-wait disabled:opacity-60"
              >
                Desde hoy
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraft("");
                  setError(null);
                }}
                disabled={saving}
                className="btn-ghost min-h-10 cursor-pointer px-3.5 text-[12px] disabled:cursor-wait disabled:opacity-60"
              >
                Todo el historial (Sin corte)
              </button>
            </div>
            <p className="mt-2 text-[10.5px] leading-relaxed text-dim">
              {draft && isValidIsoDate(draft)
                ? `Solo contarán las operaciones del ${formatDateWithYear(draft)} en adelante.`
                : "Sin corte: la cuenta vuelve a leer todo el histórico que coincida con sus pares."}
            </p>

            {error ? (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2.5 rounded-2xl border border-coral/20 bg-coral/[0.065] px-4 py-3 text-[12px] leading-relaxed text-coral"
              >
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-coral" aria-hidden="true" />
                <p>{error}</p>
              </div>
            ) : null}

            <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setOpen(false)}
                disabled={saving}
                className="btn-ghost w-full cursor-pointer px-5 sm:w-auto"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="btn-primary w-full cursor-pointer px-5 sm:w-auto"
              >
                {saving ? (
                  <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                ) : null}
                {saving ? "Guardando…" : "Guardar fecha"}
              </button>
            </div>
          </form>
        ) : null}
      </dialog>
    </>
  );
}
