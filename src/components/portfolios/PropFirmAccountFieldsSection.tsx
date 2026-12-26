"use client";

import { Landmark } from "lucide-react";
import { cn } from "@/lib/format";
import { getBogotaDateTime } from "@/lib/tradingAnalytics";
import {
  PROP_FIRM_ACCOUNT_PRESETS,
  propFirmStageLabel,
  propFirmStageOptions,
  type PropFirmAccountPhaseCount,
  type PropFirmAccountPresetId,
  type PropFirmAccountStage,
} from "@/lib/propFirmAccount";

/** Campos prop_* editables del formulario de /cuentas (como texto). */
export type PropFirmAccountFormValues = {
  prop_fases: string;
  prop_fase_actual: string;
  prop_objetivo_f1_pct: string;
  prop_objetivo_f2_pct: string;
  prop_dias_minimos: string;
  prop_dd_diario_pct: string;
  prop_dd_total_pct: string;
  prop_dd_tipo: string;
  prop_profit_split_pct: string;
  prop_frecuencia_pago: string;
  prop_fee_monto: string;
  /** Vacío = usar el riesgo general (riesgo_por_operacion) de la cuenta. */
  prop_riesgo_evaluacion_pct: string;
  prop_riesgo_fondeada_pct: string;
  /** Vacío = usar `fecha_inicio` de la cuenta (COALESCE). */
  prop_fecha_inicio_etapa: string;
};

export type PropFirmAccountFormErrors = Partial<
  Record<keyof PropFirmAccountFormValues, string>
>;

const PHASE_OPTIONS: ReadonlyArray<{ value: string; label: string; sublabel?: string }> = [
  { value: "1", label: "1 Fase" },
  { value: "2", label: "2 Fases" },
  { value: "0", label: "Directo", sublabel: "A fondeada" },
];

const FREQUENCY_OPTIONS: ReadonlyArray<{ value: string; label: string; sublabel: string }> = [
  { value: "biweekly", label: "Quincenal", sublabel: "Cada 14 días" },
  { value: "monthly", label: "Mensual", sublabel: "Cada 30 días" },
  { value: "ondemand", label: "A demanda", sublabel: "Cuando quieras" },
];

const DD_TYPE_OPTIONS: ReadonlyArray<{ value: "static" | "trailing"; label: string; sublabel: string }> = [
  { value: "static", label: "Estático", sublabel: "Capital inicial" },
  { value: "trailing", label: "Trailing", sublabel: "Máximo alcanzado" },
];

function FieldMessage({ id, error, hint }: { id: string; error?: string; hint?: string }) {
  if (error) {
    return (
      <p id={id} role="alert" className="mt-1.5 text-[10.5px] leading-snug text-coral">
        {error}
      </p>
    );
  }
  if (!hint) return null;
  return (
    <p id={id} className="mt-1.5 text-[10.5px] leading-snug text-dim">
      {hint}
    </p>
  );
}

function NumericField({
  id,
  label,
  value,
  onChange,
  disabled,
  error,
  hint,
  prefix,
  suffix,
  min = "0",
  max,
  step = "0.01",
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  error?: string;
  hint?: string;
  prefix?: string;
  suffix?: string;
  min?: string;
  max?: string;
  step?: string;
  placeholder?: string;
}) {
  const messageId = `${id}-${error ? "error" : "hint"}`;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-[11.5px] font-semibold leading-snug text-ink">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? messageId : undefined}
          className={cn(
            "field h-12 min-h-12 w-full px-3.5 font-mono text-[13.5px] font-medium",
            prefix && "pl-8",
            suffix && "pr-9",
            disabled && "cursor-not-allowed opacity-45",
          )}
        />
        {prefix ? (
          <span
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-[12px] text-dim"
            aria-hidden="true"
          >
            {prefix}
          </span>
        ) : null}
        {suffix ? (
          <span
            className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-[12px] text-dim"
            aria-hidden="true"
          >
            {suffix}
          </span>
        ) : null}
      </div>
      <FieldMessage id={messageId} error={error} hint={hint} />
    </div>
  );
}

function SegmentedButton({
  active,
  onClick,
  disabled,
  label,
  sublabel,
}: {
  active: boolean;
  onClick: () => void;
  disabled?: boolean;
  label: string;
  sublabel?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex min-h-[46px] flex-col items-center justify-center rounded-[13px] border px-2 py-1.5 text-center transition-colors duration-150",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold disabled:cursor-not-allowed disabled:opacity-40",
        active
          ? "border-gold/40 bg-gold/[0.1] text-ink"
          : "border-line bg-inset text-mist hover:border-line-strong hover:text-ink",
      )}
    >
      <span className="text-[11px] font-semibold leading-tight">{label}</span>
      {sublabel ? (
        <span
          className={cn(
            "mt-0.5 font-mono text-[8px] font-medium leading-tight",
            active ? "text-gold" : "text-dim",
          )}
        >
          {sublabel}
        </span>
      ) : null}
    </button>
  );
}

/**
 * Bloque del formulario de Cuentas para una Cuenta de Fondeo CFD. Totalmente
 * presentacional: el estado y la validación viven en PortfoliosManager.
 */
export function PropFirmAccountFieldsSection({
  values,
  errors,
  disabled,
  onChange,
  onApplyPreset,
}: {
  values: PropFirmAccountFormValues;
  errors: PropFirmAccountFormErrors;
  disabled?: boolean;
  onChange: <K extends keyof PropFirmAccountFormValues>(field: K, value: string) => void;
  onApplyPreset: (presetId: PropFirmAccountPresetId) => void;
}) {
  const fases: PropFirmAccountPhaseCount =
    values.prop_fases === "0" ? 0 : values.prop_fases === "1" ? 1 : 2;
  const stages: readonly PropFirmAccountStage[] = propFirmStageOptions(fases);
  const stage = Number(values.prop_fase_actual) as PropFirmAccountStage;
  const stageColumns =
    stages.length === 1 ? "grid-cols-1" : stages.length === 2 ? "grid-cols-2" : "grid-cols-3";
  const stageSublabel: Record<PropFirmAccountStage, string> = {
    1: "Objetivo Fase 1",
    2: "Objetivo Fase 2",
    3: "Cuenta fondeada",
  };

  return (
    <section
      aria-labelledby="pf-prop-title"
      className="mt-4 rounded-2xl border border-gold/20 bg-gold/[0.03] px-4 py-4"
    >
      <div className="flex items-start gap-2.5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-[11px] border border-gold/25 bg-gold/[0.08] text-gold">
          <Landmark className="size-4" strokeWidth={1.85} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="eyebrow text-gold">Cuenta de Fondeo CFD</p>
          <h3 id="pf-prop-title" className="mt-1 text-[15px] font-semibold tracking-[-0.02em] text-ink">
            Reglas de tu Prop Firm
          </h3>
          <p className="mt-1 text-[10.5px] leading-relaxed text-dim">
            Elige un preset o edita cada parámetro. La etapa actual define el objetivo y la
            Ganancia Neta Retirable que verás en el Panel y en Informes.
          </p>
        </div>
      </div>

      <div className="mt-4">
        <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-dim">
          Presets rápidos
        </p>
        <div
          role="group"
          aria-label="Presets de Cuenta de Fondeo CFD"
          className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4"
        >
          {PROP_FIRM_ACCOUNT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onApplyPreset(preset.id)}
              disabled={disabled}
              aria-label={`Aplicar preset ${preset.name} (${preset.targetLabel})`}
              title={preset.tagline}
              className="flex min-h-[74px] w-full flex-col items-start rounded-[14px] border border-line bg-inset px-2.5 py-2 text-left transition-colors duration-150 hover:border-gold/35 hover:bg-gold/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="text-[10.5px] font-semibold leading-tight text-ink">
                {preset.name}
              </span>
              <span className="mt-1 font-mono text-[9.5px] font-semibold leading-tight text-gold">
                {preset.targetLabel}
              </span>
              <span className="mt-1 line-clamp-2 text-[8.5px] leading-snug text-dim">
                {preset.tagline}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4">
        <p id="pf-prop-phases-label" className="text-[10px] font-semibold uppercase tracking-[0.1em] text-dim">
          Fases de evaluación
        </p>
        <div
          role="group"
          aria-labelledby="pf-prop-phases-label"
          className="mt-2 grid grid-cols-3 gap-1.5"
        >
          {PHASE_OPTIONS.map((option) => (
            <SegmentedButton
              key={option.value}
              active={values.prop_fases === option.value}
              onClick={() => onChange("prop_fases", option.value)}
              disabled={disabled}
              label={option.label}
              sublabel={option.sublabel}
            />
          ))}
        </div>
        {errors.prop_fases ? (
          <FieldMessage id="pf-prop-phases-error" error={errors.prop_fases} />
        ) : null}
      </div>

      <div className="mt-3">
        <p id="pf-prop-stage-label" className="text-[10px] font-semibold uppercase tracking-[0.1em] text-dim">
          Etapa actual
        </p>
        <div
          role="group"
          aria-labelledby="pf-prop-stage-label"
          className={cn("mt-2 grid gap-1.5", stageColumns)}
        >
          {stages.map((option) => (
            <SegmentedButton
              key={option}
              active={stage === option}
              onClick={() => onChange("prop_fase_actual", String(option))}
              disabled={disabled}
              label={propFirmStageLabel(option)}
              sublabel={stageSublabel[option]}
            />
          ))}
        </div>
        {fases === 0 ? (
          <p className="mt-1.5 text-[10px] leading-snug text-dim">
            Directo a fondeada: la cuenta ya está en etapa Fondeada y no tiene objetivos de
            evaluación.
          </p>
        ) : null}
        {errors.prop_fase_actual ? (
          <FieldMessage id="pf-prop-stage-error" error={errors.prop_fase_actual} />
        ) : null}
      </div>

      <div className="mt-3 rounded-[16px] border border-gold/20 bg-gold/[0.035] p-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-gold">
          Inicio de la etapa actual
        </p>
        <p className="mt-1 text-[10px] leading-snug text-dim">
          El progreso, los días mínimos y el drawdown se miden desde esta fecha. Al pasar de
          Fase 1 → Fase 2 → Fondeada se propone hoy automáticamente. Si vas a registrar un
          retiro, reiníciala hoy para abrir un ciclo nuevo: las pérdidas y ganancias anteriores
          dejan de contar para el retirable. Vacío = usar la fecha de inicio general.
        </p>
        <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <label htmlFor="pf-prop-stage-start" className="sr-only">
            Inicio de la etapa actual o último retiro
          </label>
          <input
            id="pf-prop-stage-start"
            name="prop_fecha_inicio_etapa"
            type="date"
            value={values.prop_fecha_inicio_etapa}
            onChange={(event) => onChange("prop_fecha_inicio_etapa", event.target.value)}
            disabled={disabled}
            aria-invalid={errors.prop_fecha_inicio_etapa ? true : undefined}
            aria-describedby={
              errors.prop_fecha_inicio_etapa
                ? "pf-prop-stage-start-error"
                : "pf-prop-stage-start-hint"
            }
            className="field h-11 min-h-11 w-full px-3.5 font-mono text-[13px] sm:w-[190px]"
          />
          <button
            type="button"
            onClick={() =>
              onChange("prop_fecha_inicio_etapa", getBogotaDateTime(new Date()).date)
            }
            disabled={disabled}
            className="btn-ghost min-h-11 cursor-pointer px-3.5 text-left text-[11.5px] leading-snug disabled:cursor-wait disabled:opacity-60"
          >
            Reiniciar etapa / Registrar corte de retiro desde hoy
          </button>
          {values.prop_fecha_inicio_etapa ? (
            <button
              type="button"
              onClick={() => onChange("prop_fecha_inicio_etapa", "")}
              disabled={disabled}
              className="btn-ghost min-h-11 cursor-pointer px-3.5 text-[11.5px] disabled:cursor-wait disabled:opacity-60"
            >
              Usar fecha general
            </button>
          ) : null}
        </div>
        {errors.prop_fecha_inicio_etapa ? (
          <FieldMessage id="pf-prop-stage-start-error" error={errors.prop_fecha_inicio_etapa} />
        ) : (
          <p id="pf-prop-stage-start-hint" className="mt-1.5 text-[10px] leading-snug text-dim">
            {values.prop_fecha_inicio_etapa
              ? "Solo las operaciones desde esta fecha alimentan la etapa y su drawdown."
              : "Sin fecha propia de etapa: se usa la fecha de inicio general de la cuenta."}
          </p>
        )}
      </div>

      <div className="mt-4 rounded-[16px] border border-line bg-inset/60 p-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-dim">
          Riesgo por etapa
        </p>
        <p className="mt-1 text-[10px] leading-snug text-dim">
          Las Fases 1 y 2 usan el Riesgo Evaluación; desde el primer trade de la cuenta
          fondeada se aplica el Riesgo Fondeada. Si dejas un campo vacío se usa el riesgo
          general de la cuenta.
        </p>
        <div className="mt-2.5 grid grid-cols-2 gap-3">
          <NumericField
            id="pf-prop-risk-evaluation"
            label="Riesgo Evaluación (%)"
            value={values.prop_riesgo_evaluacion_pct}
            onChange={(value) => onChange("prop_riesgo_evaluacion_pct", value)}
            disabled={disabled}
            error={errors.prop_riesgo_evaluacion_pct}
            suffix="%"
            min="0.001"
            max="100"
            step="0.001"
            placeholder="Riesgo general"
            hint="Fase 1 y Fase 2."
          />
          <NumericField
            id="pf-prop-risk-funded"
            label="Riesgo Fondeada (%)"
            value={values.prop_riesgo_fondeada_pct}
            onChange={(value) => onChange("prop_riesgo_fondeada_pct", value)}
            disabled={disabled}
            error={errors.prop_riesgo_fondeada_pct}
            suffix="%"
            min="0.001"
            max="100"
            step="0.001"
            placeholder="Riesgo general"
            hint="Desde el primer trade fondeado."
          />
        </div>
      </div>

      <div className="mt-4 rounded-[16px] border border-line bg-inset/60 p-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-dim">
          Objetivos y días mínimos
        </p>
        <div className="mt-2.5 grid grid-cols-2 gap-3">
          <NumericField
            id="pf-prop-f1"
            label="Objetivo Fase 1 (%)"
            value={values.prop_objetivo_f1_pct}
            onChange={(value) => onChange("prop_objetivo_f1_pct", value)}
            disabled={disabled || fases === 0}
            error={errors.prop_objetivo_f1_pct}
            suffix="%"
            max="9999.99"
            hint={fases === 0 ? "No aplica en directo." : "Ganancia para aprobar F1."}
          />
          <NumericField
            id="pf-prop-f2"
            label="Objetivo Fase 2 (%)"
            value={values.prop_objetivo_f2_pct}
            onChange={(value) => onChange("prop_objetivo_f2_pct", value)}
            disabled={disabled || fases !== 2}
            error={errors.prop_objetivo_f2_pct}
            suffix="%"
            max="9999.99"
            hint={fases === 2 ? "Ganancia para aprobar F2." : "Solo aplica con 2 fases."}
          />
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <NumericField
            id="pf-prop-min-days"
            label="Días mínimos de trading"
            value={values.prop_dias_minimos}
            onChange={(value) => onChange("prop_dias_minimos", value)}
            disabled={disabled || fases === 0}
            error={errors.prop_dias_minimos}
            suffix="días"
            min="0"
            step="1"
            max="365"
            hint={fases === 0 ? "No aplica en directo." : "Días con operaciones por fase."}
          />
          <div className="min-w-0">
            <p className="mb-1.5 text-[11.5px] font-semibold leading-snug text-ink">
              Tipo de DD total
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              {DD_TYPE_OPTIONS.map((option) => {
                const active = values.prop_dd_tipo === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChange("prop_dd_tipo", option.value)}
                    disabled={disabled}
                    className={cn(
                      "flex min-h-[48px] flex-col items-center justify-center rounded-[13px] border px-2 py-1.5 text-center transition-colors duration-150",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold disabled:cursor-not-allowed disabled:opacity-40",
                      active
                        ? "border-gold/40 bg-gold/[0.1] text-ink"
                        : "border-line bg-inset text-mist hover:border-line-strong hover:text-ink",
                    )}
                  >
                    <span className="text-[11px] font-semibold leading-tight">{option.label}</span>
                    <span
                      className={cn(
                        "mt-0.5 font-mono text-[8px] font-medium leading-tight",
                        active ? "text-gold" : "text-dim",
                      )}
                    >
                      {option.sublabel}
                    </span>
                  </button>
                );
              })}
            </div>
            <p id="pf-prop-dd-type-hint" className="mt-1.5 text-[10.5px] leading-snug text-dim">
              {values.prop_dd_tipo === "trailing"
                ? "Sigue al máximo alcanzado."
                : "Se mide sobre el capital inicial."}
            </p>
            {errors.prop_dd_tipo ? (
              <FieldMessage id="pf-prop-dd-type-error" error={errors.prop_dd_tipo} />
            ) : null}
          </div>
        </div>
      </div>

      <div className="mt-3 rounded-[16px] border border-line bg-inset/60 p-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-dim">
          Drawdown
        </p>
        <div className="mt-2.5 grid grid-cols-2 gap-3">
          <NumericField
            id="pf-prop-dd-daily"
            label="Daily DD (%)"
            value={values.prop_dd_diario_pct}
            onChange={(value) => onChange("prop_dd_diario_pct", value)}
            disabled={disabled}
            error={errors.prop_dd_diario_pct}
            suffix="%"
            max="100"
            hint="Sobre el equity al inicio del día."
          />
          <NumericField
            id="pf-prop-dd-total"
            label="Max DD (%)"
            value={values.prop_dd_total_pct}
            onChange={(value) => onChange("prop_dd_total_pct", value)}
            disabled={disabled}
            error={errors.prop_dd_total_pct}
            suffix="%"
            max="100"
            hint={
              values.prop_dd_tipo === "trailing"
                ? "Sobre el máximo alcanzado."
                : "Sobre el capital inicial."
            }
          />
        </div>
      </div>

      <div className="mt-3 rounded-[16px] border border-line bg-inset/60 p-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-dim">
          Pagos y fee
        </p>
        <div className="mt-2.5 grid grid-cols-2 gap-3">
          <NumericField
            id="pf-prop-split"
            label="Profit Split (%)"
            value={values.prop_profit_split_pct}
            onChange={(value) => onChange("prop_profit_split_pct", value)}
            disabled={disabled}
            error={errors.prop_profit_split_pct}
            suffix="%"
            max="100"
            hint="Tu parte de la ganancia positiva."
          />
          <NumericField
            id="pf-prop-fee"
            label="Fee pagado ($)"
            value={values.prop_fee_monto}
            onChange={(value) => onChange("prop_fee_monto", value)}
            disabled={disabled}
            error={errors.prop_fee_monto}
            prefix="$"
            max="9999999999.99"
            hint="Matrícula del challenge. 0 si no hay fee."
          />
        </div>
        <div className="mt-3">
          <p id="pf-prop-frequency-label" className="text-[10px] font-semibold uppercase tracking-[0.1em] text-dim">
            Frecuencia de pago
          </p>
          <div
            role="group"
            aria-labelledby="pf-prop-frequency-label"
            className="mt-2 grid grid-cols-3 gap-1.5"
          >
            {FREQUENCY_OPTIONS.map((option) => (
              <SegmentedButton
                key={option.value}
                active={values.prop_frecuencia_pago === option.value}
                onClick={() => onChange("prop_frecuencia_pago", option.value)}
                disabled={disabled}
                label={option.label}
                sublabel={option.sublabel}
              />
            ))}
          </div>
          {errors.prop_frecuencia_pago ? (
            <FieldMessage id="pf-prop-frequency-error" error={errors.prop_frecuencia_pago} />
          ) : null}
        </div>
      </div>

      <p className="mt-3 text-[10px] leading-relaxed text-dim">
        El Panel mide el progreso desde el inicio de la etapa actual (o desde la fecha de
        inicio general si aquella está vacía) y muestra los DD restantes con estas reglas.
        Cuando pases de fase o registres un retiro, reinicia la fecha de etapa.
      </p>
    </section>
  );
}
