"use client";

import {
  Check,
  LoaderCircle,
  RotateCcw,
  Save,
  SlidersHorizontal,
  TrendingUp,
} from "lucide-react";
import { useEffect, useState, type CSSProperties, type KeyboardEvent } from "react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { cn, formatPercent } from "@/lib/format";
import {
  propFirmStageLabel,
  resolvePropFirmAccountSettings,
} from "@/lib/propFirmAccount";
import {
  MAX_RISK_PERCENT,
  MIN_RISK_PERCENT,
  RISK_PRESETS_PERCENT,
  isValidRiskPercent,
  parseRiskPercentInput,
  riskFractionToPercent,
  riskPercentInputValue,
  riskPercentDecimals,
  riskPercentToFraction,
} from "@/lib/trading/simulation";

function looksLikeIncompleteNumber(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed === "") return true;
  if (/^[.,]+$/.test(trimmed)) return true;
  if (trimmed.endsWith(".") || trimmed.endsWith(",")) return true;
  const parsed = parseRiskPercentInput(trimmed);
  return parsed !== null && parsed === 0 && /^[0.,]+$/.test(trimmed);
}

/**
 * Control en vivo de riesgo por operación e interés compuesto.
 *
 * El estado vive en WorkspaceProvider para que Panel, Análisis, Calendario y
 * Montecarlo compartan exactamente la misma simulación. Nada se escribe en
 * Supabase hasta pulsar «Guardar en cuenta».
 */
export function LiveRiskControl({ className }: { className?: string }) {
  const {
    activePortfolio,
    simulationRiskFraction,
    defaultSimulationRiskFraction,
    simulationCompounding,
    isSimulationDirty,
    setSimulationRiskFraction,
    setSimulationCompounding,
    restoreSimulationSettings,
    saveSimulationSettings,
  } = useWorkspace();

  const effectivePercent = riskFractionToPercent(simulationRiskFraction);
  const savedPercent = riskFractionToPercent(defaultSimulationRiskFraction);
  const propFirmSettings = activePortfolio
    ? resolvePropFirmAccountSettings(activePortfolio)
    : null;
  const isPropFirm = Boolean(propFirmSettings?.activa);
  const propFirmStage = isPropFirm && propFirmSettings ? propFirmSettings.faseActual : null;
  const riskFieldLabel = isPropFirm
    ? propFirmStage === 3
      ? "Riesgo por operación · Fondeada"
      : `Riesgo por operación · Evaluación (Fase ${propFirmStage ?? 1})`
    : "Riesgo por operación";

  const [draft, setDraft] = useState(() => riskPercentInputValue(effectivePercent));
  const [inputError, setInputError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Si el porcentaje efectivo cambia por preset, slider, Restaurar o un
  // refresco de cuenta, el input refleja el nuevo valor. Mientras el usuario
  // escribe un valor equivalente (p. ej. «1.0»), no se reemplaza su texto.
  useEffect(() => {
    const parsed = parseRiskPercentInput(draft);
    const matchesEffective =
      parsed !== null &&
      isValidRiskPercent(parsed) &&
      riskPercentToFraction(parsed) === riskPercentToFraction(effectivePercent);
    if (!matchesEffective) {
      setDraft(riskPercentInputValue(effectivePercent));
      setInputError(null);
    }
    // El borrador se consulta a propósito solo al cambiar el valor efectivo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectivePercent]);

  if (!activePortfolio) return null;

  const sliderMin = Math.min(0.01, effectivePercent);
  const sliderMax = Math.max(5, Math.ceil(effectivePercent));
  const sliderValue = Math.min(sliderMax, Math.max(sliderMin, effectivePercent));
  const sliderFill =
    sliderMax > sliderMin
      ? Math.min(100, Math.max(0, ((sliderValue - sliderMin) / (sliderMax - sliderMin)) * 100))
      : 0;
  const activePreset =
    RISK_PRESETS_PERCENT.find((preset) => Math.abs(preset - effectivePercent) < 0.0005) ??
    null;
  const savedLabel = formatPercent(savedPercent, {
    decimals: riskPercentDecimals(savedPercent),
  });
  const savedCompoundingLabel = activePortfolio.interes_compuesto
    ? "con interés compuesto"
    : "sin interés compuesto";

  function clearFeedback() {
    setSaved(false);
    setSaveError(null);
    setInputError(null);
  }

  function applyPercent(percent: number) {
    clearFeedback();
    setSimulationRiskFraction(riskPercentToFraction(percent));
  }

  function handleDraftChange(value: string) {
    setDraft(value);
    setSaved(false);
    setSaveError(null);

    const parsed = parseRiskPercentInput(value);
    if (parsed === null) {
      setInputError(
        looksLikeIncompleteNumber(value)
          ? null
          : "Escribe un número válido, por ejemplo 0.5.",
      );
      return;
    }

    if (!isValidRiskPercent(parsed)) {
      setInputError(
        looksLikeIncompleteNumber(value)
          ? null
          : `Usa un porcentaje entre ${MIN_RISK_PERCENT} % y ${MAX_RISK_PERCENT} %.`,
      );
      return;
    }

    setInputError(null);
    setSimulationRiskFraction(riskPercentToFraction(parsed));
  }

  function handleDraftBlur() {
    const parsed = parseRiskPercentInput(draft);
    if (parsed !== null && isValidRiskPercent(parsed)) {
      setDraft(riskPercentInputValue(parsed));
      setInputError(null);
      return;
    }
    setDraft(riskPercentInputValue(effectivePercent));
    setInputError(null);
  }

  function handleDraftKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") event.currentTarget.blur();
  }

  function handleCompoundingToggle() {
    clearFeedback();
    setSimulationCompounding(!simulationCompounding);
  }

  function handleRestore() {
    clearFeedback();
    restoreSimulationSettings();
    setDraft(riskPercentInputValue(savedPercent));
  }

  async function handleSave() {
    if (saving) return;
    setSaving(true);
    setSaved(false);
    setSaveError(null);
    const result = await saveSimulationSettings();
    setSaving(false);
    if (result.error) {
      setSaveError(result.error.message);
      return;
    }
    setSaved(true);
    setInputError(null);
  }

  const statusPill = saving
    ? { label: "Guardando…", className: "border-line bg-veil text-dim" }
    : saved
      ? {
          label: "Guardado en la cuenta",
          className: "border-mint/25 bg-mint/[0.07] text-mint",
        }
      : isSimulationDirty
        ? {
            label: "Simulación modificada",
            className: "border-gold/25 bg-gold/[0.065] text-gold",
          }
        : {
            label: "Igual que la cuenta",
            className: "border-mint/20 bg-mint/[0.045] text-mint",
          };

  return (
    <section
      aria-labelledby="live-risk-title"
      aria-busy={saving}
      className={cn(
        "surface-card rise-late relative mt-4 overflow-hidden px-4 py-4 sm:px-5 sm:py-5",
        className,
      )}
    >
      <div
        className="pointer-events-none absolute -right-16 -top-24 size-56 rounded-full bg-mint/[0.045] blur-3xl"
        aria-hidden="true"
      />

      <div className="relative flex flex-col gap-4">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[10px] border border-mint/15 bg-mint/[0.05] text-mint">
              <SlidersHorizontal className="size-[15px]" strokeWidth={1.85} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="eyebrow text-mint">Control de riesgo</p>
              <h2
                id="live-risk-title"
                className="mt-1 text-[17px] font-semibold tracking-[-0.025em] text-ink sm:text-[18px]"
              >
                Riesgo por trade
              </h2>
              <p className="mt-1 max-w-2xl text-[11.5px] leading-snug text-mist">
                Escribe o desliza el porcentaje y alterna el interés compuesto: todo el análisis en
                dinero se recalcula al instante.
              </p>
              {isPropFirm && propFirmStage ? (
                <p className="mt-1.5 max-w-2xl text-[10.5px] leading-snug text-gold">
                  Prop Firm · {propFirmStageLabel(propFirmStage)}: el riesgo guardado de{" "}
                  {propFirmStage === 3 ? "fondeada" : "evaluación"} se aplica automáticamente.
                  Puedes simular otro valor aquí; «Guardar en cuenta» lo guarda para esta etapa.
                </p>
              ) : null}
            </div>
          </div>

          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border px-2.5 py-1 font-mono text-[9px] font-medium uppercase tracking-[0.1em]",
              statusPill.className,
            )}
          >
            <span
              className={cn(
                "size-1.5 rounded-full",
                saved || (!isSimulationDirty && !saving)
                  ? "bg-mint"
                  : isSimulationDirty
                    ? "bg-gold"
                    : "bg-faint",
              )}
              aria-hidden="true"
            />
            {statusPill.label}
          </span>
        </div>

        <div className="grid gap-4 xl:grid-cols-[minmax(150px,0.7fr)_minmax(260px,1.7fr)_minmax(260px,1.15fr)] xl:items-start xl:gap-5">
          <div className="min-w-0">
            <label
              htmlFor="live-risk-percent"
              className="block text-[10px] font-medium uppercase tracking-[0.09em] text-dim"
            >
              {riskFieldLabel}
            </label>
            <div className="relative mt-2 w-full max-w-[190px]">
              <input
                id="live-risk-percent"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                value={draft}
                onChange={(event) => handleDraftChange(event.target.value)}
                onBlur={handleDraftBlur}
                onKeyDown={handleDraftKeyDown}
                aria-invalid={Boolean(inputError)}
                aria-describedby="live-risk-hint"
                className="field h-11 min-h-11 w-full px-3 pr-9 text-right font-mono text-[17px] font-semibold tabular-nums"
              />
              <span
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[13px] font-medium text-dim"
                aria-hidden="true"
              >
                %
              </span>
            </div>
            <p
              id="live-risk-hint"
              className={cn(
                "mt-1.5 max-w-[210px] text-[10px] leading-snug",
                inputError ? "text-coral" : "text-faint",
              )}
            >
              {inputError ?? `Entre ${MIN_RISK_PERCENT} % y ${MAX_RISK_PERCENT} %.`}
            </p>
          </div>

          <div className="min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
                Ajuste rápido
              </span>
              <span className="font-mono text-[10px] text-faint tabular-nums">
                {riskPercentInputValue(effectivePercent)} %
              </span>
            </div>
            <input
              type="range"
              min={sliderMin}
              max={sliderMax}
              step={0.01}
              value={sliderValue}
              onChange={(event) => applyPercent(Number(event.target.value))}
              aria-label="Porcentaje de riesgo por operación"
              aria-valuetext={`${riskPercentInputValue(effectivePercent)} %`}
              className="risk-slider mt-1.5 w-full"
              style={{ "--risk-fill": `${sliderFill}%` } as CSSProperties}
            />
            <div
              role="group"
              aria-label="Presets de riesgo por operación"
              className="mt-1 flex flex-wrap items-center gap-1.5"
            >
              {RISK_PRESETS_PERCENT.map((preset) => {
                const active = activePreset === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={active}
                    onClick={() => applyPercent(preset)}
                    className={cn(
                      "min-h-10 rounded-full border px-3 font-mono text-[11px] font-semibold tabular-nums transition-colors duration-150",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                      active
                        ? "border-mint/40 bg-mint/[0.11] text-mint"
                        : "border-line bg-veil text-mist hover:border-line-strong hover:text-ink",
                    )}
                  >
                    {riskPercentInputValue(preset)} %
                  </button>
                );
              })}
            </div>
          </div>

          <div className="min-w-0 xl:justify-self-end">
            <button
              type="button"
              role="switch"
              aria-checked={simulationCompounding}
              aria-label={`Interés compuesto: ${simulationCompounding ? "sí" : "no"}. Tocar para ${
                simulationCompounding ? "desactivar" : "activar"
              }.`}
              onClick={handleCompoundingToggle}
              className="inline-flex min-h-10 max-w-full items-center gap-2.5 rounded-xl border border-line bg-inset px-3 py-2 text-left transition-colors duration-150 hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
            >
              <TrendingUp className="size-3.5 shrink-0 text-mint" strokeWidth={1.9} aria-hidden="true" />
              <span className="text-[11px] font-medium text-mist">Interés compuesto</span>
              <span
                className={cn(
                  "font-mono text-[11px] font-semibold",
                  simulationCompounding ? "text-mint" : "text-dim",
                )}
              >
                {simulationCompounding ? "Sí" : "No"}
              </span>
              <span
                className={cn(
                  "flex h-6 w-10 shrink-0 items-center rounded-full border p-[3px] transition-colors duration-150",
                  simulationCompounding
                    ? "border-mint/40 bg-mint/20"
                    : "border-line-strong bg-veil-strong",
                )}
                aria-hidden="true"
              >
                <span
                  className={cn(
                    "size-4 rounded-full transition-transform duration-150",
                    simulationCompounding
                      ? "translate-x-4 bg-mint"
                      : "translate-x-0 bg-mist",
                  )}
                />
              </span>
            </button>

            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleRestore}
                disabled={!isSimulationDirty || saving}
                title={
                  isPropFirm
                    ? `Volver al riesgo de la etapa (${savedLabel})`
                    : `Volver al riesgo guardado de la cuenta (${savedLabel})`
                }
                className="btn-ghost min-h-10 rounded-[11px] px-3 py-2 text-[11px] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RotateCcw className="size-3.5" strokeWidth={1.9} aria-hidden="true" />
                Restaurar
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={!isSimulationDirty || saving}
                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[11px] border border-mint/25 bg-mint/[0.055] px-3 py-2 text-[11px] font-semibold text-mint transition-colors duration-150 hover:border-mint/45 hover:bg-mint/[0.09] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:cursor-not-allowed disabled:border-line disabled:bg-veil-soft disabled:text-faint"
              >
                {saving ? (
                  <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="size-3.5" strokeWidth={1.9} aria-hidden="true" />
                )}
                {saving ? "Guardando…" : "Guardar en cuenta"}
              </button>
            </div>
            <p className="mt-1.5 text-[10px] leading-snug text-faint">
              {isPropFirm ? "Riesgo de la etapa" : "Cuenta guardada"}: {savedLabel} ·{" "}
              {savedCompoundingLabel}
            </p>
          </div>
        </div>

        <div
          id="live-risk-status"
          aria-live="polite"
          className="flex flex-col gap-1 border-t border-line pt-3 text-[10.5px] leading-relaxed text-dim sm:flex-row sm:items-center sm:justify-between sm:gap-4"
        >
          <p>
            {saveError ? (
              <span role="alert" className="text-coral">
                {saveError}
              </span>
            ) : saved ? (
              <span className="inline-flex items-center gap-1.5 text-mint">
                <Check className="size-3.5" strokeWidth={2} aria-hidden="true" />
                Riesgo e interés compuesto guardados en la cuenta.
              </span>
            ) : isSimulationDirty ? (
              <>
                Simulación modificada. La cuenta sigue guardada con {savedLabel} ·{" "}
                {savedCompoundingLabel}.
              </>
            ) : (
              "La simulación coincide con el riesgo y el interés compuesto guardados de la cuenta."
            )}
          </p>
          <p className="shrink-0 text-faint">
            KPIs, salud, curva, calendario y Montecarlo en tiempo real.
          </p>
        </div>
      </div>
    </section>
  );
}
