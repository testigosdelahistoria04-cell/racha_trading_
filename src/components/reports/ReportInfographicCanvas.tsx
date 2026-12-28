"use client";

import { ImageDown, LoaderCircle, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { formatAxiMultiplier, formatAxiProfitShare } from "@/lib/axiSelect";
import { useCopCurrency } from "@/components/providers/CopCurrencyProvider";
import { useTheme } from "@/components/providers/ThemeProvider";
import {
  formatCop,
  formatCopEquivalent,
  resolveCopConversion,
  type CopConversion,
} from "@/lib/currencyCop";
import { cn } from "@/lib/format";
import {
  buildPerformanceReportFilenameForReport,
  formatReportMoney,
  formatReportMoneyAmount,
  formatReportPercent,
  formatReportR,
  formatReportRatio,
  formatReportSignedPercent,
  type PerformanceReport,
  type PerformanceReportDisplayMode,
} from "@/lib/performanceReport";
import {
  downloadPerformanceReportPng,
  ensureReportFonts,
  REPORT_MAX_EXPORT_PIXEL_RATIO,
  renderPerformanceReportToCanvas,
  reportInfographicBaseSize,
  resolveReportExportPixelRatio,
  type ReportInfographicLayout,
  type ReportInfographicRenderOptions,
} from "@/lib/reportInfographicCanvas";

type ReportInfographicCanvasProps = {
  report: PerformanceReport;
  displayMode: PerformanceReportDisplayMode;
};

export type ReportPreviewFrame = {
  /** Canvas limpio, ya pintado y fuera del DOM visible. */
  canvas: HTMLCanvasElement;
  layout: ReportInfographicLayout;
  pixelRatio: number;
};

type RequestFrame = (callback: FrameRequestCallback) => number;
type CancelFrame = (handle: number) => void;

export type ReportPreviewPresentationCallbacks = {
  onPresented?: () => void;
  onError?: (error: unknown) => void;
};

export type ReportPreviewFrameScheduler = {
  requestFrame?: RequestFrame;
  cancelFrame?: CancelFrame;
};

/**
 * Pinta la infografía en un canvas 2D recién creado (fuera del DOM), igual que
 * la exportación PNG. El nodo visible nunca se usa como superficie de dibujo:
 * solo recibe una copia ya terminada mediante `drawImage`.
 */
export function renderReportPreviewFrame(
  report: PerformanceReport,
  options: ReportInfographicRenderOptions,
): ReportPreviewFrame {
  const ratio =
    Number.isFinite(options.pixelRatio) && options.pixelRatio > 0 ? options.pixelRatio : 1;
  const { canvas, layout } = renderPerformanceReportToCanvas(
    report,
    options.displayMode,
    ratio,
    options.cop ?? null,
    options.theme,
  );
  if (
    !Number.isFinite(canvas.width) ||
    !Number.isFinite(canvas.height) ||
    canvas.width <= 0 ||
    canvas.height <= 0 ||
    !Number.isFinite(layout.width) ||
    !Number.isFinite(layout.height) ||
    layout.width <= 0 ||
    layout.height <= 0
  ) {
    throw new Error(
      `El canvas offscreen de la infografía quedó con dimensiones inválidas: ${canvas.width}×${canvas.height}.`,
    );
  }
  return { canvas, layout, pixelRatio: ratio };
}

/**
 * Vuelca un frame offscreen ya terminado sobre el canvas visible.
 *
 * El redimensionado y el primer `drawImage` ocurren en el mismo rAF; un
 * segundo rAF repite `clearRect + drawImage` para recuperar el buffer si
 * Chrome lo limpió de forma diferida tras cambiar `width`/`height`. Devuelve
 * una función de cancelación para que un render obsoleto no se aplique.
 */
export function presentReportPreviewFrame(
  target: HTMLCanvasElement,
  frame: ReportPreviewFrame,
  callbacks: ReportPreviewPresentationCallbacks = {},
  scheduler: ReportPreviewFrameScheduler = {},
): () => void {
  const requestFrame: RequestFrame =
    scheduler.requestFrame ?? ((callback) => window.requestAnimationFrame(callback));
  const cancelFrame: CancelFrame =
    scheduler.cancelFrame ?? ((handle) => window.cancelAnimationFrame(handle));
  const offscreen = frame.canvas;
  let cancelled = false;
  let firstFrame: number | null = null;
  let secondFrame: number | null = null;

  const paint = (resize: boolean): void => {
    if (cancelled) return;
    if (
      !Number.isFinite(offscreen.width) ||
      !Number.isFinite(offscreen.height) ||
      offscreen.width <= 0 ||
      offscreen.height <= 0
    ) {
      throw new Error(
        `El canvas offscreen de la infografía no tiene dimensiones válidas: ${offscreen.width}×${offscreen.height}.`,
      );
    }
    if (resize) {
      target.width = offscreen.width;
      target.height = offscreen.height;
    }
    const context = target.getContext("2d");
    if (!context) throw new Error("Canvas 2D no está disponible en este navegador.");
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";
    context.clearRect(0, 0, target.width, target.height);
    context.drawImage(offscreen, 0, 0);
  };

  const reportFailure = (error: unknown): void => {
    if (cancelled) return;
    callbacks.onError?.(error);
  };

  firstFrame = requestFrame(() => {
    firstFrame = null;
    if (cancelled) return;
    try {
      paint(true);
    } catch (error) {
      reportFailure(error);
      return;
    }
    secondFrame = requestFrame(() => {
      secondFrame = null;
      if (cancelled) return;
      try {
        // Segunda pasada sin redimensionar: si el navegador vació el buffer de
        // forma asíncrona tras el resize, aquí queda restaurado del todo.
        paint(false);
        if (!cancelled) callbacks.onPresented?.();
      } catch (error) {
        reportFailure(error);
      }
    });
  });

  return () => {
    cancelled = true;
    if (firstFrame !== null) cancelFrame(firstFrame);
    if (secondFrame !== null) cancelFrame(secondFrame);
    firstFrame = null;
    secondFrame = null;
  };
}

function resultForMode(
  report: PerformanceReport,
  displayMode: PerformanceReportDisplayMode,
  valueR: number,
  valueUsd: number,
): string {
  if (report.scope === "system") return formatReportR(valueR);
  if (displayMode === "USD") return formatReportMoney(valueUsd, report.currency);
  if (displayMode === "BOTH") {
    return `${formatReportR(valueR)} (${formatReportMoney(valueUsd, report.currency)})`;
  }
  return formatReportR(valueR);
}

function describeReport(
  report: PerformanceReport,
  displayMode: PerformanceReportDisplayMode,
  cop: CopConversion | null,
): string {
  const summary = report.summary;
  if (report.scope === "system") {
    const breakdown = report.breakdown
      .map(
        (row) =>
          `${row.label}: ${row.trades} trades, win rate ${formatReportPercent(row.winRatePct)}, ${formatReportR(row.resultR)}`,
      )
      .join(". ");
    const monthly = report.monthly;
    const monthlyDescription = monthly
      ? [
          `Curva de equity acumulada en R: cierra en ${formatReportR(summary.totalR)}.`,
          `Profit Factor ${formatReportRatio(monthly.profitFactor)}.`,
          monthly.maxDrawdownR > 0
            ? `Max Drawdown del mes ${formatReportR(-monthly.maxDrawdownR)} en R.`
            : "Sin drawdown registrado.",
          `Días operativos: ${monthly.winningDays} ganadores, ${monthly.losingDays} perdedores y ${monthly.flatDays} neutros.`,
          `Semanas: ${monthly.weeks
            .map(
              (week) =>
                `${week.label} (${week.rangeLabel}): ${week.trades} operaciones, ${formatReportR(week.resultR)}`,
            )
            .join("; ")}.`,
          monthly.bestDay
            ? `Mejor día: ${monthly.bestDay.date}, ${formatReportR(monthly.bestDay.resultR)}.`
            : "",
          monthly.worstDay
            ? `Peor día: ${monthly.worstDay.date}, ${formatReportR(monthly.worstDay.resultR)}.`
            : "",
          monthly.bestWinStreak
            ? `Mejor racha ganadora: ${monthly.bestWinStreak.length} operaciones seguidas del ${monthly.bestWinStreak.startDate} al ${monthly.bestWinStreak.endDate}, ${formatReportR(monthly.bestWinStreak.resultR)} acumulados.`
            : "",
        ]
          .filter(Boolean)
          .join(" ")
      : "";
    return [
      `${report.reportLabel.toLowerCase()}: ${report.periodLabel}, hora Bogotá.`,
      `Sistema ${report.systemName ?? report.accountName}. Informe consolidado por sistema con ${report.breakdown.length} activos/sesiones; métricas exclusivamente en R.`,
      `Resultado neto ${formatReportR(summary.totalR)}, ${report.statusLabel.toLowerCase()}.`,
      `${summary.totalTrades} operaciones: ${summary.wins} ganadas, ${summary.losses} perdidas y ${summary.breakEven} break even.`,
      `Win rate ${summary.winRateLabel} (${summary.proportionLabel}).`,
      monthlyDescription,
      breakdown.length > 0
        ? `Desglose: ${breakdown}.`
        : "Sin operaciones registradas en este período.",
    ]
      .filter(Boolean)
      .join(" ");
  }
  const netResult = resultForMode(
    report,
    displayMode,
    summary.totalR,
    summary.totalUsd,
  );
  const axi = report.axiSelect;
  const axiDescription = axi
    ? [
        `Axi Select, fase ${axi.fase} (${formatAxiMultiplier(axi.multiplicador)} · ${formatAxiProfitShare(axi.profitShare)}).`,
        `PnL de la cuenta base ${formatReportMoney(axi.basePnlUsd, report.currency)}.`,
        `Capital de asignación simulado ${formatReportMoneyAmount(axi.capitalAsignacion, report.currency)}.`,
        `PnL de asignación ${formatReportMoney(axi.pnlAsignacion, report.currency)}.`,
        `Ganancia neta retirable ${formatReportMoney(axi.gananciaNetaRetirable, report.currency)}.` +
          (cop ? ` Equivalente ${formatCopEquivalent(axi.gananciaNetaRetirable, cop.trm)}.` : ""),
        axi.esNegativo
          ? "Resultado negativo: las pérdidas solo afectan la cuenta base y el Profit Share no aplica."
          : "",
      ]
        .filter(Boolean)
        .join(" ")
    : "";
  const propFirm = report.propFirm;
  const propFirmDescription = propFirm
    ? [
        `Cuenta de Fondeo CFD en etapa Fondeada.`,
        `Ganancia neta retirable ${formatReportMoneyAmount(
          propFirm.netWithdrawableUsd,
          report.currency,
        )} con ${formatReportPercent(propFirm.profitSplit * 100)} Profit Split.` +
          (cop
            ? ` Equivalente ${formatCopEquivalent(propFirm.netWithdrawableUsd, cop.trm)}.`
            : ""),
        propFirm.breached
          ? "Se superó un límite de drawdown en el ciclo: quiebre latched, sin retiro estimable."
          : propFirm.pnlUsd > 0
            ? `Ganancia del período ${formatReportMoney(propFirm.pnlUsd, report.currency)}; acumulado del ciclo ${formatReportMoney(propFirm.cyclePnlUsd, report.currency)} antes del Profit Split.${
                propFirm.cycleLossCarryUsd > 0
                  ? ` Pérdida del ciclo aún sin recuperar: ${formatReportMoney(propFirm.cycleLossCarryUsd, report.currency)}.`
                  : ""
              }`
            : `El período no tiene ganancia positiva: la ganancia neta retirable es ${formatReportMoneyAmount(0, report.currency)}.`,
      ].join(" ")
    : "";
  const breakdown = report.breakdown
    .map((row) => {
      const result = resultForMode(report, displayMode, row.resultR, row.resultUsd);
      return report.period === "daily"
        ? `${row.label}: ${row.detailLabel}, ${result}`
        : `${row.label}: ${row.trades} trades, win rate ${formatReportPercent(row.winRatePct)}, ${result}`;
    })
    .join(". ");

  const monthly = report.monthly;
  const monthlyDescription = monthly
    ? [
        `Equity acumulada del mes: inicia en ${formatReportMoneyAmount(monthly.initialEquityUsd, report.currency)} y cierra en ${formatReportMoneyAmount(monthly.finalEquityUsd, report.currency)}. Retorno del mes ${formatReportSignedPercent(monthly.netReturnPct)}.`,
        `Profit Factor ${formatReportRatio(monthly.profitFactor)}.`,
        monthly.maxDrawdownPct === null
          ? "Sin drawdown registrado."
          : `Max Drawdown del mes ${formatReportPercent(monthly.maxDrawdownPct)} (${formatReportMoney(-monthly.maxDrawdownUsd, report.currency)}).`,
        `Días operativos: ${monthly.winningDays} ganadores, ${monthly.losingDays} perdedores y ${monthly.flatDays} neutros.`,
        `Semanas: ${monthly.weeks
          .map(
            (week) =>
              `${week.label} (${week.rangeLabel}): ${week.trades} operaciones, ${formatReportR(week.resultR)}, ${formatReportMoney(week.resultUsd, report.currency)}`,
          )
          .join("; ")}.`,
        monthly.bestDay
          ? `Mejor día: ${monthly.bestDay.date}, ${formatReportR(monthly.bestDay.resultR)} y ${formatReportMoney(monthly.bestDay.resultUsd, report.currency)}.`
          : "",
        monthly.worstDay
          ? `Peor día: ${monthly.worstDay.date}, ${formatReportR(monthly.worstDay.resultR)} y ${formatReportMoney(monthly.worstDay.resultUsd, report.currency)}.`
          : "",
        monthly.bestWinStreak
          ? `Mejor racha ganadora: ${monthly.bestWinStreak.length} operaciones seguidas del ${monthly.bestWinStreak.startDate} al ${monthly.bestWinStreak.endDate}, ${formatReportR(monthly.bestWinStreak.resultR)} acumulados.`
          : "",
      ]
        .filter(Boolean)
        .join(" ")
    : "";

  return [
    `${report.reportLabel.toLowerCase()}: ${report.periodLabel}, hora Bogotá.`,
    `Cuenta ${report.accountName}.`,
    axiDescription,
    propFirmDescription,
    `Resultado neto ${netResult}${
      cop && (displayMode === "USD" || displayMode === "BOTH")
        ? ` (${formatCopEquivalent(summary.totalUsd, cop.trm)})`
        : ""
    }, ${report.statusLabel.toLowerCase()}.`,
    report.period === "monthly" && cop
      ? `PnL neto del mes equivalen a ${formatCopEquivalent(summary.totalUsd, cop.trm)} con TRM ${formatCop(cop.trm)} por USD.`
      : "",
    `${summary.totalTrades} operaciones: ${summary.wins} ganadas, ${summary.losses} perdidas y ${summary.breakEven} break even.`,
    `Win rate ${summary.winRateLabel} (${summary.proportionLabel}).`,
    monthlyDescription,
    breakdown.length > 0
      ? `Desglose: ${breakdown}.`
      : "Sin operaciones registradas en este período.",
    cop ? `TRM aplicada: ${formatCop(cop.trm)} por USD.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * Vista previa nítida + exportación PNG. El botón vive justo encima del
 * lienzo, tal como se pide en /informes; el archivo se renderiza aparte a 1×/2×/3×
 * para no depender del tamaño ni del tema visual de la pantalla.
 */
export function ReportInfographicCanvas({
  report,
  displayMode,
}: ReportInfographicCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { settings: copSettings } = useCopCurrency();
  const { resolvedTheme } = useTheme();
  const consolidated = report.scope === "system";
  const effectiveDisplayMode: PerformanceReportDisplayMode = consolidated ? "R" : displayMode;
  const baseSize = reportInfographicBaseSize(report.period);
  const [logicalSize, setLogicalSize] = useState(baseSize);
  const [previewReady, setPreviewReady] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [requestedRatio, setRequestedRatio] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const descriptionId = `report-description-${useId().replace(/:/g, "")}`;

  const copConversion = useMemo(
    () => (consolidated ? null : resolveCopConversion(copSettings, report.currency)),
    [consolidated, copSettings, report.currency],
  );
  const description = describeReport(report, effectiveDisplayMode, copConversion);
  const shownSize = previewReady ? logicalSize : baseSize;
  const exportRatio = resolveReportExportPixelRatio(
    shownSize.height,
    requestedRatio ?? undefined,
  );
  const exportWidth = shownSize.width * exportRatio;
  const exportHeight = Math.round(shownSize.height * exportRatio);
  const isMonthly = report.period === "monthly";
  const renderIdRef = useRef(0);

  useEffect(() => {
    // Contador de versión: cada cambio de informe invalida los renders
    // anteriores. Solo el render más reciente puede volcar su frame al canvas
    // visible y actualizar el estado de la vista previa.
    const renderId = renderIdRef.current + 1;
    renderIdRef.current = renderId;
    let cancelled = false;
    let cancelPresentation: (() => void) | null = null;
    const isLatestRender = (): boolean => !cancelled && renderIdRef.current === renderId;

    setPreviewReady(false);
    setNotice(null);
    setExportError(null);
    setPreviewError(null);

    async function paintPreview() {
      try {
        await ensureReportFonts();
      } catch (fontError) {
        // Si una fuente no estuviera disponible, Canvas usa la pila de respaldo.
        console.warn("[racha] No se pudieron cargar las fuentes del informe:", fontError);
      }
      if (!isLatestRender()) return;

      try {
        // Mínimo 2× también en pantallas con DPR 1: la vista previa se muestra
        // algo más grande que su ancho lógico y debe conservar la nitidez.
        const ratio = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
        // 1) Pinta la infografía entera en un canvas offscreen limpio. El
        // nodo visible no se toca todavía y no se usa como superficie de
        // dibujo (evita que Chrome borre el buffer al redimensionarlo).
        const frame = renderReportPreviewFrame(report, {
          displayMode: effectiveDisplayMode,
          cop: copConversion,
          theme: resolvedTheme,
          pixelRatio: ratio,
        });
        if (!isLatestRender()) return;

        const targetCanvas = canvasRef.current;
        if (!targetCanvas) return;

        // 2) Vuelca el frame terminado sobre el canvas visible en un doble
        // requestAnimationFrame. La cancelación (cleanup o nuevo render)
        // impide que un frame obsoleto pise al último válido.
        cancelPresentation = presentReportPreviewFrame(targetCanvas, frame, {
          onPresented: () => {
            if (!isLatestRender()) return;
            setLogicalSize({ width: frame.layout.width, height: frame.layout.height });
            setPreviewError(null);
            setPreviewReady(true);
          },
          onError: (caught) => {
            if (!isLatestRender()) return;
            console.error("[racha] No se pudo presentar la vista previa de la infografía:", caught);
            setPreviewReady(false);
            setPreviewError(
              consolidated
                ? "No pudimos dibujar esta infografía consolidada en el lienzo. Cambia el período o vuelve a intentarlo."
                : "No pudimos dibujar esta infografía en el lienzo. Prueba a cambiar el formato de los resultados (R, USD o Ambos) o vuelve a intentarlo.",
            );
          },
        });
      } catch (caught) {
        if (!isLatestRender()) return;
        console.error("[racha] No se pudo pintar la vista previa de la infografía:", caught);
        setPreviewReady(false);
        setPreviewError(
          consolidated
            ? "No pudimos dibujar esta infografía consolidada en el lienzo. Cambia el período o vuelve a intentarlo."
            : "No pudimos dibujar esta infografía en el lienzo. Prueba a cambiar el formato de los resultados (R, USD o Ambos) o vuelve a intentarlo.",
        );
      }
    }

    void paintPreview();
    return () => {
      cancelled = true;
      cancelPresentation?.();
    };
  }, [report, effectiveDisplayMode, copConversion, resolvedTheme, previewAttempt]);

  const handleDownload = useCallback(async () => {
    if (exporting) return;
    setExporting(true);
    setNotice(null);
    setExportError(null);

    try {
      const downloaded = await downloadPerformanceReportPng(
        report,
        effectiveDisplayMode,
        copConversion,
        resolvedTheme,
        requestedRatio ?? undefined,
      );
      setNotice(
        `Infografía descargada: ${downloaded.filename} · ${downloaded.width}×${downloaded.height} px.`,
      );
    } catch (caught) {
      console.error("[racha] No se pudo exportar la infografía:", caught);
      setExportError(
        "No pudimos generar el PNG en este navegador. Inténtalo de nuevo o prueba desde Chrome, Edge o Safari actualizados.",
      );
    } finally {
      setExporting(false);
    }
  }, [copConversion, effectiveDisplayMode, exporting, report, requestedRatio, resolvedTheme]);

  return (
    <div className="w-full">
      <div className="mb-3 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={() => void handleDownload()}
          disabled={exporting}
          aria-busy={exporting}
          title={`Descargar ${buildPerformanceReportFilenameForReport(report)}`}
          className="btn-primary min-h-12 w-full shrink-0 px-4 text-[12.5px] sm:w-auto"
        >
          {exporting ? (
            <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <ImageDown className="size-4 shrink-0" strokeWidth={1.9} aria-hidden="true" />
          )}
          {exporting ? "Generando PNG…" : "Descargar Infografía (PNG)"}
        </button>

        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 sm:justify-end">
          <div
            role="group"
            aria-label="Resolución del PNG"
            className="inline-flex items-center gap-1 rounded-full border border-line bg-inset p-0.5"
          >
            {Array.from({ length: REPORT_MAX_EXPORT_PIXEL_RATIO }, (_, index) => index + 1).map(
              (ratio) => {
                const selected = (requestedRatio ?? REPORT_MAX_EXPORT_PIXEL_RATIO) === ratio;
                return (
                  <button
                    key={ratio}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setRequestedRatio(ratio)}
                    title={`Exportar PNG a ${ratio}× (se respeta el límite de altura del canvas)`}
                    className={cn(
                      "min-h-8 rounded-full px-2.5 font-mono text-[10px] font-semibold transition-colors duration-150",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                      selected
                        ? "bg-mint/[0.12] text-mint"
                        : "text-dim hover:text-ink",
                    )}
                  >
                    {ratio}×
                  </button>
                );
              },
            )}
          </div>
          <p className="text-center font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-dim sm:text-right">
            PNG · {exportRatio}× · {exportWidth} × {exportHeight} px
          </p>
        </div>
      </div>

      <div
        role="status"
        aria-live="polite"
        className={cn(
          "mb-2.5 min-h-[1.1rem] break-words text-[11.5px] leading-relaxed",
          exportError ? "text-coral" : "text-mint",
          !notice && !exportError && "sr-only",
        )}
      >
        {exportError ?? notice ?? "La infografía está lista para descargar."}
      </div>

      <figure
        className={cn("mx-auto w-full", isMonthly ? "max-w-none" : "max-w-[450px]")}
        aria-busy={!previewReady && !previewError}
        aria-describedby={descriptionId}
      >
        <div className="relative">
          <div
            className={cn(
              "overflow-hidden border border-line bg-void shadow-card",
              isMonthly ? "rounded-[18px] sm:rounded-[22px]" : "rounded-[26px]",
            )}
          >
            {/* Sin width/height como props de React: el buffer se dimensiona y
                se pinta desde el frame offscreen; un re-render no debe reiniciarlo. */}
            <canvas
              ref={canvasRef}
              role="img"
              aria-label={
                isMonthly
                  ? "Infografía mensual panorámica de rendimiento de Racha"
                  : "Infografía de rendimiento de Racha"
              }
              style={{ aspectRatio: `${shownSize.width} / ${shownSize.height}` }}
              className={cn(
                "block h-auto w-full transition-opacity duration-200",
                previewReady ? "opacity-100" : "opacity-0",
              )}
            >
              {description}
            </canvas>
          </div>
          {previewError ? (
            <div
              role="alert"
              className={cn(
                "absolute inset-0 flex flex-col items-center justify-center gap-2 border border-coral/25 bg-void px-6 text-center shadow-card",
                isMonthly ? "rounded-[18px] sm:rounded-[22px]" : "rounded-[26px]",
              )}
            >
              <TriangleAlert className="size-5 text-coral" strokeWidth={1.8} aria-hidden="true" />
              <p className="text-[13px] font-semibold tracking-[-0.015em] text-ink">
                No pudimos generar la vista previa
              </p>
              <p className="max-w-[320px] text-[11.5px] leading-relaxed text-mist">
                {previewError}
              </p>
              <button
                type="button"
                onClick={() => setPreviewAttempt((attempt) => attempt + 1)}
                className="btn-ghost mt-1 min-h-9 px-3 text-[11.5px]"
              >
                Reintentar
              </button>
            </div>
          ) : null}
        </div>
        {isMonthly ? (
          <p className="mt-2 text-center text-[10.5px] leading-relaxed text-dim xl:hidden">
            La panorámica se ajusta al ancho disponible. Descarga el PNG para verla a tamaño completo.
          </p>
        ) : null}
        <figcaption id={descriptionId} className="sr-only">
          {description}
        </figcaption>
      </figure>
    </div>
  );
}
