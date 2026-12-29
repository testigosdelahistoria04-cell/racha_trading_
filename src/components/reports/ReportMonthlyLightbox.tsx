"use client";

import {
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  Minimize2,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useCopCurrency } from "@/components/providers/CopCurrencyProvider";
import { useTheme } from "@/components/providers/ThemeProvider";
import { resolveCopConversion } from "@/lib/currencyCop";
import { cn } from "@/lib/format";
import { describeReport } from "@/components/reports/ReportInfographicCanvas";
import type {
  PerformanceReport,
  PerformanceReportDisplayMode,
} from "@/lib/performanceReport";
import {
  REPORT_LIGHTBOX_PIXEL_RATIO,
  reportLightboxMonthLabel,
} from "@/lib/reportLightbox";
import {
  ensureReportFonts,
  renderPerformanceReportToCanvas,
  reportInfographicBaseSize,
} from "@/lib/reportInfographicCanvas";

type ReportMonthlyLightboxProps = {
  report: PerformanceReport;
  displayMode: PerformanceReportDisplayMode;
  /** Anchor normalizado del mes visible (`YYYY-MM-01`). */
  anchorDate: string;
  canGoNext: boolean;
  onPreviousMonth: () => void;
  onNextMonth: () => void;
  onClose: () => void;
};

/**
 * Visor inmersivo del informe mensual. Monta su propio canvas a 3× (4800×2700
 * reales) para que la panorámica de 1600×900 se vea nítida ocupando todo el
 * espacio disponible, y permite navegar entre meses sin salir del visor.
 */
export function ReportMonthlyLightbox({
  report,
  displayMode,
  anchorDate,
  canGoNext,
  onPreviousMonth,
  onNextMonth,
  onClose,
}: ReportMonthlyLightboxProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const { settings: copSettings } = useCopCurrency();
  const { resolvedTheme } = useTheme();
  const titleId = `report-lightbox-title-${useId().replace(/:/g, "")}`;

  const [frameSize, setFrameSize] = useState(() => reportInfographicBaseSize(report.period));
  const [paintedKey, setPaintedKey] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const consolidated = report.scope === "system";
  const effectiveDisplayMode: PerformanceReportDisplayMode = consolidated ? "R" : displayMode;
  const copConversion = useMemo(
    () => (consolidated ? null : resolveCopConversion(copSettings, report.currency)),
    [consolidated, copSettings, report.currency],
  );
  const monthLabel = reportLightboxMonthLabel(anchorDate);
  const description = describeReport(report, effectiveDisplayMode, copConversion);
  const frameKey = `${report.scope}:${report.period}:${report.anchorDate}:${effectiveDisplayMode}:${resolvedTheme}:${copConversion?.trm ?? "none"}`;
  const busy = paintedKey !== frameKey;

  // Callbacks siempre frescos para los listeners de teclado sin re-suscribirlos.
  const handlersRef = useRef({ onClose, onPreviousMonth, onNextMonth, canGoNext });
  handlersRef.current = { onClose, onPreviousMonth, onNextMonth, canGoNext };

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusFrame = window.requestAnimationFrame(() => closeRef.current?.focus());

    function handleKeyDown(event: KeyboardEvent): void {
      const handlers = handlersRef.current;
      if (event.key === "Escape") {
        event.preventDefault();
        handlers.onClose();
        return;
      }
      if (!event.altKey && !event.ctrlKey && !event.metaKey) {
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          handlers.onPreviousMonth();
          return;
        }
        if (event.key === "ArrowRight") {
          if (!handlers.canGoNext) return;
          event.preventDefault();
          handlers.onNextMonth();
          return;
        }
      }
      if (event.key !== "Tab") return;

      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable || focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let frame: number | null = null;
    setFailed(false);

    async function paint(): Promise<void> {
      try {
        await ensureReportFonts();
      } catch (fontError) {
        // Si una fuente no estuviera disponible, Canvas usa la pila de respaldo.
        console.warn("[racha] No se pudieron cargar las fuentes del informe:", fontError);
      }
      if (cancelled) return;

      try {
        // Se pinta primero en un canvas offscreen limpio y ya terminado.
        const { canvas: source, layout } = renderPerformanceReportToCanvas(
          report,
          effectiveDisplayMode,
          REPORT_LIGHTBOX_PIXEL_RATIO,
          copConversion,
          resolvedTheme,
        );
        if (cancelled) return;

        const target = canvasRef.current;
        if (!target) return;

        // Doble rAF: el resize del buffer y el primer drawImage ocurren en el
        // mismo frame; el segundo repinta por si Chrome limpió el buffer.
        frame = window.requestAnimationFrame(() => {
          frame = null;
          if (cancelled) return;
          target.width = source.width;
          target.height = source.height;
          const context = target.getContext("2d");
          if (!context) {
            setFailed(true);
            return;
          }
          context.setTransform(1, 0, 0, 1, 0, 0);
          context.clearRect(0, 0, target.width, target.height);
          context.drawImage(source, 0, 0);

          frame = window.requestAnimationFrame(() => {
            frame = null;
            if (cancelled) return;
            context.clearRect(0, 0, target.width, target.height);
            context.drawImage(source, 0, 0);
            setFrameSize({ width: layout.width, height: layout.height });
            setPaintedKey(frameKey);
            setFailed(false);
          });
        });
      } catch (caught) {
        if (cancelled) return;
        console.error("[racha] No se pudo pintar el informe mensual a pantalla completa:", caught);
        setFailed(true);
      }
    }

    void paint();
    return () => {
      cancelled = true;
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [report, effectiveDisplayMode, copConversion, resolvedTheme, attempt, frameKey]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-report-lightbox
      className="report-lightbox fixed inset-0 z-50 flex flex-col bg-[var(--lightbox-backdrop)] text-[var(--lightbox-text)] backdrop-blur-md"
    >
      <div
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3 pb-2 sm:p-6 sm:pb-3"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Infografía mensual de ${monthLabel} a pantalla completa`}
          aria-busy={busy && !failed}
          data-report-lightbox-canvas
          data-report-lightbox-frame={paintedKey ?? "pending"}
          style={{ aspectRatio: `${frameSize.width} / ${frameSize.height}` }}
          className={cn(
            "block h-auto max-h-full w-auto max-w-full rounded-xl border border-[var(--lightbox-border)] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.85)] transition-opacity duration-200 sm:rounded-2xl",
            paintedKey ? "opacity-100" : "opacity-0",
          )}
        >
          {description}
        </canvas>

        {busy && !failed ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6">
            <span className="flex items-center gap-2 rounded-full border border-[var(--lightbox-border)] bg-[var(--lightbox-surface)] px-4 py-2.5 text-[12px] font-semibold text-[var(--lightbox-muted)]">
              <LoaderCircle
                className="size-4 shrink-0 animate-spin text-[var(--lightbox-accent)]"
                aria-hidden="true"
              />
              Preparando la infografía a máxima resolución…
            </span>
          </div>
        ) : null}

        {failed ? (
          <div
            role="alert"
            className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center"
          >
            <TriangleAlert
              className="size-6 text-[var(--lightbox-danger)]"
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <p className="text-[14px] font-semibold tracking-[-0.015em] text-[var(--lightbox-text)]">
              No pudimos ampliar la infografía
            </p>
            <p className="max-w-[340px] text-[12px] leading-relaxed text-[var(--lightbox-muted)]">
              El visor no pudo dibujar este mes. Vuelve a intentarlo o regresa a la vista normal.
            </p>
            <button
              type="button"
              onClick={() => setAttempt((current) => current + 1)}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--lightbox-border)] bg-[var(--lightbox-control)] px-4 text-[12px] font-bold text-[var(--lightbox-text)] transition-colors hover:bg-[var(--lightbox-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lightbox-accent)]"
            >
              Reintentar
            </button>
          </div>
        ) : null}
      </div>

      <div className="relative shrink-0 px-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:px-6 sm:pb-5">
        <div
          data-lightbox-controls
          className="mx-auto flex w-full max-w-[760px] flex-col items-stretch gap-2 rounded-2xl border border-[var(--lightbox-border)] bg-[var(--lightbox-surface)] p-2 shadow-pop backdrop-blur-xl sm:flex-row sm:items-center sm:justify-center"
        >
          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5 sm:flex sm:items-center sm:justify-center">
            <button
              type="button"
              onClick={onPreviousMonth}
              aria-label="Mes anterior"
              title="Mes anterior"
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[var(--lightbox-border)] bg-[var(--lightbox-control)] px-2.5 text-[12px] font-semibold text-[var(--lightbox-muted)] transition-colors duration-150 hover:bg-[var(--lightbox-hover)] hover:text-[var(--lightbox-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lightbox-accent)] sm:px-3.5"
            >
              <ChevronLeft className="size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
              <span className="hidden sm:inline">Mes anterior</span>
            </button>

            <p
              id={titleId}
              aria-live="polite"
              data-lightbox-month
              className="min-w-[8.5rem] px-1 text-center text-[13.5px] font-semibold tracking-[-0.015em] text-[var(--lightbox-text)] sm:min-w-[9.5rem] sm:text-[14px]"
            >
              {monthLabel}
            </p>

            <button
              type="button"
              onClick={onNextMonth}
              disabled={!canGoNext}
              aria-label="Mes siguiente"
              title={canGoNext ? "Mes siguiente" : "Ya estás en el mes actual"}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[var(--lightbox-border)] bg-[var(--lightbox-control)] px-2.5 text-[12px] font-semibold text-[var(--lightbox-muted)] transition-colors duration-150 hover:bg-[var(--lightbox-hover)] hover:text-[var(--lightbox-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lightbox-accent)] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-[var(--lightbox-control)] sm:px-3.5"
            >
              <span className="hidden sm:inline">Mes siguiente</span>
              <ChevronRight className="size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
            </button>
          </div>

          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[var(--lightbox-accent-border)] bg-[var(--lightbox-accent-soft)] px-4 text-[12px] font-bold tracking-[-0.01em] text-[var(--lightbox-accent)] transition-colors duration-150 hover:bg-[var(--lightbox-accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lightbox-accent)]"
          >
            <Minimize2 className="size-4 shrink-0" strokeWidth={1.9} aria-hidden="true" />
            Volver a vista normal
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
