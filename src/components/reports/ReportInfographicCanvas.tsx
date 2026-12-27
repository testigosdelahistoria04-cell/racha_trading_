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
  buildPerformanceReportFilename,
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
  computeReportInfographicLayout,
  drawPerformanceReportInfographic,
  ensureReportFonts,
  REPORT_MAX_EXPORT_PIXEL_RATIO,
  reportInfographicBaseSize,
  resolveReportExportPixelRatio,
} from "@/lib/reportInfographicCanvas";

type ReportInfographicCanvasProps = {
  report: PerformanceReport;
  displayMode: PerformanceReportDisplayMode;
};

function resultForMode(
  report: PerformanceReport,
  displayMode: PerformanceReportDisplayMode,
  valueR: number,
  valueUsd: number,
): string {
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
    () => resolveCopConversion(copSettings, report.currency),
    [copSettings, report.currency],
  );
  const description = describeReport(report, displayMode, copConversion);
  const shownSize = previewReady ? logicalSize : baseSize;
  const exportRatio = resolveReportExportPixelRatio(
    shownSize.height,
    requestedRatio ?? undefined,
  );
  const exportWidth = shownSize.width * exportRatio;
  const exportHeight = Math.round(shownSize.height * exportRatio);
  const isMonthly = report.period === "monthly";

  useEffect(() => {
    let cancelled = false;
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
      if (cancelled) return;

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        if (!cancelled) {
          setPreviewReady(false);
          setPreviewError(
            "Este navegador no pudo inicializar el lienzo 2D. Prueba con Chrome, Edge o Safari actualizados.",
          );
        }
        return;
      }

      try {
        // Mínimo 2× también en pantallas con DPR 1: la vista previa se muestra
        // algo más grande que su ancho lógico y debe conservar la nitidez.
        const ratio = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
        const measured = computeReportInfographicLayout(ctx, report, {
          displayMode,
          cop: copConversion,
          theme: resolvedTheme,
        });
        if (
          !Number.isFinite(measured.width) ||
          !Number.isFinite(measured.height) ||
          measured.width <= 0 ||
          measured.height <= 0
        ) {
          throw new Error(
            `Dimensiones de infografía inválidas: ${measured.width}×${measured.height}.`,
          );
        }
        // Redimensionar el canvas reinicia su estado; se pinta justo después.
        canvas.width = Math.round(measured.width * ratio);
        canvas.height = Math.round(measured.height * ratio);
        drawPerformanceReportInfographic(ctx, report, {
          displayMode,
          pixelRatio: ratio,
          cop: copConversion,
          theme: resolvedTheme,
        });
        if (cancelled) return;

        setLogicalSize({ width: measured.width, height: measured.height });
        setPreviewError(null);
        setPreviewReady(true);
      } catch (caught) {
        if (cancelled) return;
        console.error("[racha] No se pudo pintar la vista previa de la infografía:", caught);
        setPreviewReady(false);
        setPreviewError(
          "No pudimos dibujar esta infografía en el lienzo. Prueba a cambiar el formato de los resultados (R, USD o Ambos) o vuelve a intentarlo.",
        );
      }
    }

    void paintPreview();
    return () => {
      cancelled = true;
    };
  }, [report, displayMode, copConversion, resolvedTheme, previewAttempt]);

  const handleDownload = useCallback(async () => {
    if (exporting) return;
    setExporting(true);
    setNotice(null);
    setExportError(null);

    try {
      const downloaded = await downloadPerformanceReportPng(
        report,
        displayMode,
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
  }, [copConversion, displayMode, exporting, report, requestedRatio, resolvedTheme]);

  return (
    <div className="w-full">
      <div className="mb-3 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={() => void handleDownload()}
          disabled={exporting}
          aria-busy={exporting}
          title={`Descargar ${buildPerformanceReportFilename(report.period, report.anchorDate)}`}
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
            <canvas
              ref={canvasRef}
              width={shownSize.width}
              height={shownSize.height}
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
