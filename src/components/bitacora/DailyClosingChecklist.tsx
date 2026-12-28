"use client";

import {
  ArrowRight,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  History,
  ListChecks,
  LoaderCircle,
  Minus,
  Search,
  TriangleAlert,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { TradeRowActions } from "@/components/trades/QuickTradeControls";
import {
  buildDailyChecklistSummary,
  countDailyChecklistFilters,
  DAILY_CHECKLIST_STATUS_LABEL,
  filterDailyChecklistTasks,
  formatChecklistR,
  nextPendingTask,
  type DailyChecklistFilter,
  type DailyChecklistTask,
  type DailySystemProgress,
} from "@/lib/dailyChecklist";
import { cn, formatDateWithYear, formatRR } from "@/lib/format";
import { sortSystems } from "@/lib/portfolio/selection";
import {
  addDaysToIsoDate,
  getBogotaDateTime,
  isValidIsoDate,
} from "@/lib/tradingAnalytics";
import type { Trade } from "@/types/trading";

type QuickResultKind = "win" | "breakeven" | "loss";

type Feedback = { tone: "success" | "error"; message: string };

const FILTER_OPTIONS: readonly { value: DailyChecklistFilter; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "pending", label: "Solo pendientes" },
  { value: "asia", label: "Sesión Asia" },
  { value: "day", label: "Sesión Día/NY" },
];

const FILTER_LABEL: Record<DailyChecklistFilter, string> = {
  all: "Todos",
  pending: "Solo pendientes",
  asia: "Sesión Asia",
  day: "Sesión Día/NY",
};

const QUICK_ACTIONS: readonly {
  kind: QuickResultKind;
  label: string;
  buttonClass: string;
  textClass: string;
}[] = [
  {
    kind: "win",
    label: "Ganada",
    buttonClass: "border-mint/20 bg-mint/[0.065] hover:border-mint/40 hover:bg-mint/[0.1]",
    textClass: "text-mint",
  },
  {
    kind: "breakeven",
    label: "BE",
    buttonClass: "border-line-strong bg-veil hover:border-mist/40 hover:bg-veil-strong",
    textClass: "text-mist",
  },
  {
    kind: "loss",
    label: "Perdida",
    buttonClass: "border-coral/20 bg-coral/[0.06] hover:border-coral/35 hover:bg-coral/[0.09]",
    textClass: "text-coral",
  },
];

function SystemProgressTile({
  progress,
  systemActive,
  selected,
  onSelect,
}: {
  progress: DailySystemProgress<Trade>;
  systemActive: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const complete = progress.complete;
  const percent =
    progress.total > 0 ? Math.round((progress.completed / progress.total) * 100) : 0;
  const statusLabel = complete
    ? "Completado"
    : progress.total === 0
      ? "Sin activos configurados"
      : progress.completed === 0
        ? "Pendiente"
        : `En curso · ${progress.pending} por registrar`;
  const ariaLabel = `${progress.systemName} (${formatRR(progress.rrObjetivo)}): ${progress.completed} de ${progress.total} activos registrados. ${statusLabel}. R acumulado ${formatChecklistR(progress.totalR)}.`;

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={ariaLabel}
      title={`Ver checklist de ${progress.systemName}`}
      className={cn(
        "group relative flex w-full flex-col rounded-2xl border p-3.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
        complete
          ? "border-mint/45 bg-mint/[0.075]"
          : selected
            ? "border-mint/35 bg-mint/[0.045]"
            : "border-line bg-inset hover:border-line-strong",
      )}
    >
      <span className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              complete ? "bg-mint" : selected ? "bg-mint/70" : "bg-dim/60",
            )}
            aria-hidden="true"
          />
          <span className="truncate text-[12.5px] font-semibold tracking-[-0.01em] text-ink">
            {progress.systemName}
          </span>
          <span className="rounded-full border border-line bg-veil px-1.5 py-0.5 font-mono text-[8.5px] leading-none text-dim">
            {formatRR(progress.rrObjetivo)}
          </span>
          {selected ? (
            <span className="rounded-full border border-mint/25 bg-mint/[0.08] px-1.5 py-0.5 font-mono text-[8px] font-semibold uppercase leading-none tracking-[0.1em] text-mint">
              Viendo
            </span>
          ) : null}
          {!systemActive ? (
            <span className="rounded-full border border-gold/25 bg-gold/[0.07] px-1.5 py-0.5 font-mono text-[8px] font-semibold uppercase leading-none tracking-[0.1em] text-gold">
              Pausado
            </span>
          ) : null}
        </span>
        <span
          className={cn(
            "shrink-0 font-mono text-[19px] font-semibold leading-none tracking-[-0.04em] tabular-nums",
            complete ? "text-mint" : "text-ink",
          )}
        >
          {progress.completed}/{progress.total}
        </span>
      </span>

      <span
        className="mt-3 block h-1.5 overflow-hidden rounded-full bg-veil-strong"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.completed}
        aria-label={`Progreso de ${progress.systemName}`}
      >
        <span
          className={cn(
            "block h-full rounded-full transition-[width] duration-500",
            complete ? "bg-mint" : "bg-mint/55",
          )}
          style={{ width: `${percent}%` }}
        />
      </span>

      <span className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px]">
        <span
          className={cn(
            "inline-flex items-center gap-1 font-semibold",
            complete ? "text-mint" : "text-dim",
          )}
        >
          {complete ? (
            <CircleCheck className="size-3.5" strokeWidth={2} aria-hidden="true" />
          ) : null}
          {statusLabel}
        </span>
        <span
          className={cn(
            "font-mono font-semibold tabular-nums",
            progress.totalR > 0
              ? "text-mint"
              : progress.totalR < 0
                ? "text-coral"
                : "text-dim",
          )}
        >
          {formatChecklistR(progress.totalR)}
        </span>
      </span>
    </button>
  );
}

/**
 * Asistente Visual de Cierre Diario de la Bitácora.
 *
 * Muestra el progreso del día de todos los sistemas R:R, la tira de chips del
 * sistema activo y las tarjetas de registro rápido por Activo + Sesión. Los
 * registros usan la fecha operativa elegida y se guardan en la Bitácora
 * Maestra (Supabase) mediante `createTrade`, sin cambios de esquema.
 */
export function DailyClosingChecklist({
  selectedSystemId,
  onSelectSystem,
  onOpenHistory,
}: {
  selectedSystemId: string | null;
  onSelectSystem: (systemId: string) => void;
  /** Activa la sesión en el filtro del historial y lleva hasta sus operaciones. */
  onOpenHistory?: (systemAssetId: number) => void;
}) {
  const { systems, systemAssets, trades, createTrade } = useWorkspace();
  const sortedSystems = useMemo(() => sortSystems(systems), [systems]);

  // La fecha se inicializa en un efecto para que el primer render (servidor y
  // cliente) sea idéntico y no dependa de la zona horaria del navegador.
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [todayDate, setTodayDate] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<DailyChecklistFilter>("all");
  const [highlightedId, setHighlightedId] = useState<number | null>(null);
  const [advancedFromId, setAdvancedFromId] = useState<number | null>(null);
  const [advanceRequest, setAdvanceRequest] = useState<{ fromId: number } | null>(
    null,
  );
  const [scrollRequest, setScrollRequest] = useState<{
    id: number;
    focusAction: boolean;
  } | null>(null);
  const [saving, setSaving] = useState<{
    systemAssetId: number;
    kind: QuickResultKind;
  } | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const savingRef = useRef(false);
  const highlightTimerRef = useRef<number | null>(null);
  const cardRefs = useRef(new Map<number, HTMLLIElement>());

  useEffect(() => {
    const today = getBogotaDateTime(new Date()).date;
    setTodayDate(today);
    setSelectedDate((current) => current ?? today);
  }, []);

  const progressBySystem = useMemo(() => {
    if (!selectedDate) return [];
    return buildDailyChecklistSummary({
      systems: sortedSystems,
      systemAssets,
      trades,
      date: selectedDate,
    });
  }, [sortedSystems, systemAssets, trades, selectedDate]);

  const activeSystem =
    sortedSystems.find((system) => system.id === selectedSystemId) ??
    sortedSystems[0] ??
    null;
  const activeProgress =
    progressBySystem.find((progress) => progress.systemId === activeSystem?.id) ??
    null;

  const visibleTasks = useMemo(
    () =>
      activeProgress
        ? filterDailyChecklistTasks(activeProgress.tasks, { query, filter })
        : [],
    [activeProgress, query, filter],
  );
  const filterCounts = useMemo(
    () => countDailyChecklistFilters(activeProgress?.tasks ?? []),
    [activeProgress],
  );
  const visibleIds = useMemo(
    () => new Set(visibleTasks.map((task) => task.systemAssetId)),
    [visibleTasks],
  );
  const nextPending = useMemo(
    () =>
      activeProgress
        ? nextPendingTask(activeProgress.tasks, advancedFromId)
        : null,
    [activeProgress, advancedFromId],
  );
  const nextPendingHidden = Boolean(
    nextPending && !visibleIds.has(nextPending.systemAssetId),
  );

  // Reinicia la navegación interna al cambiar de fecha o de sistema.
  useEffect(() => {
    setAdvancedFromId(null);
    setHighlightedId(null);
    setAdvanceRequest(null);
    setScrollRequest(null);
    setFeedback(null);
  }, [selectedDate, selectedSystemId]);

  // El buscador y el filtro rápido son propios de cada sistema.
  useEffect(() => {
    setQuery("");
    setFilter("all");
  }, [selectedSystemId]);

  useEffect(() => {
    if (!feedback || feedback.tone !== "success") return;
    const timer = window.setTimeout(() => setFeedback(null), 4200);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  useEffect(
    () => () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = null;
      }
    },
    [],
  );

  // Desplazamiento suave y foco de la primera acción de la tarjeta destino.
  useEffect(() => {
    if (!scrollRequest) return;
    const node = cardRefs.current.get(scrollRequest.id);
    if (!node) return;

    const prefersReducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    node.scrollIntoView({
      behavior: prefersReducedMotion ? "auto" : "smooth",
      block: "center",
    });

    if (scrollRequest.focusAction) {
      const action = node.querySelector<HTMLElement>(
        "[data-checklist-action]:not(:disabled)",
      );
      action?.focus({ preventScroll: true });
    }
    setScrollRequest(null);
  }, [scrollRequest, visibleTasks]);

  // Auto-avance tras guardar: salta al siguiente pendiente visible según el
  // filtro actual; si el día está completo, lo anuncia.
  useEffect(() => {
    if (!advanceRequest || !activeProgress) return;
    const { fromId } = advanceRequest;
    setAdvanceRequest(null);

    const eligibleNext = nextPendingTask(
      activeProgress.tasks,
      fromId,
      (task) => visibleIds.has(task.systemAssetId),
    );
    if (eligibleNext) {
      focusCard(eligibleNext.systemAssetId, { focusAction: true });
      return;
    }

    const anyPending = nextPendingTask(activeProgress.tasks, fromId);
    if (!anyPending && activeProgress.total > 0) {
      setFeedback({
        tone: "success",
        message: `Cierre diario completo en ${activeProgress.systemName}: ${activeProgress.completed}/${activeProgress.total} activos registrados.`,
      });
    }
  }, [advanceRequest, activeProgress, visibleIds]);

  function focusCard(
    systemAssetId: number,
    options: { focusAction?: boolean; reveal?: boolean } = {},
  ) {
    if (options.reveal && !visibleIds.has(systemAssetId)) {
      setFilter("all");
      setQuery("");
    }
    setHighlightedId(systemAssetId);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      highlightTimerRef.current = null;
      setHighlightedId((current) =>
        current === systemAssetId ? null : current,
      );
    }, 2400);
    setScrollRequest({
      id: systemAssetId,
      focusAction: Boolean(options.focusAction),
    });
  }

  function changeDate(nextDate: string) {
    if (!isValidIsoDate(nextDate)) return;
    setSelectedDate(nextDate);
  }

  function shiftDate(days: number) {
    if (!selectedDate) return;
    setSelectedDate(addDaysToIsoDate(selectedDate, days));
  }

  function goToday() {
    const today = getBogotaDateTime(new Date()).date;
    setTodayDate(today);
    setSelectedDate(today);
  }

  function handleChipClick(task: DailyChecklistTask<Trade>) {
    focusCard(task.systemAssetId, {
      reveal: true,
      focusAction: !task.registered && Boolean(activeSystem?.activo),
    });
  }

  function jumpToNextPending() {
    if (!nextPending) return;
    focusCard(nextPending.systemAssetId, {
      reveal: true,
      focusAction: Boolean(activeSystem?.activo),
    });
  }

  async function handleQuickRegister(
    task: DailyChecklistTask<Trade>,
    kind: QuickResultKind,
  ) {
    if (!activeSystem || !selectedDate) return;
    if (!activeSystem.activo || task.registered || savingRef.current) return;

    const rr = Number(activeSystem.rr_objetivo);
    const resultado = kind === "win" ? rr : kind === "loss" ? -1 : 0;
    const cardLabel = `${task.symbol} · ${task.sesion}`;

    savingRef.current = true;
    setSaving({ systemAssetId: task.systemAssetId, kind });
    setFeedback(null);

    try {
      const response = await createTrade({
        system_id: activeSystem.id,
        asset_id: task.assetId,
        system_asset_id: task.systemAssetId,
        fecha_operativa: selectedDate,
        resultado_r: resultado,
        rr_planificado: rr,
        etiqueta_ejecucion: null,
        notas: null,
      });

      if (response.error) {
        setFeedback({
          tone: "error",
          message: `No pudimos registrar ${cardLabel}. ${response.error.message}`,
        });
        return;
      }

      setFeedback({
        tone: "success",
        message: `${cardLabel} registrado: ${DAILY_CHECKLIST_STATUS_LABEL[kind]} ${formatChecklistR(resultado)}.`,
      });
      setAdvancedFromId(task.systemAssetId);
      setAdvanceRequest({ fromId: task.systemAssetId });
    } catch (error) {
      console.error("[racha] Error inesperado en el registro rápido:", error);
      setFeedback({
        tone: "error",
        message:
          "No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo.",
      });
    } finally {
      savingRef.current = false;
      setSaving(null);
    }
  }

  if (sortedSystems.length === 0) return null;

  if (!selectedDate || !todayDate || !activeSystem || !activeProgress) {
    return (
      <section
        className="surface-card mt-5 overflow-hidden"
        aria-label="Asistente Visual de Cierre Diario"
      >
        <div className="hairline-top" aria-hidden="true" />
        <div className="flex items-center gap-2.5 p-5 text-mint sm:p-6">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          <p className="text-[12px] font-semibold">Preparando el checklist del día…</p>
        </div>
      </section>
    );
  }

  const isToday = selectedDate === todayDate;
  const systemInactive = !activeSystem.activo;
  const anySaving = saving !== null;
  const winValue =
    Number(activeSystem.rr_objetivo) > 0
      ? Number(activeSystem.rr_objetivo)
      : activeProgress.rrObjetivo;
  const selectedDateLabel = formatDateWithYear(selectedDate);

  return (
    <div className="mt-5 space-y-4 sm:space-y-5">
      {/* Barra resumen, progreso por sistema y tira de chips */}
      <section
        aria-labelledby="daily-assistant-title"
        className="surface-card overflow-hidden"
      >
        <div className="hairline-top" aria-hidden="true" />
        <div className="p-4 sm:p-5">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between xl:gap-6">
            <div className="min-w-0 max-w-2xl">
              <p className="eyebrow flex items-center gap-2 text-mint">
                <ListChecks className="size-3.5" strokeWidth={2} aria-hidden="true" />
                Cierre diario
              </p>
              <h2
                id="daily-assistant-title"
                className="mt-2 text-[22px] font-semibold leading-tight tracking-[-0.04em] text-ink sm:text-[24px]"
              >
                Asistente Visual de Cierre Diario
              </h2>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-mist">
                Checklist de activos del día por sistema R:R. Registra cada resultado con un
                toque y la app resalta el siguiente activo pendiente en orden intradía.
              </p>
            </div>

            <div className="w-full shrink-0 rounded-2xl border border-line bg-inset p-2.5 sm:w-auto sm:p-3">
              <div className="flex flex-wrap items-end gap-x-2 gap-y-2">
                <div className="w-full sm:w-[260px]">
                  <label
                    htmlFor="daily-checklist-date"
                    className="mb-1.5 block text-[10px] font-medium uppercase tracking-[0.09em] text-dim"
                  >
                    Fecha operativa
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => shiftDate(-1)}
                      aria-label="Día operativo anterior"
                      title="Día anterior"
                      className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-line bg-veil text-mist transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint sm:size-11"
                    >
                      <ChevronLeft className="size-4" strokeWidth={2} aria-hidden="true" />
                    </button>
                    <input
                      id="daily-checklist-date"
                      type="date"
                      value={selectedDate}
                      onChange={(event) => changeDate(event.target.value)}
                      aria-describedby="daily-checklist-date-hint"
                      className="field h-11 min-h-11 min-w-0 flex-1 px-2 font-mono text-[11.5px] font-medium sm:px-2.5 sm:text-[12px]"
                    />
                    <button
                      type="button"
                      onClick={() => shiftDate(1)}
                      aria-label="Día operativo siguiente"
                      title="Día siguiente"
                      className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-line bg-veil text-mist transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint sm:size-11"
                    >
                      <ChevronRight className="size-4" strokeWidth={2} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={goToday}
                  aria-pressed={isToday}
                  className={cn(
                    "inline-flex min-h-11 flex-1 basis-20 items-center justify-center gap-1.5 rounded-xl border px-3 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint sm:flex-none",
                    isToday
                      ? "border-mint/35 bg-mint/[0.08] text-mint"
                      : "border-line bg-veil text-mist hover:border-line-strong hover:text-ink",
                  )}
                >
                  <CalendarDays className="size-3.5" strokeWidth={1.9} aria-hidden="true" />
                  Hoy
                </button>
              </div>
              <p
                id="daily-checklist-date-hint"
                className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] leading-relaxed text-dim"
              >
                <span className="font-mono text-mist">{selectedDateLabel}</span>
                <span aria-hidden="true">·</span>
                <span>{isToday ? "Hoy en Bogotá" : "Hora de Bogotá"}</span>
                <span aria-hidden="true">·</span>
                <span>Los registros rápidos usan esta fecha.</span>
              </p>
            </div>
          </div>

          <div
            className="mt-4 grid gap-2.5 sm:grid-cols-2"
            role="group"
            aria-label="Progreso diario por sistema"
          >
            {progressBySystem.map((progress) => (
              <SystemProgressTile
                key={progress.systemId}
                progress={progress}
                systemActive={
                  sortedSystems.find((system) => system.id === progress.systemId)
                    ?.activo ?? false
                }
                selected={progress.systemId === activeSystem.id}
                onSelect={() => onSelectSystem(progress.systemId)}
              />
            ))}
          </div>
        </div>

        {/* Tira de chips del sistema activo */}
        <div className="border-t border-line">
          <div className="flex flex-col gap-1.5 px-4 pt-4 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-2">
              <ListChecks className="size-4 shrink-0 text-mint" strokeWidth={1.9} aria-hidden="true" />
              <h3
                id="daily-chips-title"
                className="truncate text-[12.5px] font-semibold text-ink"
              >
                Checklist del día · {activeProgress.systemName}
              </h3>
            </div>
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold tabular-nums sm:self-auto",
                activeProgress.complete
                  ? "border-mint/30 bg-mint/[0.08] text-mint"
                  : "border-line bg-veil text-mist",
              )}
            >
              {activeProgress.complete ? (
                <CircleCheck className="size-3.5" strokeWidth={2.1} aria-hidden="true" />
              ) : null}
              {activeProgress.completed}/{activeProgress.total}
              {activeProgress.complete
                ? " · Completado"
                : activeProgress.total > 0
                  ? " · En curso"
                  : ""}
            </span>
          </div>

          <div
            className="flex gap-2 overflow-x-auto px-4 pb-4 pt-3 sm:flex-wrap sm:overflow-x-visible sm:px-5"
            role="group"
            aria-labelledby="daily-chips-title"
          >
            {activeProgress.tasks.map((task) => {
              const isNext = nextPending?.systemAssetId === task.systemAssetId;
              const isHighlighted = highlightedId === task.systemAssetId;
              const fullLabel = `${task.symbol} · ${task.sesion}`;
              const resultText = task.registered
                ? `${DAILY_CHECKLIST_STATUS_LABEL[task.status]} ${formatChecklistR(task.totalR)}`
                : "Pendiente";
              const ariaLabel = `Activo ${task.code}, ${fullLabel}: ${resultText}. ${
                isNext ? "Siguiente pendiente. " : ""
              }${
                task.registered
                  ? "Ir a su tarjeta para ver o editar el registro."
                  : "Ir a su tarjeta para registrar el resultado."
              }`;

              return (
                <button
                  key={task.systemAssetId}
                  type="button"
                  onClick={() => handleChipClick(task)}
                  aria-label={ariaLabel}
                  title={`${task.code} · ${fullLabel} · ${resultText}`}
                  className={cn(
                    "group flex w-[132px] shrink-0 flex-col rounded-2xl border px-2.5 py-2 text-left transition-[border-color,background-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint sm:w-[142px]",
                    task.registered && task.status === "win"
                      ? "border-mint/35 bg-mint/[0.06] hover:border-mint/55"
                      : task.registered && task.status === "loss"
                        ? "border-coral/30 bg-coral/[0.05] hover:border-coral/50"
                        : task.registered && task.status === "breakeven"
                          ? "border-line-strong bg-veil hover:border-mist/50"
                          : isNext
                            ? "border-mint/50 bg-mint/[0.06] hover:border-mint/65"
                            : "border-line bg-inset hover:border-mint/40",
                    isHighlighted &&
                      "ring-2 ring-mint/50 ring-offset-2 ring-offset-surface",
                  )}
                >
                  <span className="flex items-center justify-between gap-1.5">
                    <span
                      className={cn(
                        "inline-flex min-w-[1.55rem] items-center justify-center rounded-md border px-1 py-0.5 font-mono text-[8.5px] font-semibold leading-none tabular-nums",
                        task.status === "win"
                          ? "border-mint/30 bg-mint/[0.08] text-mint"
                          : task.status === "loss"
                            ? "border-coral/30 bg-coral/[0.08] text-coral"
                            : task.registered
                              ? "border-line-strong bg-veil text-mist"
                              : isNext
                                ? "border-mint/40 bg-mint/[0.1] text-mint"
                                : "border-line bg-veil text-dim",
                      )}
                    >
                      {task.code}
                    </span>
                    {isNext ? (
                      <span
                        className="size-1.5 shrink-0 rounded-full bg-mint shadow-glow"
                        aria-hidden="true"
                      />
                    ) : null}
                  </span>
                  <span className="mt-1.5 truncate font-mono text-[12px] font-semibold tracking-[0.005em] text-ink">
                    {task.symbol}
                  </span>
                  <span className="mt-0.5 truncate text-[9px] leading-tight text-dim">
                    {task.sesion}
                  </span>
                  <span
                    className={cn(
                      "mt-1.5 inline-flex items-center gap-1 font-mono text-[10.5px] font-semibold leading-none tabular-nums",
                      task.status === "win"
                        ? "text-mint"
                        : task.status === "loss"
                          ? "text-coral"
                          : task.status === "breakeven"
                            ? "text-mist"
                            : isNext
                              ? "text-mint"
                              : "text-dim",
                    )}
                  >
                    {task.status === "win" ? (
                      <Check className="size-3 shrink-0" strokeWidth={2.5} aria-hidden="true" />
                    ) : task.status === "loss" ? (
                      <X className="size-3 shrink-0" strokeWidth={2.5} aria-hidden="true" />
                    ) : task.status === "breakeven" ? (
                      <Minus className="size-3 shrink-0" strokeWidth={2.5} aria-hidden="true" />
                    ) : null}
                    {task.registered ? formatChecklistR(task.totalR) : "Pendiente"}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line bg-veil-soft px-4 py-2.5 text-[10px] text-dim sm:px-5">
            <span className="inline-flex items-center gap-1 font-medium text-mint">
              <Check className="size-3" strokeWidth={2.4} aria-hidden="true" /> Ganada
            </span>
            <span className="inline-flex items-center gap-1 font-medium text-coral">
              <X className="size-3" strokeWidth={2.4} aria-hidden="true" /> Perdida
            </span>
            <span className="inline-flex items-center gap-1 font-medium text-mist">
              <Minus className="size-3" strokeWidth={2.4} aria-hidden="true" /> BE
            </span>
            <span className="inline-flex items-center gap-1 font-medium text-dim">Pendiente</span>
            <span className="text-faint" aria-hidden="true">·</span>
            <span>Toca un chip para ir a su tarjeta y cargarla.</span>
          </div>
        </div>
      </section>

      {/* Tarjetas de registro del día, buscador y filtros rápidos */}
      <section aria-labelledby="daily-cards-title" className="surface-card overflow-hidden">
        <div className="border-b border-line px-4 pb-4 pt-4 sm:px-5 sm:pt-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between lg:gap-5">
            <div className="min-w-0">
              <p className="eyebrow text-mint">Tarjetas de registro</p>
              <h3
                id="daily-cards-title"
                className="mt-1.5 text-[19px] font-semibold tracking-[-0.035em] text-ink"
              >
                Activos del día · {activeProgress.systemName}
              </h3>
              <p className="mt-1.5 max-w-xl text-[11.5px] leading-relaxed text-mist">
                Elige Ganada, BE o Perdida para guardar el resultado de la fecha seleccionada.
                Cada sesión admite un registro rápido por día; si necesitas otro, usa «Registrar
                trade» o edita el existente.
              </p>
            </div>
            {nextPending ? (
              <button
                type="button"
                onClick={jumpToNextPending}
                className="group inline-flex w-full shrink-0 items-center justify-between gap-3 rounded-2xl border border-mint/30 bg-mint/[0.06] px-3.5 py-2.5 text-left transition-colors hover:border-mint/50 hover:bg-mint/[0.09] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint lg:w-auto lg:max-w-[330px]"
              >
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-1.5 font-mono text-[8.5px] font-semibold uppercase tracking-[0.12em] text-mint">
                    <ArrowRight className="size-3" strokeWidth={2.2} aria-hidden="true" />
                    Siguiente pendiente
                    {nextPendingHidden ? (
                      <span className="text-gold">· fuera del filtro</span>
                    ) : null}
                  </span>
                  <span className="mt-1 block truncate font-mono text-[11.5px] font-semibold text-ink">
                    {nextPending.code} · {nextPending.symbol} · {nextPending.sesion}
                  </span>
                </span>
                <ArrowRight
                  className="size-4 shrink-0 text-mint transition-transform group-hover:translate-x-0.5"
                  strokeWidth={2}
                  aria-hidden="true"
                />
              </button>
            ) : activeProgress.total > 0 && activeProgress.complete ? (
              <span className="inline-flex shrink-0 items-center gap-2 self-start rounded-2xl border border-mint/35 bg-mint/[0.08] px-3.5 py-2.5 text-[11.5px] font-semibold text-mint">
                <CircleCheck className="size-4" strokeWidth={2} aria-hidden="true" />
                Cierre completo · {activeProgress.completed}/{activeProgress.total}
              </span>
            ) : activeProgress.total === 0 ? (
              <span className="inline-flex shrink-0 items-center gap-2 self-start rounded-2xl border border-gold/25 bg-gold/[0.06] px-3.5 py-2.5 text-[11px] font-medium text-gold">
                <TriangleAlert className="size-4" strokeWidth={1.9} aria-hidden="true" />
                Añade activos al sistema para empezar
              </span>
            ) : null}
          </div>

          <div className="mt-3.5 flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <label className="relative block w-full lg:max-w-[250px]">
              <span className="sr-only">Buscar activo o sesión</span>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-dim"
                strokeWidth={1.9}
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Buscar activo o sesión…"
                aria-label="Buscar activo o sesión"
                className="field h-11 min-h-11 w-full pl-9 pr-3 text-[12.5px]"
              />
            </label>
            <div
              role="group"
              aria-label="Filtro rápido de activos del día"
              className="flex flex-wrap gap-1.5"
            >
              {FILTER_OPTIONS.map((option) => {
                const selected = filter === option.value;
                const count = filterCounts[option.value];
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setFilter(option.value)}
                    className={cn(
                      "inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                      selected
                        ? "border-mint/40 bg-mint/[0.1] text-mint"
                        : "border-line bg-inset text-mist hover:border-line-strong hover:text-ink",
                    )}
                  >
                    {option.label}
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0.5 font-mono text-[9px] leading-none tabular-nums",
                        selected ? "bg-mint/[0.12] text-mint" : "bg-veil text-dim",
                      )}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <p className="mt-2 text-[10.5px] leading-relaxed text-dim">
            {visibleTasks.length === activeProgress.total
              ? `Mostrando ${activeProgress.total} ${
                  activeProgress.total === 1 ? "activo" : "activos"
                } del sistema`
              : `Mostrando ${visibleTasks.length} de ${activeProgress.total} activos`}
            {filter !== "all" ? ` · ${FILTER_LABEL[filter]}` : ""}
            {query.trim() ? ` · búsqueda «${query.trim()}»` : ""}.
            {activeProgress.total > 0
              ? ` ${activeProgress.completed}/${activeProgress.total} registrados hoy.`
              : ""}
          </p>
        </div>

        {systemInactive ? (
          <div className="mx-4 mt-4 flex items-start gap-2.5 rounded-2xl border border-gold/20 bg-gold/[0.055] px-3.5 py-3 text-[11.5px] leading-relaxed text-gold sm:mx-5">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={1.9} aria-hidden="true" />
            <p>
              <strong className="font-semibold">Sistema pausado.</strong> Puedes revisar el
              progreso y editar registros existentes, pero reactívalo para registrar
              resultados nuevos.
            </p>
          </div>
        ) : null}

        {activeProgress.total === 0 ? (
          <div className="flex flex-col items-center px-5 pb-8 pt-6 text-center">
            <span className="flex size-11 items-center justify-center rounded-2xl border border-line bg-veil text-dim">
              <ListChecks className="size-5" strokeWidth={1.7} aria-hidden="true" />
            </span>
            <p className="mt-3 text-[13.5px] font-semibold text-ink">
              Este sistema aún no tiene activos configurados
            </p>
            <p className="mt-1.5 max-w-sm text-[11.5px] leading-relaxed text-mist">
              Añade los activos y sesiones en la configuración del sistema (más abajo) para
              empezar a usar el checklist diario.
            </p>
          </div>
        ) : visibleTasks.length === 0 ? (
          <div className="flex flex-col items-center px-5 pb-8 pt-6 text-center">
            <span className="flex size-11 items-center justify-center rounded-2xl border border-line bg-veil text-dim">
              <Search className="size-4" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <p className="mt-3 text-[13.5px] font-semibold text-ink">
              {filter === "pending" && activeProgress.pending === 0
                ? "No quedan pendientes en este sistema"
                : "No hay activos que coincidan con el filtro"}
            </p>
            <p className="mt-1.5 max-w-sm text-[11.5px] leading-relaxed text-mist">
              {filter === "pending" && activeProgress.pending === 0
                ? `Los ${activeProgress.total} activos del día ya tienen registro.`
                : "Prueba con otro término de búsqueda o limpia los filtros para ver todas las tarjetas."}
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setFilter("all");
              }}
              className="btn-ghost mt-4 min-h-10 cursor-pointer px-4 text-[11.5px]"
            >
              Limpiar filtros
            </button>
          </div>
        ) : (
          <ul className="grid gap-2.5 p-4 sm:grid-cols-2 sm:gap-3 sm:p-5 xl:grid-cols-3">
            {visibleTasks.map((task) => {
              const isNext = nextPending?.systemAssetId === task.systemAssetId;
              const isHighlighted = highlightedId === task.systemAssetId;
              const isCardSaving = saving?.systemAssetId === task.systemAssetId;
              const cardLabel = `${task.symbol} · ${task.sesion}`;
              const canQuickRegister = activeSystem.activo;

              return (
                <li
                  key={task.systemAssetId}
                  ref={(node) => {
                    if (node) cardRefs.current.set(task.systemAssetId, node);
                    else cardRefs.current.delete(task.systemAssetId);
                  }}
                  id={`checklist-card-${task.systemAssetId}`}
                  tabIndex={-1}
                  aria-busy={isCardSaving || undefined}
                  data-checklist-card={task.systemAssetId}
                  className={cn(
                    "scroll-mt-28 rounded-[20px] border bg-inset p-3.5 transition-[border-color,background-color,box-shadow] duration-300 focus:outline-none",
                    "border-line",
                    task.registered && task.status === "win" && "border-mint/40 bg-mint/[0.04]",
                    task.registered && task.status === "loss" && "border-coral/35 bg-coral/[0.035]",
                    task.registered && task.status === "breakeven" && "border-line-strong bg-veil",
                    isNext && !task.registered && "border-mint/50 bg-mint/[0.04]",
                    isHighlighted && "checklist-target",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span
                        className={cn(
                          "flex size-9 shrink-0 items-center justify-center rounded-[12px] border font-mono text-[10.5px] font-semibold tabular-nums",
                          task.status === "win"
                            ? "border-mint/30 bg-mint/[0.08] text-mint"
                            : task.status === "loss"
                              ? "border-coral/30 bg-coral/[0.08] text-coral"
                              : task.registered
                                ? "border-line-strong bg-veil text-mist"
                                : isNext
                                  ? "border-mint/40 bg-mint/[0.1] text-mint"
                                  : "border-line bg-veil text-dim",
                        )}
                      >
                        {task.code}
                      </span>
                      <div className="min-w-0">
                        <p
                          className="truncate font-mono text-[13px] font-semibold tracking-[0.005em] text-ink"
                          title={cardLabel}
                        >
                          {task.symbol}
                        </p>
                        <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[10px] text-dim">
                          <span className="truncate" title={cardLabel}>
                            {task.sesion}
                          </span>
                          <span className="shrink-0 rounded border border-line bg-veil px-1 py-0.5 font-mono text-[8px] leading-none">
                            {task.desplazamientoDia === 1 ? "+1d" : "0d"}
                          </span>
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      {task.registered ? (
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-semibold",
                            task.status === "win"
                              ? "border-mint/30 bg-mint/[0.08] text-mint"
                              : task.status === "loss"
                                ? "border-coral/30 bg-coral/[0.08] text-coral"
                                : "border-line-strong bg-veil text-mist",
                          )}
                        >
                          <Check className="size-3" strokeWidth={2.5} aria-hidden="true" />
                          Registrado hoy
                        </span>
                      ) : isNext ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-mint/35 bg-mint/[0.1] px-2 py-0.5 text-[9px] font-semibold text-mint">
                          <ArrowRight className="size-3" strokeWidth={2.2} aria-hidden="true" />
                          Siguiente
                        </span>
                      ) : (
                        <span className="rounded-full border border-line bg-veil px-2 py-0.5 text-[9px] font-medium text-dim">
                          Pendiente
                        </span>
                      )}
                    </div>
                  </div>

                  {task.registered ? (
                    <div
                      className={cn(
                        "mt-3 rounded-2xl border px-3 py-2.5",
                        task.status === "win"
                          ? "border-mint/25 bg-mint/[0.05]"
                          : task.status === "loss"
                            ? "border-coral/25 bg-coral/[0.045]"
                            : "border-line-strong bg-veil",
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                        <div className="min-w-0">
                          <p
                            className={cn(
                              "font-mono text-[16px] font-semibold leading-none tabular-nums",
                              task.status === "win"
                                ? "text-mint"
                                : task.status === "loss"
                                  ? "text-coral"
                                  : "text-mist",
                            )}
                          >
                            {formatChecklistR(task.totalR)}
                            <span className="ml-1.5 font-sans text-[9px] font-semibold uppercase tracking-[0.08em] opacity-85">
                              {DAILY_CHECKLIST_STATUS_LABEL[task.status]}
                            </span>
                          </p>
                          <p className="mt-1.5 text-[10px] leading-none text-dim">
                            {task.trades.length === 1
                              ? "1 registro hoy"
                              : `${task.trades.length} registros hoy · R total`}
                          </p>
                        </div>
                        {task.trades.length === 1 ? (
                          <TradeRowActions trade={task.trades[0]} assetSymbol={cardLabel} />
                        ) : null}
                      </div>
                      {task.trades.length > 1 ? (
                        <ul className="mt-2 divide-y divide-line border-t border-line">
                          {task.trades.map((trade) => {
                            const value = Number(trade.resultado_r);
                            return (
                              <li
                                key={trade.id}
                                className="flex items-center justify-between gap-2 py-1"
                              >
                                <span
                                  className={cn(
                                    "font-mono text-[11.5px] font-semibold tabular-nums",
                                    value > 0
                                      ? "text-mint"
                                      : value < 0
                                        ? "text-coral"
                                        : "text-mist",
                                  )}
                                >
                                  {formatChecklistR(value)}
                                </span>
                                <TradeRowActions trade={trade} assetSymbol={cardLabel} />
                              </li>
                            );
                          })}
                        </ul>
                      ) : null}
                    </div>
                  ) : (
                    <>
                      <div
                        className="mt-3 grid grid-cols-3 gap-1.5 sm:gap-2"
                        role="group"
                        aria-label={`Registrar resultado de ${cardLabel}`}
                      >
                        {QUICK_ACTIONS.map((quick) => {
                          const value =
                            quick.kind === "win"
                              ? winValue
                              : quick.kind === "loss"
                                ? -1
                                : 0;
                          const isThisSaving = isCardSaving && saving?.kind === quick.kind;
                          return (
                            <button
                              key={quick.kind}
                              type="button"
                              data-checklist-action={quick.kind}
                              disabled={!canQuickRegister || anySaving}
                              onClick={() => void handleQuickRegister(task, quick.kind)}
                              aria-label={`Registrar ${quick.label} de ${cardLabel} el ${selectedDateLabel} (${formatChecklistR(value)})`}
                              className={cn(
                                "flex min-h-[3.4rem] flex-col items-center justify-center gap-1 rounded-2xl border px-1 py-2 text-center transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:cursor-not-allowed disabled:opacity-45",
                                quick.buttonClass,
                              )}
                            >
                              <span
                                className={cn(
                                  "flex items-center gap-1 whitespace-nowrap font-mono text-[11.5px] font-semibold leading-none tabular-nums sm:text-[12.5px]",
                                  quick.textClass,
                                )}
                              >
                                {isThisSaving ? (
                                  <LoaderCircle
                                    className="size-3.5 animate-spin"
                                    aria-hidden="true"
                                  />
                                ) : null}
                                {formatChecklistR(value)}
                              </span>
                              <span
                                className={cn(
                                  "text-[8.5px] font-semibold uppercase leading-none tracking-[0.08em]",
                                  quick.textClass,
                                )}
                              >
                                {quick.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                      {!canQuickRegister ? (
                        <p className="mt-2 text-[10px] leading-relaxed text-gold">
                          Reactiva el sistema para registrar resultados nuevos.
                        </p>
                      ) : null}
                    </>
                  )}

                  {onOpenHistory ? (
                    <div className="mt-2.5 flex justify-end">
                      <button
                        type="button"
                        onClick={() => onOpenHistory(task.systemAssetId)}
                        aria-label={`Ver historial de ${task.code} ${cardLabel}`}
                        title={`Ver historial completo de ${task.code} ${cardLabel}`}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-[10px] font-semibold text-dim transition-colors hover:bg-mint/[0.07] hover:text-mint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
                      >
                        <History className="size-3.5" strokeWidth={1.9} aria-hidden="true" />
                        Historial
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Aviso flotante del registro rápido */}
      {feedback ? (
        <div
          role={feedback.tone === "error" ? "alert" : "status"}
          aria-live={feedback.tone === "error" ? "assertive" : "polite"}
          style={{ top: "max(1rem, env(safe-area-inset-top))" }}
          className={cn(
            "rise fixed left-1/2 z-[95] flex w-[calc(100%-2rem)] max-w-[420px] -translate-x-1/2 items-start gap-2.5 rounded-2xl border bg-raised/95 px-4 py-3 text-[12.5px] font-semibold shadow-pop backdrop-blur-xl",
            feedback.tone === "error"
              ? "border-coral/30 text-coral"
              : "border-mint/25 text-mint",
          )}
        >
          {feedback.tone === "error" ? (
            <TriangleAlert
              className="mt-0.5 size-4 shrink-0"
              strokeWidth={2}
              aria-hidden="true"
            />
          ) : (
            <Check className="mt-0.5 size-4 shrink-0" strokeWidth={2.2} aria-hidden="true" />
          )}
          <span className="min-w-0 leading-relaxed">{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Cerrar aviso"
            className="-m-1 inline-flex size-7 shrink-0 items-center justify-center rounded-lg opacity-70 transition-colors hover:bg-veil-strong hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
          >
            <X className="size-3.5" strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
