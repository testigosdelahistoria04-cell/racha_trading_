"use client";

import {
  ArrowLeftRight,
  CalendarRange,
  ChevronDown,
  GitCompareArrows,
  Info,
  ListFilter,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { SystemComparisonChart } from "@/components/analytics/SystemComparisonChart";
import {
  AssetComparisonTable,
  SystemComparisonTable,
} from "@/components/analytics/SystemComparisonTables";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { cn, formatRR } from "@/lib/format";
import {
  compareTradingSystems,
  type SystemComparison,
  type SystemComparisonSide,
} from "@/lib/tradingAnalytics";
import type { System } from "@/types/trading";

/* ========================================================================== */
/*  Selección inicial y helpers                                               */
/* ========================================================================== */

type AssetFilterState =
  | { kind: "common" }
  | { kind: "all" }
  | { kind: "asset"; symbol: string };

/**
 * Preferencias del comparador: 1:0.5 contra 1:0.75 si existen. Si el usuario
 * tiene otros R:R, se eligen los dos primeros por R:R objetivo ascendente.
 */
function pickDefaultSelection(systems: readonly System[]): {
  aId: string | null;
  bId: string | null;
} {
  if (systems.length === 0) return { aId: null, bId: null };

  const byTarget = (target: number) =>
    systems.find((system) => Math.abs(Number(system.rr_objetivo) - target) < 0.0005) ?? null;

  const a = byTarget(0.5) ?? systems[0];
  const b = byTarget(0.75) ?? systems.find((system) => system.id !== a.id) ?? null;

  return { aId: a.id, bId: b?.id ?? null };
}

function chipClassName(active: boolean): string {
  return cn(
    "inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-3.5 py-2 text-[11.5px] font-semibold transition-colors duration-150",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
    active
      ? "border-ink/25 bg-veil-strong text-ink"
      : "border-line bg-inset text-dim hover:border-line-strong hover:text-mist",
  );
}

/* ========================================================================== */
/*  Campos de la auditoría                                                    */
/* ========================================================================== */

function SystemSelect({
  side,
  id,
  value,
  systems,
  disabledId,
  onChange,
}: {
  side: "A" | "B";
  id: string;
  value: string;
  systems: readonly System[];
  disabledId: string | null;
  onChange: (systemId: string) => void;
}) {
  const isA = side === "A";
  const selected = systems.find((system) => system.id === value) ?? null;

  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="flex items-center gap-2">
          <span
            className={cn(
              "flex size-5 shrink-0 items-center justify-center rounded-md border font-mono text-[9px] font-bold",
              isA
                ? "border-mint/25 bg-mint/[0.07] text-mint"
                : "border-sky/25 bg-sky/[0.07] text-sky",
            )}
            aria-hidden="true"
          >
            {side}
          </span>
          <span className="text-[11px] font-semibold tracking-[-0.005em] text-ink">
            Sistema {side}
          </span>
        </label>
        <span className="font-mono text-[9px] uppercase tracking-[0.08em] text-faint">
          {selected ? `R:R ${formatRR(selected.rr_objetivo)}` : "R:R —"}
        </span>
      </div>

      <div className="relative mt-2">
        <span
          className={cn(
            "pointer-events-none absolute left-3.5 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full",
            isA ? "bg-mint" : "bg-sky",
          )}
          aria-hidden="true"
        />
        <select
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="h-12 w-full min-w-0 cursor-pointer appearance-none truncate rounded-xl border border-line-strong bg-inset pl-6 pr-9 text-[12.5px] font-semibold tracking-[-0.005em] text-ink outline-none transition-[border-color,box-shadow] focus:border-mint focus:ring-4 focus:ring-mint/20"
        >
          {systems.map((system) => {
            const isOther = system.id === disabledId;
            return (
              <option
                key={system.id}
                value={system.id}
                disabled={isOther}
                className="bg-surface text-ink"
              >
                {system.nombre}
                {isOther ? " · ya está en el otro lado" : ""}
              </option>
            );
          })}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-dim"
          strokeWidth={1.8}
          aria-hidden="true"
        />
      </div>
    </div>
  );
}

/* ========================================================================== */
/*  Estados vacíos                                                            */
/* ========================================================================== */

function NoSystemsPanel({ count }: { count: number }) {
  return (
    <section
      className="surface-card mt-5 overflow-hidden p-6 sm:p-8"
      aria-labelledby="comparison-no-systems-title"
    >
      <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-4">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-mint/15 bg-mint/[0.05] text-mint">
            <GitCompareArrows className="size-5" strokeWidth={1.7} aria-hidden="true" />
          </span>
          <div>
            <p className="eyebrow text-mint">Falta un rival</p>
            <h2
              id="comparison-no-systems-title"
              className="mt-2 text-[20px] font-semibold leading-tight tracking-[-0.035em] text-ink sm:text-[22px]"
            >
              {count === 0
                ? "Aún no hay sistemas para comparar"
                : "Necesitas dos sistemas R:R para comparar"}
            </h2>
            <p className="mt-2 max-w-xl text-[13px] leading-relaxed text-mist">
              Crea dos sistemas con objetivos R:R distintos en la Bitácora Maestra y registra
              operaciones en ambos. Después vuelve aquí para auditarlos lado a lado.
            </p>
          </div>
        </div>
        <Link href="/bitacora" className="btn-ghost shrink-0 px-4">
          Ir a la Bitácora Maestra
        </Link>
      </div>
    </section>
  );
}

function NoDataPanel({
  comparison,
  effectiveFilter,
  assetFilter,
  onShowAll,
  onShowCommon,
}: {
  comparison: SystemComparison;
  effectiveFilter: string;
  assetFilter: AssetFilterState;
  onShowAll: () => void;
  onShowCommon: () => void;
}) {
  const { availableAssets, commonAssets, selectedAssets } = comparison.meta;
  const { systemA, systemB } = comparison;

  let title = "Sin datos comparables";
  let description = "No hay operaciones para estos sistemas con los filtros actuales. Prueba a cambiar el rango o el activo.";

  if (availableAssets.length === 0) {
    title = "Sin operaciones en este rango";
    description = `No hay operaciones de ${systemA.nombre} ni de ${systemB.nombre} con las fechas elegidas. Amplía el rango o registra operaciones en la Bitácora Maestra.`;
  } else if (effectiveFilter === "common" && selectedAssets.length === 0) {
    title = "Sin activos en común con estos filtros";
    description = `${systemA.nombre} y ${systemB.nombre} no tienen operaciones en los mismos activos dentro del rango. Prueba a comparar todos los activos o amplía las fechas.`;
  } else if (assetFilter.kind === "asset") {
    title = `Sin operaciones de ${assetFilter.symbol}`;
    description = `Ninguno de los dos sistemas tiene operaciones de ${assetFilter.symbol} en el rango seleccionado. Elige otro activo o amplía las fechas.`;
  }

  const canShowAll = availableAssets.length > 0 && effectiveFilter === "common";
  const canShowCommon = effectiveFilter !== "common";

  return (
    <section
      className="surface-card mt-5 overflow-hidden p-6 sm:p-8"
      aria-labelledby="comparison-empty-title"
    >
      <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-4">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-mint/15 bg-mint/[0.05] text-mint">
            <GitCompareArrows className="size-5" strokeWidth={1.7} aria-hidden="true" />
          </span>
          <div>
            <p className="eyebrow text-mint">Sin muestra</p>
            <h2
              id="comparison-empty-title"
              className="mt-2 text-[20px] font-semibold leading-tight tracking-[-0.035em] text-ink sm:text-[22px]"
            >
              {title}
            </h2>
            <p className="mt-2 max-w-xl text-[13px] leading-relaxed text-mist">{description}</p>
            {effectiveFilter === "common" && commonAssets.length === 0 && availableAssets.length > 0 ? (
              <p className="mt-2 text-[11.5px] leading-relaxed text-dim">
                Activos con operaciones en alguno de los sistemas:{" "}
                <span className="font-mono text-mist">{availableAssets.join(", ")}</span>.
              </p>
            ) : null}
          </div>
        </div>

        {canShowAll || canShowCommon ? (
          <div className="flex shrink-0 flex-wrap gap-2">
            {canShowAll ? (
              <button type="button" onClick={onShowAll} className="btn-ghost px-4">
                Ver todos los activos
              </button>
            ) : null}
            {canShowCommon ? (
              <button type="button" onClick={onShowCommon} className="btn-ghost px-4">
                Ver activos en común
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

/* ========================================================================== */
/*  Vista principal                                                           */
/* ========================================================================== */

export function SystemComparator() {
  const { systems, trades, assets, systemAssets, activePortfolio } = useWorkspace();

  const [selection, setSelection] = useState<{ a: string | null; b: string | null } | null>(
    null,
  );
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [assetFilter, setAssetFilter] = useState<AssetFilterState>({ kind: "common" });

  const defaults = useMemo(() => pickDefaultSelection(systems), [systems]);

  const effectiveSelection = useMemo(() => {
    const hasSystem = (id: string | null | undefined): id is string =>
      Boolean(id) && systems.some((system) => system.id === id);

    let aId = hasSystem(selection?.a) ? selection.a : defaults.aId;
    let bId = hasSystem(selection?.b) ? selection.b : defaults.bId;

    if (aId && bId === aId) {
      bId = systems.find((system) => system.id !== aId)?.id ?? null;
    }

    return { aId: aId ?? null, bId: bId ?? null };
  }, [selection, systems, defaults]);

  const systemA = systems.find((system) => system.id === effectiveSelection.aId) ?? null;
  const systemB = systems.find((system) => system.id === effectiveSelection.bId) ?? null;

  const audienceIsDemo = Boolean(activePortfolio?.es_demo);
  const audienceTrades = useMemo(
    () => trades.filter((trade) => Boolean(trade.es_demo) === audienceIsDemo),
    [trades, audienceIsDemo],
  );

  const invalidRange = Boolean(dateFrom && dateTo && dateFrom > dateTo);

  // Universo de activos disponibles (sin filtro de activo) para alimentar los
  // chips y decidir si el filtro elegido sigue siendo válido tras cambiar fechas.
  const universeComparison = useMemo(() => {
    if (!systemA || !systemB || invalidRange) return null;
    return compareTradingSystems({
      trades: audienceTrades,
      systems,
      systemAId: systemA.id,
      systemBId: systemB.id,
      assets,
      systemAssets,
      assetFilter: "all",
      dateFrom: dateFrom || null,
      dateTo: dateTo || null,
    });
  }, [audienceTrades, systems, assets, systemAssets, systemA, systemB, invalidRange, dateFrom, dateTo]);

  const availableAssets = universeComparison?.meta.availableAssets ?? [];
  const commonAssets = universeComparison?.meta.commonAssets ?? [];

  const effectiveFilter: "common" | "all" | string =
    assetFilter.kind === "common"
      ? "common"
      : assetFilter.kind === "all"
        ? "all"
        : availableAssets.includes(assetFilter.symbol)
          ? assetFilter.symbol
          : "common";

  // Si un activo seleccionado deja de existir en el rango, volvemos a "En común"
  // para que el estado visible coincida con lo que se está comparando.
  useEffect(() => {
    if (invalidRange) return;
    if (assetFilter.kind === "asset" && !availableAssets.includes(assetFilter.symbol)) {
      setAssetFilter({ kind: "common" });
    }
  }, [assetFilter, availableAssets, invalidRange]);

  const comparison = useMemo(() => {
    if (!systemA || !systemB || invalidRange) return null;
    if (effectiveFilter === "all" && universeComparison) return universeComparison;
    return compareTradingSystems({
      trades: audienceTrades,
      systems,
      systemAId: systemA.id,
      systemBId: systemB.id,
      assets,
      systemAssets,
      assetFilter: effectiveFilter,
      dateFrom: dateFrom || null,
      dateTo: dateTo || null,
    });
  }, [
    audienceTrades,
    systems,
    assets,
    systemAssets,
    systemA,
    systemB,
    invalidRange,
    effectiveFilter,
    universeComparison,
    dateFrom,
    dateTo,
  ]);

  function applySelection(next: { a: string | null; b: string | null }) {
    setSelection(next);
  }

  function handleSelectA(nextId: string) {
    if (!systemA) return;
    if (nextId === effectiveSelection.bId) {
      applySelection({ a: nextId, b: effectiveSelection.aId });
      return;
    }
    applySelection({ a: nextId, b: effectiveSelection.bId });
  }

  function handleSelectB(nextId: string) {
    if (!systemB) return;
    if (nextId === effectiveSelection.aId) {
      applySelection({ a: effectiveSelection.bId, b: nextId });
      return;
    }
    applySelection({ a: effectiveSelection.aId, b: nextId });
  }

  function handleSwap() {
    if (!effectiveSelection.aId || !effectiveSelection.bId) return;
    applySelection({ a: effectiveSelection.bId, b: effectiveSelection.aId });
  }

  function clearDates() {
    setDateFrom("");
    setDateTo("");
  }

  const sourceLabel = activePortfolio
    ? `${activePortfolio.es_demo ? "Datos demo" : "Datos reales"} · ${activePortfolio.nombre}`
    : "Bitácora real";

  const hasDates = Boolean(dateFrom || dateTo);
  const hasSystems = systems.length >= 2 && systemA !== null && systemB !== null;

  const selectedAssetCount = comparison?.meta.selectedAssets.length ?? 0;
  const selectedOps =
    (comparison?.systemA.metrics.totalOps ?? 0) + (comparison?.systemB.metrics.totalOps ?? 0);

  const emptySide: SystemComparisonSide | null = comparison
    ? comparison.systemA.metrics.totalOps === 0
      ? comparison.systemA
      : comparison.systemB.metrics.totalOps === 0
        ? comparison.systemB
        : null
    : null;

  const hasComparableData = Boolean(
    comparison && comparison.meta.selectedAssets.length > 0 && selectedOps > 0,
  );

  return (
    <div>
      <div>
        <p className="eyebrow flex items-center gap-2.5 text-mint">
          <span className="h-px w-5 bg-mint/45" aria-hidden="true" />
          Auditoría de sistemas
        </p>
        <h2 className="mt-2.5 text-[24px] font-semibold leading-tight tracking-[-0.045em] text-ink sm:text-[28px]">
          Dos sistemas, <span className="text-mint">los mismos datos.</span>
        </h2>
        <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-mist">
          Elige dos sistemas R:R y compáralos con la misma ventana de fechas y el mismo universo
          de activos. Se usan las operaciones de la Bitácora Maestra de la audiencia de la cuenta
          activa (reales o demo); las reglas de simulación de la cuenta no limitan esta auditoría.
        </p>
      </div>

      {!hasSystems ? (
        <NoSystemsPanel count={systems.length} />
      ) : (
        <>
          <section
            className="surface-card mt-5 overflow-hidden"
            aria-labelledby="comparison-controls-title"
          >
            <div className="p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-[12px] border border-mint/15 bg-mint/[0.05] text-mint">
                    <SlidersHorizontal
                      className="size-4"
                      strokeWidth={1.8}
                      aria-hidden="true"
                    />
                  </span>
                  <div>
                    <p className="eyebrow text-mint">Configuración de la auditoría</p>
                    <h3
                      id="comparison-controls-title"
                      className="mt-1.5 text-[18px] font-semibold tracking-[-0.03em] text-ink sm:text-[19px]"
                    >
                      Elige sistemas, fechas y activos
                    </h3>
                  </div>
                </div>

                <span
                  className={cn(
                    "inline-flex max-w-full items-center gap-2 rounded-full border px-3 py-1.5 text-[10px] font-medium",
                    audienceIsDemo
                      ? "border-gold/20 bg-gold/[0.06] text-gold"
                      : "border-mint/20 bg-mint/[0.05] text-mint",
                  )}
                >
                  <span
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      audienceIsDemo ? "bg-gold" : "bg-mint",
                    )}
                    aria-hidden="true"
                  />
                  <span className="truncate" title={sourceLabel}>
                    {sourceLabel}
                  </span>
                </span>
              </div>

              <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-7">
                <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:items-end">
                  <div className="order-1 min-w-0">
                    <SystemSelect
                      side="A"
                      id="comparison-system-a"
                      value={systemA.id}
                      systems={systems}
                      disabledId={systemB.id}
                      onChange={handleSelectA}
                    />
                  </div>

                  <button
                    type="button"
                    onClick={handleSwap}
                    aria-label="Intercambiar Sistema A y Sistema B"
                    title="Intercambiar Sistema A y Sistema B"
                    className="order-3 inline-flex size-11 items-center justify-center justify-self-end rounded-xl border border-line bg-veil text-dim transition-colors duration-150 hover:border-line-strong hover:bg-veil-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint md:order-2 md:mb-0.5 md:justify-self-center"
                  >
                    <ArrowLeftRight className="size-4" strokeWidth={1.8} aria-hidden="true" />
                  </button>

                  <div className="order-2 min-w-0 md:order-3">
                    <SystemSelect
                      side="B"
                      id="comparison-system-b"
                      value={systemB.id}
                      systems={systems}
                      disabledId={systemA.id}
                      onChange={handleSelectB}
                    />
                  </div>
                </div>

                <div className="lg:border-l lg:border-line lg:pl-6">
                  <div className="flex items-center justify-between gap-2">
                    <p className="eyebrow flex items-center gap-2 text-faint">
                      <CalendarRange className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                      Rango de fechas
                    </p>
                    {hasDates ? (
                      <button
                        type="button"
                        onClick={clearDates}
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 font-mono text-[9.5px] font-medium uppercase tracking-[0.08em] text-dim transition-colors hover:bg-veil hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
                      >
                        <RotateCcw className="size-3" strokeWidth={1.9} aria-hidden="true" />
                        Limpiar
                      </button>
                    ) : null}
                  </div>

                  <div className="mt-2 grid grid-cols-2 gap-3">
                    <div className="min-w-0">
                      <label
                        htmlFor="comparison-date-from"
                        className="text-[10px] font-medium uppercase tracking-[0.08em] text-dim"
                      >
                        Desde
                      </label>
                      <input
                        id="comparison-date-from"
                        type="date"
                        value={dateFrom}
                        max={dateTo || undefined}
                        aria-invalid={invalidRange || undefined}
                        aria-describedby={
                          invalidRange ? "comparison-date-error" : "comparison-date-hint"
                        }
                        onChange={(event) => setDateFrom(event.target.value)}
                        className="mt-1.5 h-11 w-full min-w-0 rounded-xl border border-line-strong bg-inset px-3 font-mono text-[11px] text-ink outline-none transition-[border-color,box-shadow] focus:border-mint focus:ring-4 focus:ring-mint/20 aria-[invalid=true]:border-coral/70"
                      />
                    </div>
                    <div className="min-w-0">
                      <label
                        htmlFor="comparison-date-to"
                        className="text-[10px] font-medium uppercase tracking-[0.08em] text-dim"
                      >
                        Hasta
                      </label>
                      <input
                        id="comparison-date-to"
                        type="date"
                        value={dateTo}
                        min={dateFrom || undefined}
                        aria-invalid={invalidRange || undefined}
                        aria-describedby={
                          invalidRange ? "comparison-date-error" : "comparison-date-hint"
                        }
                        onChange={(event) => setDateTo(event.target.value)}
                        className="mt-1.5 h-11 w-full min-w-0 rounded-xl border border-line-strong bg-inset px-3 font-mono text-[11px] text-ink outline-none transition-[border-color,box-shadow] focus:border-mint focus:ring-4 focus:ring-mint/20 aria-[invalid=true]:border-coral/70"
                      />
                    </div>
                  </div>

                  {invalidRange ? (
                    <p
                      id="comparison-date-error"
                      role="alert"
                      className="mt-2 text-[11px] leading-relaxed text-coral"
                    >
                      La fecha «Desde» es posterior a «Hasta». Ajusta el rango para comparar.
                    </p>
                  ) : (
                    <p
                      id="comparison-date-hint"
                      className="mt-2 text-[10.5px] leading-relaxed text-dim"
                    >
                      Inclusivo en ambos extremos. Sin fechas: todo el histórico disponible.
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-5 border-t border-line pt-4">
                <div className="flex flex-col gap-2.5 lg:flex-row lg:items-start lg:gap-4">
                  <p className="eyebrow flex shrink-0 items-center gap-2 pt-2.5 text-faint">
                    <ListFilter className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                    Activos
                  </p>

                  <div className="min-w-0 flex-1">
                    {invalidRange || !comparison ? (
                      <p className="pt-2 text-[11px] leading-relaxed text-dim">
                        Corrige el rango de fechas para ver los activos disponibles.
                      </p>
                    ) : (
                      <>
                        <div
                          role="group"
                          aria-label="Filtrar la comparación por activo"
                          className="-mx-1 flex flex-wrap items-center gap-2 px-1 py-1"
                        >
                          <button
                            type="button"
                            aria-pressed={effectiveFilter === "common"}
                            onClick={() => setAssetFilter({ kind: "common" })}
                            className={chipClassName(effectiveFilter === "common")}
                            title="Activos con operaciones en ambos sistemas dentro del rango"
                          >
                            {effectiveFilter === "common" ? (
                              <span
                                className="size-1.5 rounded-full bg-ink"
                                aria-hidden="true"
                              />
                            ) : null}
                            En común
                          </button>
                          <button
                            type="button"
                            aria-pressed={effectiveFilter === "all"}
                            onClick={() => setAssetFilter({ kind: "all" })}
                            className={chipClassName(effectiveFilter === "all")}
                            title="Todos los activos con operaciones en cualquiera de los dos sistemas"
                          >
                            {effectiveFilter === "all" ? (
                              <span
                                className="size-1.5 rounded-full bg-ink"
                                aria-hidden="true"
                              />
                            ) : null}
                            Todos
                          </button>

                          {availableAssets.map((symbol) => {
                            const active = effectiveFilter === symbol;
                            return (
                              <button
                                key={symbol}
                                type="button"
                                aria-pressed={active}
                                onClick={() => setAssetFilter({ kind: "asset", symbol })}
                                className={cn(chipClassName(active), "font-mono tracking-[0.02em]")}
                              >
                                {active ? (
                                  <span
                                    className="size-1.5 rounded-full bg-ink"
                                    aria-hidden="true"
                                  />
                                ) : null}
                                {symbol}
                              </button>
                            );
                          })}
                        </div>

                        <p className="mt-1 px-1 text-[10.5px] leading-relaxed text-dim">
                          {effectiveFilter === "common"
                            ? `Solo activos con operaciones en ambos sistemas dentro del rango (${commonAssets.length} en común).`
                            : effectiveFilter === "all"
                              ? "Compara todos los activos con operaciones en cualquiera de los dos sistemas."
                              : `Solo ${effectiveFilter}: el resto de activos queda fuera de las métricas y de la curva.`}
                        </p>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {invalidRange ? (
            <section
              className="surface-card mt-5 overflow-hidden p-6 sm:p-8"
              aria-labelledby="comparison-invalid-range-title"
            >
              <div className="flex items-start gap-4">
                <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-coral/20 bg-coral/[0.06] text-coral">
                  <CalendarRange className="size-5" strokeWidth={1.7} aria-hidden="true" />
                </span>
                <div>
                  <p className="eyebrow text-coral">Rango de fechas inválido</p>
                  <h2
                    id="comparison-invalid-range-title"
                    className="mt-2 text-[20px] font-semibold leading-tight tracking-[-0.035em] text-ink"
                  >
                    La fecha «Desde» debe ser anterior o igual a «Hasta»
                  </h2>
                  <p className="mt-2 max-w-xl text-[13px] leading-relaxed text-mist">
                    Corrige alguna de las dos fechas para recalcular la comparación.
                  </p>
                </div>
              </div>
            </section>
          ) : comparison && hasComparableData ? (
            <>
              {emptySide ? (
                <p className="mt-5 flex items-start gap-2.5 rounded-2xl border border-line bg-veil px-4 py-3 text-[11.5px] leading-relaxed text-mist">
                  <Info className="mt-0.5 size-4 shrink-0 text-dim" aria-hidden="true" />
                  <span>
                    <strong className="font-semibold text-ink">{emptySide.nombre}</strong> no tiene
                    operaciones con los filtros actuales. Las métricas que necesitan muestra de
                    ambos lados no se marcan como mejores y su curva se mantiene en 0R.
                  </span>
                </p>
              ) : null}

              <div className="mt-5">
                <SystemComparisonChart
                  curve={comparison.curve}
                  systemA={comparison.systemA}
                  systemB={comparison.systemB}
                />
              </div>

              <SystemComparisonTable comparison={comparison} />
              <AssetComparisonTable
                byAsset={comparison.byAsset}
                systemA={comparison.systemA}
                systemB={comparison.systemB}
              />

              <p className="mt-4 flex items-start gap-2 px-1 text-[10.5px] leading-relaxed text-dim">
                <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {selectedAssetCount} {selectedAssetCount === 1 ? "activo incluido" : "activos incluidos"} ·{" "}
                  {selectedOps} {selectedOps === 1 ? "operación comparada" : "operaciones comparadas"} ·
                  mismas fechas y mismos activos para ambos sistemas · todas las métricas están en R.
                </span>
              </p>
            </>
          ) : comparison ? (
            <NoDataPanel
              comparison={comparison}
              effectiveFilter={effectiveFilter}
              assetFilter={assetFilter}
              onShowAll={() => setAssetFilter({ kind: "all" })}
              onShowCommon={() => setAssetFilter({ kind: "common" })}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
