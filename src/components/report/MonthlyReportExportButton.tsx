"use client";

import { FileDown } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useCopCurrency } from "@/components/providers/CopCurrencyProvider";
import { MonthlyReportDocument } from "@/components/report/MonthlyReportDocument";
import { cn } from "@/lib/format";
import type { MonthlyReport } from "@/lib/monthlyReport";

export type MonthlyReportExportButtonProps = {
  /**
   * Construye el reporte en el momento del clic (con la fecha de generación
   * actual). Devolver null mantiene el botón sin acción.
   */
  buildReport: () => MonthlyReport | null;
  className?: string;
  disabled?: boolean;
  disabledReason?: string;
};

/**
 * Botón «Exportar Reporte Mensual (PDF)».
 *
 * Abre el diálogo nativo de impresión (window.print) con una hoja A4 limpia:
 * el documento se monta en un portal al final de <body>, oculto en pantalla y
 * visible solo con las reglas @media print cuando `body.racha-print-report`
 * está activo. En el diálogo se elige «Guardar como PDF» o una impresora, en
 * escritorio o en móvil. No descarga archivos ni usa backend.
 *
 * Mientras el diálogo está abierto, `document.title` toma el nombre descriptivo
 * del PDF (`Racha_[Cuenta]_[Mes]_[Año].pdf`), que es lo que usan los
 * navegadores al guardar; al cerrarse se restaura el título original.
 */
export function MonthlyReportExportButton({
  buildReport,
  className,
  disabled = false,
  disabledReason,
}: MonthlyReportExportButtonProps) {
  const { settings: copSettings } = useCopCurrency();
  const [report, setReport] = useState<MonthlyReport | null>(null);
  const [printNonce, setPrintNonce] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (printNonce === 0 || !report) return;

    const body = document.body;
    const originalTitle = document.title;
    const pdfTitle = report.pdfFileName;

    document.title = pdfTitle;
    body.classList.add("racha-print-report");

    let cleaned = false;
    let fallbackTimer = 0;
    let focusTimer = 0;
    let frame = 0;

    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      body.classList.remove("racha-print-report");
      if (document.title === pdfTitle) document.title = originalTitle;
      window.removeEventListener("afterprint", cleanup);
      window.removeEventListener("focus", handleFocus);
      window.clearTimeout(fallbackTimer);
      window.clearTimeout(focusTimer);
      if (cleanupRef.current === cleanup) cleanupRef.current = null;
    };

    // Al cerrarse el diálogo nativo, el foco vuelve a la ventana de la app.
    const handleFocus = () => {
      window.clearTimeout(focusTimer);
      focusTimer = window.setTimeout(cleanup, 350);
    };

    cleanupRef.current = cleanup;
    window.addEventListener("afterprint", cleanup);
    window.addEventListener("focus", handleFocus);
    // Respaldo por si el navegador no emite ninguno de los dos eventos.
    fallbackTimer = window.setTimeout(cleanup, 60_000);

    // El portal ya está en el DOM tras el commit; esperamos un frame para que
    // el navegador aplique las reglas de impresión antes de abrir el diálogo.
    frame = window.requestAnimationFrame(() => {
      try {
        window.print();
      } catch (caught) {
        console.error("[racha] No se pudo abrir el diálogo de impresión:", caught);
        window.removeEventListener("afterprint", cleanup);
        window.removeEventListener("focus", handleFocus);
        cleanup();
        setError(
          "No se pudo abrir el diálogo de impresión. Prueba de nuevo o usa la impresión del navegador.",
        );
      }
    });

    return () => {
      window.cancelAnimationFrame(frame);
      cleanup();
    };
  }, [printNonce, report]);

  const handleClick = useCallback(() => {
    if (disabled) return;
    setError(null);

    try {
      const next = buildReport();
      if (!next) {
        setError("No se pudo preparar el reporte: revisa la cuenta y el mes seleccionados.");
        return;
      }
      setReport(next);
      setPrintNonce((value) => value + 1);
    } catch (caught) {
      console.error("[racha] No se pudo construir el reporte mensual:", caught);
      setError("No se pudo preparar el reporte mensual. Inténtalo de nuevo.");
    }
  }, [buildReport, disabled]);

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        disabled={disabled}
        title={
          disabled
            ? disabledReason ?? "No hay datos suficientes para exportar el reporte"
            : "Abre el diálogo de impresión: elige «Guardar como PDF» o una impresora"
        }
        className={cn(
          "btn-primary min-h-11 shrink-0 px-3.5 text-[12px] font-semibold tracking-[-0.005em]",
          className,
        )}
      >
        <FileDown className="size-4 shrink-0" strokeWidth={1.9} aria-hidden="true" />
        Exportar Reporte Mensual (PDF)
      </button>

      <span role="status" aria-live="polite" className="sr-only">
        {error ??
          "El reporte se abre en el diálogo de impresión del navegador para guardarlo como PDF o imprimirlo."}
      </span>

      {report
        ? createPortal(
            <div className="monthly-report-portal">
              <MonthlyReportDocument report={report} cop={copSettings} />
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
