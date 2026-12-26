"use client";

import { ImageDown, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { formatAxiMultiplier, formatAxiProfitShare } from "@/lib/axiSelect";
import { useCopCurrency } from "@/components/providers/CopCurrencyProvider";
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
  type PerformanceReport,
  type PerformanceReportDisplayMode,
} from "@/lib/performanceReport";
import {
  chooseReportExportPixelRatio,
  computeReportInfographicLayout,
  downloadPerformanceReportPng,
  drawPerformanceReportInfographic,
  ensureReportFonts,
  REPORT_INFOGRAPHIC_MIN_HEIGHT,
  REPORT_INFOGRAPHIC_WIDTH,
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
    `${summary.totalTrades} operaciones: ${summary.wins} ganadas, ${summary.losses} perdidas y ${summary.breakEven} break even.`,
    `Win rate ${summary.winRateLabel} (${summary.proportionLabel}).`,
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
 * lienzo, tal como se pide en /informes; el archivo se renderiza aparte a 2×/3×
 * para no depender del tamaño ni del tema visual de la pantalla.
 */
export function ReportInfographicCanvas({
  report,
  displayMode,
}: ReportInfographicCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { settings: copSettings } = useCopCurrency();
  const [logicalHeight, setLogicalHeight] = useState(REPORT_INFOGRAPHIC_MIN_HEIGHT);
  const [previewReady, setPreviewReady] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const descriptionId = `report-description-${useId().replace(/:/g, "")}`;

  const copConversion = useMemo(
    () => resolveCopConversion(copSettings, report.currency),
    [copSettings, report.currency],
  );
  const description = describeReport(report, displayMode, copConversion);
  const exportRatio = chooseReportExportPixelRatio(logicalHeight);
  const exportWidth = REPORT_INFOGRAPHIC_WIDTH * exportRatio;
  const exportHeight = Math.round(logicalHeight * exportRatio);

  useEffect(() => {
    let cancelled = false;
    setPreviewReady(false);
    setNotice(null);
    setExportError(null);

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
      // Mínimo 2× también en pantallas con DPR 1: la vista previa se muestra
      // algo más grande que su ancho lógico y debe conservar la nitidez.
      const ratio = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
      canvas.width = Math.round(REPORT_INFOGRAPHIC_WIDTH * ratio);
      canvas.height = Math.round(REPORT_INFOGRAPHIC_MIN_HEIGHT * ratio);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const measured = computeReportInfographicLayout(ctx, report, {
        displayMode,
        cop: copConversion,
      });
      canvas.height = Math.round(measured.height * ratio);
      drawPerformanceReportInfographic(ctx, report, {
        displayMode,
        pixelRatio: ratio,
        cop: copConversion,
      });
      if (cancelled) return;

      setLogicalHeight(measured.height);
      setPreviewReady(true);
    }

    void paintPreview();
    return () => {
      cancelled = true;
    };
  }, [report, displayMode, copConversion]);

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
  }, [copConversion, displayMode, exporting, report]);

  return (
    <div className="w-full">
      <div className="mb-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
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

        <p className="text-center font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-dim sm:text-right">
          PNG · {exportRatio}× · {exportWidth} × {exportHeight} px
        </p>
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
        className="mx-auto w-full max-w-[430px]"
        aria-busy={!previewReady}
        aria-describedby={descriptionId}
      >
        <div className="overflow-hidden rounded-[26px] border border-line bg-void shadow-card">
          <canvas
            ref={canvasRef}
            width={REPORT_INFOGRAPHIC_WIDTH}
            height={REPORT_INFOGRAPHIC_MIN_HEIGHT}
            role="img"
            aria-label="Infografía de rendimiento de Racha"
            style={{ aspectRatio: `${REPORT_INFOGRAPHIC_WIDTH} / ${logicalHeight}` }}
            className={cn(
              "block h-auto w-full transition-opacity duration-200",
              previewReady ? "opacity-100" : "opacity-0",
            )}
          >
            {description}
          </canvas>
        </div>
        <figcaption id={descriptionId} className="sr-only">
          {description}
        </figcaption>
      </figure>
    </div>
  );
}
