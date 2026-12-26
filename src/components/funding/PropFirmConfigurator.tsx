"use client";

import {
  Building,
  CalendarRange,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Percent,
  ReceiptText,
  Rocket,
  Shuffle,
  ShieldCheck,
  SlidersHorizontal,
  Target,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import {
  PropFirmNumberField,
  PropFirmOptionGroup,
  PropFirmSwitch,
} from "@/components/funding/PropFirmFields";
import {
  cn,
  formatCurrency,
  formatDateWithYear,
  formatNumber,
  formatPercent,
  formatRR,
} from "@/lib/format";
import {
  PROP_FIRM_EVALUATION_RISK_OPTIONS,
  PROP_FIRM_FUNDED_RISK_OPTIONS,
  addPropFirmMonths,
  isIsoDateString,
  quarterStartDatesInRange,
  randomPropFirmOperatingDay,
  randomPropFirmStartDate,
  type PropFirmConfig,
  type PropFirmConfigField,
  type PropFirmConfigIssue,
  type PropFirmPhaseCount,
  type PropFirmPayoutFrequency,
  type PropFirmTotalDdType,
} from "@/lib/propFirmSimulator";
import type { System, SystemAsset } from "@/types/trading";

export type PropFirmSystemChoice = {
  system: System;
  tradeCount: number;
};

export type PropFirmAssetChoice = {
  systemAsset: SystemAsset;
  tradeCount: number;
  label: string;
};

export type PropFirmDateRange = { first: string; last: string };

export type PropFirmConfiguratorProps = {
  config: PropFirmConfig;
  issues: readonly PropFirmConfigIssue[];
  systemChoices: readonly PropFirmSystemChoice[];
  assetChoices: readonly PropFirmAssetChoice[];
  selectedTradeCount: number;
  filteredRange: PropFirmDateRange | null;
  /** Primer y último trade disponible de la selección actual (sin corte de fecha). */
  availableRange: PropFirmDateRange | null;
  /** Días operativos exactos de la selección actual (sin aplicar el corte de fecha). */
  availableOperatingDates: readonly string[];
  /** Aplica un cambio. `customRules` marca el preset como «Personalizada». */
  onPatch: (patch: Partial<PropFirmConfig>, customRules?: boolean) => void;
  onSelectSystem: (systemId: string) => void;
};

const CAPITAL_PRESETS = [10_000, 25_000, 50_000, 100_000, 200_000] as const;

function capitalChipLabel(value: number): string {
  return value >= 1_000 ? `$${Number((value / 1_000).toFixed(1))}k` : `$${value}`;
}

function percentPoints(value: number): string | null {
  if (!Number.isFinite(value)) return null;
  return formatPercent(value, { decimals: Number.isInteger(value) ? 0 : 2 });
}

function riskChipLabel(value: number): string {
  const decimals = Number.isInteger(value)
    ? 0
    : Number.isInteger(value * 10)
      ? 1
      : Number.isInteger(value * 100)
        ? 2
        : 3;
  return `${formatNumber(value, decimals)}%`;
}

function riskPresetOptions(base: readonly number[], current: number): number[] {
  const values = new Set<number>(base);
  if (Number.isFinite(current) && current > 0) values.add(current);
  return [...values].sort((a, b) => a - b);
}

function ConfigSection({
  step,
  icon: Icon,
  title,
  description,
  children,
}: {
  step: string;
  icon: LucideIcon;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-line p-4 sm:p-5" aria-label={title}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-[9px] border border-mint/15 bg-mint/[0.05] text-mint">
          <Icon className="size-3.5" strokeWidth={1.85} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="font-mono text-[8.5px] font-medium uppercase tracking-[0.14em] text-dim">
            {step}
          </p>
          <h3 className="mt-0.5 text-[13px] font-semibold tracking-[-0.015em] text-ink">
            {title}
          </h3>
          <p className="mt-0.5 text-[10.5px] leading-snug text-dim">{description}</p>
        </div>
      </div>
      <div className="mt-3.5">{children}</div>
    </section>
  );
}

const QUARTER_MONTH_LABELS: Record<string, string> = {
  "01": "ene",
  "04": "abr",
  "07": "jul",
  "10": "oct",
};

type QuarterGroup = {
  year: string;
  entries: Array<{ date: string; label: string }>;
};

function buildQuarterGroups(dates: readonly string[]): QuarterGroup[] {
  const groups: QuarterGroup[] = [];
  for (const date of dates) {
    const year = date.slice(0, 4);
    const entry = {
      date,
      label: QUARTER_MONTH_LABELS[date.slice(5, 7)] ?? date.slice(5, 7),
    };
    const last = groups[groups.length - 1];
    if (last && last.year === year) last.entries.push(entry);
    else groups.push({ year, entries: [entry] });
  }
  return groups;
}

/**
 * Selector destacado de la fecha de inicio del challenge. Vive arriba del
 * configurador y ofrece atajos de un clic: inicio del historial, primeros
 * días de trimestre, ±1 mes, un mes aleatorio y un día operativo aleatorio.
 */
function ChallengeStartPanel({
  config,
  availableRange,
  availableOperatingDates,
  filteredRange,
  selectedTradeCount,
  error,
  onPatch,
}: {
  config: PropFirmConfig;
  availableRange: PropFirmDateRange | null;
  availableOperatingDates: readonly string[];
  filteredRange: PropFirmDateRange | null;
  selectedTradeCount: number;
  error?: string;
  onPatch: (patch: Partial<PropFirmConfig>) => void;
}) {
  const range = availableRange;
  const currentStart = isIsoDateString(config.startDate) ? config.startDate : null;
  const quarterGroups = buildQuarterGroups(
    range ? quarterStartDatesInRange(range.first, range.last) : [],
  );

  // Para ±1 mes partimos de la fecha actual; si quedó a la derecha del
  // historial usamos el último día con trades para poder retroceder.
  const baseDate = !range
    ? null
    : currentStart === null
      ? range.first
      : currentStart > range.last
        ? range.last
        : currentStart;
  const previousMonth = baseDate ? addPropFirmMonths(baseDate, -1) : null;
  const nextMonth = baseDate ? addPropFirmMonths(baseDate, 1) : null;
  const canStepBack = Boolean(range && previousMonth && previousMonth >= range.first);
  const canStepForward = Boolean(range && nextMonth && nextMonth <= range.last);
  const historyStart = range?.first ?? null;
  const historyStartActive = Boolean(historyStart && config.startDate === historyStart);

  const shortcutClass =
    "inline-flex min-h-10 items-center justify-center gap-1 rounded-full border px-3 font-mono text-[9.5px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:cursor-not-allowed disabled:opacity-35";

  return (
    <section
      aria-labelledby="fondeo-challenge-start-title"
      className="relative border-t border-mint/15 bg-mint/[0.035] p-4 sm:p-5"
    >
      <div
        className="pointer-events-none absolute -right-12 -top-16 size-44 rounded-full bg-mint/[0.055] blur-3xl"
        aria-hidden="true"
      />
      <div className="relative">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-[11px] border border-mint/25 bg-mint/[0.08] text-mint">
            <CalendarRange className="size-4" strokeWidth={1.85} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="eyebrow text-mint">Punto de partida</p>
            <h3
              id="fondeo-challenge-start-title"
              className="mt-0.5 text-[15px] font-semibold tracking-[-0.025em] text-ink sm:text-[16px]"
            >
              Fecha de inicio del challenge
            </h3>
            <p className="mt-0.5 text-[10.5px] leading-snug text-dim">
              Rebobina desde aquí: entran los trades reales con fecha operativa igual o posterior
              (inclusive).
            </p>
          </div>
        </div>

        <div className="mt-3">
          <label htmlFor="fondeo-start-date" className="sr-only">
            Fecha de inicio del challenge
          </label>
          <div className="relative">
            <CalendarDays
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-mint"
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <input
              id="fondeo-start-date"
              type="date"
              value={config.startDate ?? ""}
              onChange={(event) => onPatch({ startDate: event.target.value || null })}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "fondeo-start-date-error" : undefined}
              className="field h-12 min-h-12 w-full border-mint/30 bg-surface pl-9 pr-2 font-mono text-[15px] font-semibold tabular-nums"
            />
          </div>
          {error ? (
            <p
              id="fondeo-start-date-error"
              role="alert"
              className="mt-1 text-[10px] leading-snug text-coral"
            >
              {error}
            </p>
          ) : null}
        </div>

        <div
          role="group"
          aria-label="Atajos para mover la fecha de inicio"
          className="mt-2.5 flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            aria-pressed={historyStartActive}
            disabled={!historyStart}
            onClick={() => historyStart && onPatch({ startDate: historyStart })}
            title="Primer día con trades disponibles para esta selección"
            className={cn(
              shortcutClass,
              historyStartActive
                ? "border-mint/40 bg-mint/[0.1] text-mint"
                : "border-line bg-veil text-mist hover:border-line-strong hover:text-ink",
            )}
          >
            Inicio del historial
          </button>
          <span className="mx-0.5 hidden h-5 w-px bg-line sm:block" aria-hidden="true" />
          <button
            type="button"
            disabled={!canStepBack}
            onClick={() => previousMonth && canStepBack && onPatch({ startDate: previousMonth })}
            title={previousMonth ? `Ir al ${formatDateWithYear(previousMonth)}` : undefined}
            aria-label="Un mes antes"
            className={cn(
              shortcutClass,
              "border-line bg-veil text-mist hover:border-line-strong hover:text-ink",
            )}
          >
            <ChevronLeft className="size-3.5" strokeWidth={2} aria-hidden="true" />
            −1 mes
          </button>
          <button
            type="button"
            disabled={!canStepForward}
            onClick={() => nextMonth && canStepForward && onPatch({ startDate: nextMonth })}
            title={nextMonth ? `Ir al ${formatDateWithYear(nextMonth)}` : undefined}
            aria-label="Un mes después"
            className={cn(
              shortcutClass,
              "border-line bg-veil text-mist hover:border-line-strong hover:text-ink",
            )}
          >
            +1 mes
            <ChevronRight className="size-3.5" strokeWidth={2} aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!range}
            onClick={() => {
              if (!range) return;
              const next = randomPropFirmStartDate(
                range.first,
                range.last,
                config.startDate,
              );
              if (next) onPatch({ startDate: next });
            }}
            title="Saltar a un mes aleatorio con trades disponibles"
            className={cn(
              shortcutClass,
              "border-mint/25 bg-mint/[0.055] text-mint hover:border-mint/45 hover:bg-mint/[0.09]",
            )}
          >
            <Shuffle className="size-3.5" strokeWidth={1.9} aria-hidden="true" />
            Mes aleatorio
          </button>
          <button
            type="button"
            disabled={availableOperatingDates.length === 0}
            onClick={() => {
              const next = randomPropFirmOperatingDay(
                availableOperatingDates,
                config.startDate,
              );
              if (next) onPatch({ startDate: next });
            }}
            title="Saltar a un día operativo real aleatorio dentro del rango disponible"
            className={cn(
              shortcutClass,
              "border-mint/25 bg-mint/[0.055] text-mint hover:border-mint/45 hover:bg-mint/[0.09]",
            )}
          >
            <Shuffle className="size-3.5" strokeWidth={1.9} aria-hidden="true" />
            Día aleatorio
          </button>
        </div>

        <div className="mt-3">
          <p className="text-[9px] font-medium uppercase tracking-[0.1em] text-dim">
            1er día de cada trimestre
          </p>
          {quarterGroups.length > 0 ? (
            <div className="mt-1.5 grid gap-1.5">
              {quarterGroups.map((group) => (
                <div key={group.year} className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="w-8 shrink-0 font-mono text-[9px] font-medium tabular-nums text-faint"
                    aria-hidden="true"
                  >
                    {group.year}
                  </span>
                  {group.entries.map((entry) => {
                    const active = config.startDate === entry.date;
                    return (
                      <button
                        key={entry.date}
                        type="button"
                        aria-pressed={active}
                        aria-label={`Inicio del ${formatDateWithYear(entry.date)}`}
                        title={`Empezar el ${formatDateWithYear(entry.date)}`}
                        onClick={() => onPatch({ startDate: entry.date })}
                        className={cn(
                          "min-h-9 min-w-[46px] rounded-full border px-2.5 font-mono text-[9px] font-semibold uppercase tracking-[0.05em]",
                          "transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                          active
                            ? "border-mint/40 bg-mint/[0.12] text-mint"
                            : "border-line bg-veil text-mist hover:border-line-strong hover:text-ink",
                        )}
                      >
                        {entry.label}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-1.5 text-[10px] text-faint">
              Sin trimestres disponibles para esta selección.
            </p>
          )}
        </div>

        <div className="surface-inset mt-3 px-3.5 py-3">
          {filteredRange ? (
            <>
              <p className="text-[11.5px] leading-snug text-mist">
                <span className="font-mono text-[15px] font-semibold tabular-nums text-mint">
                  {formatNumber(selectedTradeCount, 0)}
                </span>{" "}
                {selectedTradeCount === 1 ? "operación real" : "operaciones reales"} entrarán a
                la simulación.
              </p>
              <p className="mt-1 font-mono text-[9.5px] text-dim">
                {filteredRange.first === filteredRange.last
                  ? formatDateWithYear(filteredRange.first)
                  : `${formatDateWithYear(filteredRange.first)} → ${formatDateWithYear(
                      filteredRange.last,
                    )}`}
              </p>
            </>
          ) : (
            <p className="text-[11.5px] leading-snug text-gold">
              No hay operaciones reales con esta combinación de sistema, activos y fecha. Amplía
              la selección o adelanta la fecha de inicio.
            </p>
          )}
        </div>
        <p className="mt-2 text-[9.5px] leading-relaxed text-faint">
          La fecha solo filtra los trades de las sesiones marcadas (fecha operativa ≥ inicio). El
          capital y las demás reglas no cambian al moverla.
        </p>
      </div>
    </section>
  );
}

export function PropFirmConfigurator({
  config,
  issues,
  systemChoices,
  assetChoices,
  selectedTradeCount,
  filteredRange,
  availableRange,
  availableOperatingDates,
  onPatch,
  onSelectSystem,
}: PropFirmConfiguratorProps) {
  const issueByField = new Map<PropFirmConfigField, string>();
  for (const issue of issues) {
    if (!issueByField.has(issue.field)) issueByField.set(issue.field, issue.message);
  }
  const errorFor = (field: PropFirmConfigField): string | undefined => issueByField.get(field);

  const capitalIsValid = Number.isFinite(config.capital) && config.capital > 0;
  const evaluationRiskIsValid =
    Number.isFinite(config.evaluationRiskPct) && config.evaluationRiskPct > 0;
  const fundedRiskIsValid =
    Number.isFinite(config.fundedRiskPct) && config.fundedRiskPct > 0;
  const oneRAtEvaluation =
    capitalIsValid && evaluationRiskIsValid
      ? (config.capital * config.evaluationRiskPct) / 100
      : null;
  const oneRAtFunded =
    capitalIsValid && fundedRiskIsValid
      ? (config.capital * config.fundedRiskPct) / 100
      : null;
  const evaluationRiskPresets = riskPresetOptions(
    PROP_FIRM_EVALUATION_RISK_OPTIONS,
    config.evaluationRiskPct,
  );
  const fundedRiskPresets = riskPresetOptions(
    PROP_FIRM_FUNDED_RISK_OPTIONS,
    config.fundedRiskPct,
  );

  const targetMoney = (targetPct: number): string | undefined =>
    capitalIsValid && Number.isFinite(targetPct) && targetPct > 0
      ? `≈ ${formatCurrency((config.capital * targetPct) / 100, "USD")} de beneficio`
      : undefined;

  const onDemandLabel = percentPoints(config.onDemandTargetPct);
  const selectedAssetIds = new Set(config.systemAssetIds);
  const selectedAssetsCount = assetChoices.filter((choice) =>
    selectedAssetIds.has(choice.systemAsset.id),
  ).length;

  const phases = config.phases;
  const phasesOptions = [
    { value: 1 as PropFirmPhaseCount, label: "1 Fase" },
    { value: 2 as PropFirmPhaseCount, label: "2 Fases" },
    { value: 0 as PropFirmPhaseCount, label: "Directo", sublabel: "A fondeada" },
  ];
  const ddOptions = [
    { value: "estatico" as PropFirmTotalDdType, label: "Estático", sublabel: "Capital inicial" },
    { value: "trailing" as PropFirmTotalDdType, label: "Trailing", sublabel: "Máximo alcanzado" },
  ];
  const payoutOptions = [
    { value: "quincenal" as PropFirmPayoutFrequency, label: "Quincenal", sublabel: "Cada 14 días" },
    { value: "mensual" as PropFirmPayoutFrequency, label: "Mensual", sublabel: "Cada 30 días" },
    { value: "a-demanda" as PropFirmPayoutFrequency, label: "A demanda", sublabel: "Al llegar a X%" },
  ];

  return (
    <section
      id="fondeo-configurador"
      aria-labelledby="fondeo-config-title"
      className="surface-card scroll-mt-24 overflow-hidden lg:scroll-mt-8"
    >
      <div className="hairline-top" aria-hidden="true" />
      <header className="flex items-start gap-3 p-4 pb-4 sm:p-5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-[11px] border border-mint/15 bg-mint/[0.05] text-mint">
          <SlidersHorizontal className="size-4" strokeWidth={1.85} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="eyebrow text-mint">Configurador</p>
          <h2
            id="fondeo-config-title"
            className="mt-1 text-[18px] font-semibold tracking-[-0.03em] text-ink sm:text-[20px]"
          >
            Reglas de tu challenge
          </h2>
          <p className="mt-1 text-[11px] leading-snug text-dim">
            Todo es editable y se recalcula al instante. Nada se guarda ni modifica tus
            trades o cuentas.
          </p>
        </div>
      </header>

      <ChallengeStartPanel
        config={config}
        availableRange={availableRange}
        availableOperatingDates={availableOperatingDates}
        filteredRange={filteredRange}
        selectedTradeCount={selectedTradeCount}
        error={errorFor("startDate")}
        onPatch={onPatch}
      />

      <ConfigSection
        step="01 · Cuenta"
        icon={Wallet}
        title="Capital de la cuenta"
        description="Cuenta simulada en USD. El capital se reinicia al cambiar de fase y después de cada retiro."
      >
        <PropFirmNumberField
          id="fondeo-capital"
          label="Capital de la cuenta"
          value={config.capital}
          onChange={(value) => onPatch({ capital: value })}
          prefix="$"
          error={errorFor("capital")}
          hint="Ejemplos: $10.000, $25.000, $50.000, $100.000 o $200.000."
        />
        <div
          role="group"
          aria-label="Capitales rápidos"
          className="mt-2 flex flex-wrap gap-1.5"
        >
          {CAPITAL_PRESETS.map((value) => {
            const active = Math.abs(config.capital - value) < 1e-9;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                onClick={() => onPatch({ capital: value })}
                className={cn(
                  "min-h-9 rounded-full border px-3 font-mono text-[10.5px] font-semibold tabular-nums",
                  "transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                  active
                    ? "border-mint/40 bg-mint/[0.1] text-mint"
                    : "border-line bg-veil text-mist hover:border-line-strong hover:text-ink",
                )}
              >
                {capitalChipLabel(value)}
              </button>
            );
          })}
        </div>
      </ConfigSection>

      <ConfigSection
        step="02 · Universo"
        icon={Building}
        title="Sistema, activos y sesiones"
        description="Marca qué sesiones Activo + Sistema operarías en esta cuenta. Solo trades reales: los demo nunca entran."
      >
        <div role="group" aria-label="Sistema R:R" className="grid grid-cols-2 gap-2">
          {systemChoices.map(({ system, tradeCount }) => {
            const active = config.systemId === system.id;
            return (
              <button
                key={system.id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectSystem(system.id)}
                className={cn(
                  "flex min-h-[56px] flex-col items-start justify-center rounded-[15px] border px-3 py-2 text-left",
                  "transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                  active
                    ? "border-mint/40 bg-mint/[0.08]"
                    : "border-line bg-inset hover:border-line-strong hover:bg-veil",
                )}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span
                    className={cn(
                      "font-mono text-[13px] font-semibold tracking-[-0.01em]",
                      active ? "text-ink" : "text-mist",
                    )}
                  >
                    {formatRR(Number(system.rr_objetivo))}
                  </span>
                  {active ? (
                    <Check className="size-3.5 text-mint" strokeWidth={2.4} aria-hidden="true" />
                  ) : null}
                </span>
                <span className="mt-0.5 text-[9.5px] leading-snug text-dim">
                  {formatNumber(tradeCount, 0)} trades reales
                  {system.activo ? "" : " · pausado"}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
            Activos y sesiones
          </p>
          <div className="flex items-center gap-1.5">
            <span className="mr-1 font-mono text-[9px] text-faint" aria-hidden="true">
              {selectedAssetsCount}/{assetChoices.length}
            </span>
            <button
              type="button"
              onClick={() =>
                onPatch({ systemAssetIds: assetChoices.map((choice) => choice.systemAsset.id) })
              }
              disabled={assetChoices.length === 0 || selectedAssetsCount === assetChoices.length}
              className="inline-flex min-h-9 items-center rounded-full border border-line px-2.5 font-mono text-[9px] font-medium uppercase tracking-[0.06em] text-mist transition-colors hover:border-mint/35 hover:text-mint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:cursor-not-allowed disabled:opacity-40"
            >
              Todos
            </button>
            <button
              type="button"
              onClick={() => onPatch({ systemAssetIds: [] })}
              disabled={assetChoices.length === 0 || selectedAssetsCount === 0}
              className="inline-flex min-h-9 items-center rounded-full border border-line px-2.5 font-mono text-[9px] font-medium uppercase tracking-[0.06em] text-mist transition-colors hover:border-mint/35 hover:text-mint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:cursor-not-allowed disabled:opacity-40"
            >
              Ninguno
            </button>
          </div>
        </div>

        {assetChoices.length > 0 ? (
          <div className="mt-2 grid gap-1.5">
            {assetChoices.map(({ systemAsset, tradeCount, label }) => {
              const checked = selectedAssetIds.has(systemAsset.id);
              return (
                <button
                  key={systemAsset.id}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  title={label}
                  onClick={() =>
                    onPatch({
                      systemAssetIds: checked
                        ? config.systemAssetIds.filter((id) => id !== systemAsset.id)
                        : [...config.systemAssetIds, systemAsset.id],
                    })
                  }
                  className={cn(
                    "flex min-h-11 w-full items-center gap-2.5 rounded-[13px] border px-3 py-2 text-left",
                    "transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                    checked
                      ? "border-mint/30 bg-mint/[0.055]"
                      : "border-line bg-inset hover:border-line-strong hover:bg-veil",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-[18px] shrink-0 items-center justify-center rounded-[6px] border transition-colors duration-150",
                      checked
                        ? "border-mint bg-mint text-on-mint"
                        : "border-line-strong bg-veil-soft text-transparent",
                    )}
                    aria-hidden="true"
                  >
                    <Check className="size-3" strokeWidth={2.7} />
                  </span>
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate text-[12px] font-semibold tracking-[-0.005em]",
                      checked ? "text-ink" : "text-mist",
                    )}
                  >
                    {label}
                  </span>
                  <span className="shrink-0 font-mono text-[9px] tabular-nums text-dim">
                    {formatNumber(tradeCount, 0)} trades
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="surface-inset mt-2 px-3.5 py-3 text-[11px] leading-snug text-dim">
            Este sistema todavía no tiene activos configurados.
          </p>
        )}

        {errorFor("systemId") ? (
          <p role="alert" className="mt-2 text-[10px] text-coral">
            {errorFor("systemId")}
          </p>
        ) : null}
        {errorFor("systemAssetIds") ? (
          <p role="alert" className="mt-2 text-[10px] text-coral">
            {errorFor("systemAssetIds")}
          </p>
        ) : null}
      </ConfigSection>

      <ConfigSection
        step="03 · Riesgo"
        icon={Gauge}
        title="Doble riesgo: evaluación y cuenta fondeada"
        description="Las Fases 1 y 2 usan el riesgo de evaluación; desde el primer trade de la etapa Fondeada se aplica automáticamente el riesgo de fondeada."
      >
        <div className="grid gap-4">
          <div>
            <PropFirmNumberField
              id="fondeo-evaluation-risk"
              label="Riesgo en Evaluación (%)"
              value={config.evaluationRiskPct}
              onChange={(value) => onPatch({ evaluationRiskPct: value })}
              suffix="%"
              error={errorFor("evaluationRiskPct")}
              hint={
                oneRAtEvaluation !== null
                  ? `Se aplica en Fase 1 y Fase 2. 1 R ≈ ${formatCurrency(
                      oneRAtEvaluation,
                      "USD",
                    )} al abrir la cuenta${
                      config.compounding
                        ? " (con compuesto se recalcula en cada trade)"
                        : " (riesgo fijo)"
                    }.`
                  : "Se aplica durante Fase 1 y Fase 2."
              }
            />
            <div
              role="group"
              aria-label="Presets rápidos de riesgo en Evaluación"
              className="mt-2 flex flex-wrap items-center gap-1.5"
            >
              <span className="font-mono text-[8.5px] font-medium uppercase tracking-[0.08em] text-dim">
                Evaluación
              </span>
              {evaluationRiskPresets.map((risk) => {
                const active = Math.abs(config.evaluationRiskPct - risk) < 1e-9;
                return (
                  <button
                    key={risk}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onPatch({ evaluationRiskPct: risk })}
                    className={cn(
                      "min-h-9 rounded-full border px-3 font-mono text-[10.5px] font-semibold tabular-nums",
                      "transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                      active
                        ? "border-mint/40 bg-mint/[0.1] text-mint"
                        : "border-line bg-veil text-mist hover:border-line-strong hover:text-ink",
                    )}
                  >
                    {riskChipLabel(risk)}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <PropFirmNumberField
              id="fondeo-funded-risk"
              label="Riesgo en Cuenta Fondeada (%)"
              value={config.fundedRiskPct}
              onChange={(value) => onPatch({ fundedRiskPct: value })}
              suffix="%"
              error={errorFor("fundedRiskPct")}
              hint={
                oneRAtFunded !== null
                  ? `Desde el primer trade de la etapa Fondeada. 1 R ≈ ${formatCurrency(
                      oneRAtFunded,
                      "USD",
                    )} al abrir la fondeada${
                      config.compounding
                        ? " (con compuesto se recalcula en cada trade)"
                        : " (riesgo fijo)"
                    }.`
                  : "Desde el primer trade de la etapa Fondeada."
              }
            />
            <div
              role="group"
              aria-label="Presets rápidos de riesgo en Cuenta Fondeada"
              className="mt-2 flex flex-wrap items-center gap-1.5"
            >
              <span className="font-mono text-[8.5px] font-medium uppercase tracking-[0.08em] text-dim">
                Fondeada
              </span>
              {fundedRiskPresets.map((risk) => {
                const active = Math.abs(config.fundedRiskPct - risk) < 1e-9;
                return (
                  <button
                    key={risk}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onPatch({ fundedRiskPct: risk })}
                    className={cn(
                      "min-h-9 rounded-full border px-3 font-mono text-[10.5px] font-semibold tabular-nums",
                      "transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                      active
                        ? "border-gold/40 bg-gold/[0.1] text-gold"
                        : "border-line bg-veil text-mist hover:border-line-strong hover:text-ink",
                    )}
                  >
                    {riskChipLabel(risk)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <div className="mt-3">
          <PropFirmSwitch
            checked={config.compounding}
            onChange={(checked) => onPatch({ compounding: checked })}
            label="Interés compuesto"
            description={
              config.compounding
                ? "El riesgo en $ de cada etapa se recalcula sobre el equity previo a cada trade."
                : "Riesgo fijo en $: el % de la etapa sobre el capital inicial."
            }
          />
        </div>
        <p className="mt-2.5 text-[10px] leading-relaxed text-faint">
          La aprobación de la última fase se comprueba al cierre del día; la cuenta fondeada
          empieza el siguiente día operativo con su balance reiniciado y ya usa el riesgo de
          Fondeada en su primer trade. En Directo a Fondeada se aplica ese riesgo desde el
          principio.
        </p>
      </ConfigSection>

      <ConfigSection
        step="04 · Evaluación"
        icon={Target}
        title="Fases, objetivos y días mínimos"
        description="La fase se aprueba al cierre de un día operativo cuando el equity alcanza el objetivo y ya cumpliste los días mínimos."
      >
        <PropFirmOptionGroup
          label="Fases de evaluación"
          value={config.phases}
          options={phasesOptions}
          onChange={(value) => onPatch({ phases: value }, true)}
        />

        {phases === 0 ? (
          <div className="surface-inset mt-3 flex items-start gap-2.5 px-3.5 py-3">
            <Rocket className="mt-0.5 size-4 shrink-0 text-mint" strokeWidth={1.8} aria-hidden="true" />
            <p className="text-[11px] leading-relaxed text-mist">
              Modo directo: el primer día operativo ya es cuenta fondeada. No hay objetivos
              de evaluación ni días mínimos; solo aplican el riesgo de Fondeada y los
              drawdowns.
            </p>
          </div>
        ) : (
          <>
            <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-3">
              <PropFirmNumberField
                id="fondeo-target-1"
                label="Objetivo Fase 1"
                value={config.phase1TargetPct}
                onChange={(value) => onPatch({ phase1TargetPct: value }, true)}
                suffix="%"
                error={errorFor("phase1TargetPct")}
                hint={targetMoney(config.phase1TargetPct)}
              />
              {phases === 2 ? (
                <PropFirmNumberField
                  id="fondeo-target-2"
                  label="Objetivo Fase 2"
                  value={config.phase2TargetPct}
                  onChange={(value) => onPatch({ phase2TargetPct: value }, true)}
                  suffix="%"
                  error={errorFor("phase2TargetPct")}
                  hint={targetMoney(config.phase2TargetPct)}
                />
              ) : null}
              <PropFirmNumberField
                id="fondeo-min-days-1"
                label="Días mínimos Fase 1"
                value={config.phase1MinDays}
                onChange={(value) => onPatch({ phase1MinDays: value }, true)}
                suffix="días"
                error={errorFor("phase1MinDays")}
                hint="0 = sin mínimo. Solo cuentan días con trades."
              />
              {phases === 2 ? (
                <PropFirmNumberField
                  id="fondeo-min-days-2"
                  label="Días mínimos Fase 2"
                  value={config.phase2MinDays}
                  onChange={(value) => onPatch({ phase2MinDays: value }, true)}
                  suffix="días"
                  error={errorFor("phase2MinDays")}
                  hint="0 = sin mínimo. Solo cuentan días con trades."
                />
              ) : null}
            </div>
            <p className="mt-2.5 text-[10px] leading-relaxed text-faint">
              Día operativo = fecha con al menos una operación dentro de la selección. Si tocas
              el objetivo antes de cumplir el mínimo, la fase sigue abierta y el mercado
              puede devolverte por debajo.
            </p>
          </>
        )}
      </ConfigSection>

      <ConfigSection
        step="05 · Drawdown"
        icon={ShieldCheck}
        title="Límites que queman la cuenta"
        description="El límite se vigila después de cada operación: si una la toca, la cuenta se quema en el acto."
      >
        <div className="grid grid-cols-2 gap-x-3 gap-y-3">
          <PropFirmNumberField
            id="fondeo-daily-dd"
            label="Pérdida máxima diaria"
            value={config.maxDailyLossPct}
            onChange={(value) => onPatch({ maxDailyLossPct: value }, true)}
            suffix="%"
            error={errorFor("maxDailyLossPct")}
            hint="Sobre el equity al inicio del día operativo."
          />
          <PropFirmNumberField
            id="fondeo-total-dd"
            label="Pérdida máxima total"
            value={config.maxTotalLossPct}
            onChange={(value) => onPatch({ maxTotalLossPct: value }, true)}
            suffix="%"
            error={errorFor("maxTotalLossPct")}
            hint={
              config.totalDdType === "trailing"
                ? "Sobre el máximo alcanzado en la etapa."
                : "Sobre el capital inicial de la etapa."
            }
          />
        </div>
        <PropFirmOptionGroup
          className="mt-3"
          label="Tipo de drawdown total"
          value={config.totalDdType}
          options={ddOptions}
          onChange={(value) => onPatch({ totalDdType: value }, true)}
        />
        <p className="mt-2.5 text-[10px] leading-relaxed text-faint">
          {config.totalDdType === "trailing"
            ? "El trailing persigue el máximo de equity de la etapa y vuelve al capital inicial al cambiar de fase o cobrar un retiro."
            : "El estático mantiene el suelo fijo en el capital inicial de la etapa, aunque el balance suba."}{" "}
          La pérdida diaria siempre se mide contra el equity de apertura del día.
        </p>
      </ConfigSection>

      <ConfigSection
        step="06 · Pagos"
        icon={ReceiptText}
        title="Fondeo, profit split y reembolso"
        description="Lo que cobras ya fondeado: split sobre la ganancia positiva del ciclo y devolución del fee en el primer retiro."
      >
        <div className="grid grid-cols-2 gap-x-3 gap-y-3">
          <PropFirmNumberField
            id="fondeo-profit-split"
            label="Profit split para ti"
            value={config.profitSplitPct}
            onChange={(value) => onPatch({ profitSplitPct: value }, true)}
            suffix="%"
            error={errorFor("profitSplitPct")}
            hint="Sobre la ganancia bruta positiva del ciclo."
          />
          <PropFirmNumberField
            id="fondeo-fee-refund"
            label="Reembolso de matrícula"
            value={config.feeRefund}
            onChange={(value) => onPatch({ feeRefund: value })}
            prefix="$"
            error={errorFor("feeRefund")}
            hint="Opcional. Se suma una sola vez al primer retiro."
          />
        </div>

        <PropFirmOptionGroup
          className="mt-3"
          label="Frecuencia de pagos"
          value={config.payoutFrequency}
          options={payoutOptions}
          onChange={(value) => onPatch({ payoutFrequency: value }, true)}
        />

        {config.payoutFrequency === "a-demanda" ? (
          <div className="mt-3">
            <PropFirmNumberField
              id="fondeo-on-demand-target"
              label="Objetivo para retirar a demanda"
              value={config.onDemandTargetPct}
              onChange={(value) => onPatch({ onDemandTargetPct: value }, true)}
              suffix="%"
              error={errorFor("onDemandTargetPct")}
              hint={
                onDemandLabel
                  ? `Se dispara al cierre del primer día con +${onDemandLabel} de ganancia sobre el capital inicial.`
                  : "Se evalúa al cierre de cada día operativo."
              }
            />
          </div>
        ) : (
          <p className="mt-2.5 text-[10px] leading-relaxed text-faint">
            Los cortes van por calendario desde que arranca la cuenta fondeada. Si vencen en
            un día sin operaciones, se liquidan con el cierre del siguiente día operativo.
          </p>
        )}
        <p className="mt-2 text-[10px] leading-relaxed text-faint">
          Solo se cobra si el ciclo cierra por encima del capital inicial. Tras cada retiro el
          balance (y el trailing) vuelven al capital inicial; una pérdida sin retiro se arrastra.
        </p>
      </ConfigSection>

      <footer className="border-t border-line bg-veil-soft px-4 py-3.5 sm:px-5">
        <div className="flex items-start gap-2.5">
          <Percent className="mt-0.5 size-3.5 shrink-0 text-dim" strokeWidth={1.8} aria-hidden="true" />
          <p className="text-[10px] leading-relaxed text-dim">
            Presets orientativos: FTMO, FundingPips, The5ers, Alpha Capital y otras cambian
            reglas por promoción. Edita cada valor con las condiciones reales de tu cuenta.
          </p>
        </div>
        <div className="mt-3 xl:hidden">
          <a href="#fondeo-resultado" className="btn-primary min-h-11 w-full text-[12px]">
            Ver resultado de la simulación
          </a>
        </div>
      </footer>
    </section>
  );
}
