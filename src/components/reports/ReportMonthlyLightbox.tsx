"use client";

import {
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  Minimize2,
  TriangleAlert,
} from "lucide-react";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { useCopCurrency } from "@/components/providers/CopCurrencyProvider";
import { useTheme } from "@/components/providers/ThemeProvider";
import { describeReport } from "@/components/reports/ReportInfographicCanvas";
import { resolveCopConversion } from "@/lib/currencyCop";
import { cn } from "@/lib/format";
import type {
  PerformanceReport,
  PerformanceReportDisplayMode,
} from "@/lib/performanceReport";
import {
  REPORT_LIGHTBOX_PIXEL_RATIO,
  REPORT_LIGHTBOX_ZOOM,
  reportLightboxMonthLabel,
} from "@/lib/reportLightbox";
import {
  ensureReportFonts,
  renderPerformanceReportToCanvas,
  reportInfographicBaseSize,
} from "@/lib/reportInfographicCanvas";

/** Ventana y tolerancia para reconocer un doble clic / doble toque. */
const DOUBLE_TAP_WINDOW_MS = 400;
const DOUBLE_TAP_DISTANCE_PX = 32;
const DRAG_THRESHOLD_PX = 6;

type PanOffset = { x: number; y: number };

type DragState = {
  pointerId: number;
  startX: number;
  startY: number;
  startPanX: number;
  startPanY: number;
  startedAt: number;
  moved: boolean;
};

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
 *
 * El área útil es el viewport menos una barra inferior de 44 px: el canvas usa
 * `max-w-[98vw]` y `max-h-[calc(100dvh-52px)]`. Un doble clic (escritorio) o
 * doble toque (móvil) alterna entre la vista ajustada y un zoom de 1,6× que se
 * puede recorrer arrastrando.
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
  const stageRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const { settings: copSettings } = useCopCurrency();
  const { resolvedTheme } = useTheme();
  const titleId = `report-lightbox-title-${useId().replace(/:/g, "")}`;

  const [frameSize, setFrameSize] = useState(() => reportInfographicBaseSize(report.period));
  const [paintedKey, setPaintedKey] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const [pan, setPan] = useState<PanOffset>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  const consolidated = report.scope === "system";
  const effectiveDisplayMode: PerformanceReportDisplayMode = consolidated ? "R" : displayMode;
  const copConversion = useMemo(
    () => (consolidated ? null : resolveCopConversion(copSettings, report.currency)),
    [consolidated, copSettings, report.currency],
  );
  const monthLabel = reportLightboxMonthLabel(anchorDate);
  const zoomLabel = `${REPORT_LIGHTBOX_ZOOM.toFixed(1).replace(".", ",")}×`;
  const description = describeReport(report, effectiveDisplayMode, copConversion);
  const frameKey = `${report.scope}:${report.period}:${report.anchorDate}:${effectiveDisplayMode}:${resolvedTheme}:${copConversion?.trm ?? "none"}`;
  const busy = paintedKey !== frameKey;

  // Callbacks siempre frescos para los listeners de teclado sin re-suscribirlos.
  const handlersRef = useRef({ onClose, onPreviousMonth, onNextMonth, canGoNext });
  handlersRef.current = { onClose, onPreviousMonth, onNextMonth, canGoNext };

  /** Mantiene visible siempre una parte de la infografía al arrastrarla. */
  function clampPan(next: PanOffset, zoomLevel: number): PanOffset {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return next;
    const maxX = Math.max(0, (canvas.offsetWidth * zoomLevel - stage.clientWidth) / 2);
    const maxY = Math.max(0, (canvas.offsetHeight * zoomLevel - stage.clientHeight) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, next.x)),
      y: Math.max(-maxY, Math.min(maxY, next.y)),
    };
  }

  function toggleZoom(clientX?: number, clientY?: number): void {
    if (zoomed) {
      setZoomed(false);
      setPan({ x: 0, y: 0 });
      setDragging(false);
      lastTapRef.current = null;
      return;
    }

    let nextPan: PanOffset = { x: 0, y: 0 };
    const canvas = canvasRef.current;
    if (canvas && typeof clientX === "number" && typeof clientY === "number") {
      // Amplía hacia el punto pulsado: ese detalle queda bajo el dedo/cursor.
      const rect = canvas.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      nextPan = clampPan(
        {
          x: -(clientX - centerX) * (REPORT_LIGHTBOX_ZOOM - 1),
          y: -(clientY - centerY) * (REPORT_LIGHTBOX_ZOOM - 1),
        },
        REPORT_LIGHTBOX_ZOOM,
      );
    }
    setPan(nextPan);
    setZoomed(true);
  }

  function handleCanvasPointerDown(event: ReactPointerEvent<HTMLCanvasElement>): void {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
      startedAt: performance.now(),
      moved: false,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Algunos entornos sintéticos no permiten capturar el puntero.
    }
    if (zoomed) setDragging(true);
  }

  function handleCanvasPointerMove(event: ReactPointerEvent<HTMLCanvasElement>): void {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) drag.moved = true;
    if (!zoomed || !drag.moved) return;
    setPan(
      clampPan(
        { x: drag.startPanX + dx, y: drag.startPanY + dy },
        REPORT_LIGHTBOX_ZOOM,
      ),
    );
  }

  function handleCanvasPointerUp(event: ReactPointerEvent<HTMLCanvasElement>): void {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (zoomed) setDragging(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // La captura ya se perdió (pointercancel) o no era capturable.
    }

    const now = performance.now();
    if (drag.moved || now - drag.startedAt > DOUBLE_TAP_WINDOW_MS) {
      lastTapRef.current = null;
      return;
    }

    const lastTap = lastTapRef.current;
    if (
      lastTap &&
      now - lastTap.time <= DOUBLE_TAP_WINDOW_MS &&
      Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) <=
        DOUBLE_TAP_DISTANCE_PX
    ) {
      lastTapRef.current = null;
      toggleZoom(event.clientX, event.clientY);
      return;
    }
    lastTapRef.current = { time: now, x: event.clientX, y: event.clientY };
  }

  function handleCanvasPointerCancel(event: ReactPointerEvent<HTMLCanvasElement>): void {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    lastTapRef.current = null;
  }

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

  // Si cambia el viewport (rotación, resize), el desplazamiento sigue acotado.
  useEffect(() => {
    if (!zoomed) return;
    function handleResize(): void {
      setPan((current) => clampPan(current, REPORT_LIGHTBOX_ZOOM));
    }
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [zoomed]);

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
      className="report-lightbox fixed inset-0 z-50 flex flex-col overflow-hidden bg-[var(--lightbox-backdrop)] text-[var(--lightbox-text)] backdrop-blur-md"
    >
      <div
        ref={stageRef}
        data-lightbox-stage
        className="relative flex min-h-0 flex-1 touch-none select-none items-center justify-center overflow-hidden p-1 sm:p-2"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Infografía mensual de ${monthLabel} a pantalla completa`}
          title={
            zoomed
              ? "Doble clic o doble toque para volver a la vista ajustada"
              : "Doble clic o doble toque para ampliar y arrastrar"
          }
          aria-busy={busy && !failed}
          data-report-lightbox-canvas
          data-report-lightbox-frame={paintedKey ?? "pending"}
          data-lightbox-zoomed={zoomed ? "true" : "false"}
          data-lightbox-zoom={REPORT_LIGHTBOX_ZOOM}
          data-lightbox-pan-x={Math.round(pan.x)}
          data-lightbox-pan-y={Math.round(pan.y)}
          draggable={false}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onPointerCancel={handleCanvasPointerCancel}
          onContextMenu={(event) => event.preventDefault()}
          onDragStart={(event) => event.preventDefault()}
          style={{
            aspectRatio: `${frameSize.width} / ${frameSize.height}`,
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${
              zoomed ? REPORT_LIGHTBOX_ZOOM : 1
            })`,
            transformOrigin: "center center",
            transition: dragging
              ? "opacity 200ms ease"
              : "transform var(--lightbox-zoom-transition), opacity 200ms ease",
          }}
          className={cn(
            "block h-auto w-auto max-h-[calc(100dvh-52px)] max-w-[98vw] touch-none select-none object-contain rounded-md border border-[var(--lightbox-border)] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.85)] sm:rounded-lg",
            paintedKey ? "opacity-100" : "opacity-0",
            zoomed
              ? dragging
                ? "cursor-grabbing"
                : "cursor-grab"
              : "cursor-zoom-in",
          )}
        >
          {description}
        </canvas>

        {zoomed ? (
          <span
            data-lightbox-zoom-badge
            role="status"
            className="pointer-events-none absolute right-2 top-2 z-10 rounded-full border border-[var(--lightbox-border)] bg-[var(--lightbox-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--lightbox-text)] backdrop-blur-xl"
          >
            {zoomLabel} · Arrastra para mover
          </span>
        ) : null}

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

      <div
        data-lightbox-controls
        className="relative z-10 flex h-[var(--lightbox-bar-height)] shrink-0 items-center justify-center gap-1 px-1.5 sm:gap-1.5"
      >
        <button
          type="button"
          onClick={onPreviousMonth}
          aria-label="Mes anterior"
          title="Mes anterior"
          className="inline-flex h-full min-w-11 items-center justify-center gap-1 rounded-xl border border-[var(--lightbox-border)] bg-[var(--lightbox-surface)] px-2 text-xs font-semibold text-[var(--lightbox-muted)] transition-colors duration-150 hover:bg-[var(--lightbox-hover)] hover:text-[var(--lightbox-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lightbox-accent)] sm:px-2.5"
        >
          <ChevronLeft className="size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
          <span className="hidden sm:inline">Anterior</span>
        </button>

        <p
          id={titleId}
          aria-live="polite"
          data-lightbox-month
          className="min-w-[5.75rem] px-1 text-center text-xs font-semibold tracking-[-0.01em] text-[var(--lightbox-text)] sm:min-w-[7rem] sm:text-[13px]"
        >
          {monthLabel}
        </p>

        <button
          type="button"
          onClick={onNextMonth}
          disabled={!canGoNext}
          aria-label="Mes siguiente"
          title={canGoNext ? "Mes siguiente" : "Ya estás en el mes actual"}
          className="inline-flex h-full min-w-11 items-center justify-center gap-1 rounded-xl border border-[var(--lightbox-border)] bg-[var(--lightbox-surface)] px-2 text-xs font-semibold text-[var(--lightbox-muted)] transition-colors duration-150 hover:bg-[var(--lightbox-hover)] hover:text-[var(--lightbox-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lightbox-accent)] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-[var(--lightbox-surface)] sm:px-2.5"
        >
          <span className="hidden sm:inline">Siguiente</span>
          <ChevronRight className="size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
        </button>

        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Volver a vista normal"
          title="Volver a vista normal (Escape)"
          className="inline-flex h-full items-center justify-center gap-1 rounded-xl border border-[var(--lightbox-accent-border)] bg-[var(--lightbox-accent-soft)] px-2 text-xs font-bold tracking-[-0.01em] text-[var(--lightbox-accent)] transition-colors duration-150 hover:bg-[var(--lightbox-accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lightbox-accent)] sm:px-2.5"
        >
          <Minimize2 className="size-3.5 shrink-0" strokeWidth={1.9} aria-hidden="true" />
          <span className="hidden sm:inline">Vista normal</span>
          <span className="sm:hidden">Cerrar</span>
        </button>
      </div>
    </div>,
    document.body,
  );
}
