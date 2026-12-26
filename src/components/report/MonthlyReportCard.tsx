"use client";

import { ChevronDown, FileText } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { MonthlyReportExportButton } from "@/components/report/MonthlyReportExportButton";
import { isMonthKey, monthLabelEs, shiftMonthKey } from "@/lib/calendar";
import { cn, formatCurrency, formatNumber, formatR } from "@/lib/format";
import { buildMonthlyReport } from "@/lib/monthlyReport";
import { propFirmEffectiveRiskFraction } from "@/lib/propFirmAccount";
import { buildSimulationAssetsForRules, selectPortfolioTrades } from "@/lib/portfolio/selection";
import { calculateTradingAnalytics, getBogotaDateTime } from "@/lib/tradingAnalytics";

function signedCurrency(value: number, currency: string): string {
  const absolute = Math.abs(value);
  const formatted = formatCurrency(absolute, currency);
  if (absolute < 0.005) return formatted;
  return `${value > 0 ? "+" : "\u2212"}${formatted}`;
}

/**
 * Tarjeta de /ajustes para exportar el reporte ejecutivo de cualquier cuenta
 * (no solo la activa) y de cualquier mes con actividad o el mes en curso.
 */
export function MonthlyReportCard() {
  const { portfolios, trades, rules, systems, systemAssets, activePortfolio } = useWorkspace();

  const currentMonth = useMemo(
    () => getBogotaDateTime(new Date()).date.slice(0, 7),
    [],
  );
  const [portfolioId, setPortfolioId] = useState(
    () => activePortfolio?.id ?? portfolios[0]?.id ?? "",
  );
  const [monthKey, setMonthKey] = useState(currentMonth);

  const selectedPortfolio =
    portfolios.find((portfolio) => portfolio.id === portfolioId) ??
    activePortfolio ??
    portfolios[0] ??
    null;

  // En cuentas Prop Firm el PDF debe usar el riesgo de la etapa vigente
  // (evaluación o fondeada), igual que /calendario y /informes.
  const reportingPortfolio = useMemo(() => {
    if (!selectedPortfolio) return null;
    const propRisk = propFirmEffectiveRiskFraction(selectedPortfolio);
    if (
      propRisk === null ||
      Math.abs(propRisk - selectedPortfolio.riesgo_por_operacion) <= 1e-12
    ) {
      return selectedPortfolio;
    }
    return { ...selectedPortfolio, riesgo_por_operacion: propRisk };
  }, [selectedPortfolio]);

  // Si la cuenta seleccionada desaparece (o aún no había cuentas al montar),
  // caemos a la cuenta activa o a la primera disponible.
  useEffect(() => {
    if (portfolios.length === 0) {
      if (portfolioId !== "") setPortfolioId("");
      return;
    }
    if (!portfolios.some((portfolio) => portfolio.id === portfolioId)) {
      setPortfolioId(activePortfolio?.id ?? portfolios[0].id);
    }
  }, [portfolios, portfolioId, activePortfolio]);

  const reportTrades = useMemo(
    () =>
      selectedPortfolio
        ? selectPortfolioTrades({
            trades,
            rules,
            systems,
            portfolio: selectedPortfolio,
          })
        : [],
    [selectedPortfolio, trades, rules, systems],
  );

  const reportAssets = useMemo(
    () =>
      selectedPortfolio
        ? buildSimulationAssetsForRules({
            rules,
            systems,
            systemAssets,
            portfolioId: selectedPortfolio.id,
          })
        : [],
    [selectedPortfolio, rules, systems, systemAssets],
  );

  // Meses: del más antiguo con actividad de la cuenta al más reciente (incluido
  // el actual), rellenando huecos para poder auditar meses sin operaciones.
  const monthOptions = useMemo(() => {
    const keys = new Set<string>([currentMonth]);
    for (const trade of reportTrades) {
      const key = trade.fecha_operativa.slice(0, 7);
      if (isMonthKey(key)) keys.add(key);
    }
    const sorted = [...keys].sort((a, b) => a.localeCompare(b));
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    if (!first || !last) return [currentMonth];

    const options: string[] = [];
    let cursor = first;
    let guard = 0;
    while (cursor <= last && guard < 1200) {
      options.push(cursor);
      cursor = shiftMonthKey(cursor, 1);
      guard += 1;
    }
    return options.reverse();
  }, [currentMonth, reportTrades]);

  // Al cambiar de cuenta, si el mes visible no existe en la nueva serie,
  // volvemos al mes en curso.
  useEffect(() => {
    if (!monthOptions.includes(monthKey)) {
      setMonthKey(monthOptions[0] ?? currentMonth);
    }
  }, [monthOptions, monthKey, currentMonth]);

  const preview = useMemo(() => {
    if (!reportingPortfolio) return null;
    const now = new Date();
    const analytics = calculateTradingAnalytics({
      trades: reportTrades,
      portfolio: reportingPortfolio,
      assets: reportAssets,
      now,
    });
    return buildMonthlyReport({
      analytics,
      trades: reportTrades,
      portfolio: reportingPortfolio,
      monthKey,
      now,
    });
  }, [reportingPortfolio, reportTrades, reportAssets, monthKey]);

  const buildReport = useCallback(() => {
    if (!reportingPortfolio) return null;
    const now = new Date();
    const analytics = calculateTradingAnalytics({
      trades: reportTrades,
      portfolio: reportingPortfolio,
      assets: reportAssets,
      now,
    });
    return buildMonthlyReport({
      analytics,
      trades: reportTrades,
      portfolio: reportingPortfolio,
      monthKey,
      now,
    });
  }, [reportingPortfolio, reportTrades, reportAssets, monthKey]);

  const currency = selectedPortfolio?.moneda ?? "USD";

  return (
    <section
      className="surface-card rise-later overflow-hidden"
      aria-labelledby="monthly-report-title"
    >
      <div className="hairline-top" aria-hidden="true" />
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow text-mint">Reporte ejecutivo</p>
            <h2
              id="monthly-report-title"
              className="mt-2 text-[19px] font-semibold tracking-[-0.03em] text-ink"
            >
              Tu mes, en una hoja lista para imprimir.
            </h2>
          </div>
          <span className="flex size-10 shrink-0 items-center justify-center rounded-[13px] border border-mint/15 bg-mint/[0.045] text-mint">
            <FileText className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
          </span>
        </div>

        <p className="mt-3 text-[13px] leading-[1.75] text-mist">
          Elige una cuenta y un mes. Racha arma una hoja A4 con el encabezado de la cuenta,
          las tarjetas de resumen (Total R, Total $, acierto, expectativa, profit factor,
          drawdown máximo y días verdes vs. rojos), la cuadrícula del calendario y el desglose
          por activo operado.
        </p>

        {portfolios.length === 0 ? (
          <p className="mt-5 rounded-2xl border border-line bg-veil-soft px-4 py-3 text-[12px] leading-relaxed text-dim">
            Aún no tienes cuentas. Crea una en Cuentas para poder exportar tu reporte mensual.
          </p>
        ) : (
          <>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label
                  htmlFor="monthly-report-account"
                  className="block text-[10px] font-medium uppercase tracking-[0.09em] text-dim"
                >
                  Cuenta
                </label>
                <div className="relative mt-2">
                  <select
                    id="monthly-report-account"
                    value={selectedPortfolio?.id ?? ""}
                    onChange={(event) => setPortfolioId(event.target.value)}
                    className="field h-11 min-h-11 w-full cursor-pointer appearance-none truncate px-3 pr-9 text-[13px] font-semibold"
                  >
                    {portfolios.map((portfolio) => (
                      <option
                        key={portfolio.id}
                        value={portfolio.id}
                        className="bg-surface text-ink"
                      >
                        {portfolio.nombre}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-dim"
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />
                </div>
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="monthly-report-month"
                  className="block text-[10px] font-medium uppercase tracking-[0.09em] text-dim"
                >
                  Mes a auditar
                </label>
                <div className="relative mt-2">
                  <select
                    id="monthly-report-month"
                    value={monthKey}
                    onChange={(event) => setMonthKey(event.target.value)}
                    className="field h-11 min-h-11 w-full cursor-pointer appearance-none truncate px-3 pr-9 text-[13px] font-semibold"
                  >
                    {monthOptions.map((key) => (
                      <option key={key} value={key} className="bg-surface text-ink">
                        {monthLabelEs(key)}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-dim"
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />
                </div>
              </div>
            </div>

            {preview ? (
              <div
                className="surface-inset mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3.5 py-3 text-[11px] text-mist"
                aria-live="polite"
              >
                {preview.hasActivity ? (
                  <>
                    <span className="font-semibold text-ink">{preview.monthLabel}</span>
                    <span className="text-faint" aria-hidden="true">
                      ·
                    </span>
                    <span>
                      {preview.summary.trades}{" "}
                      {preview.summary.trades === 1 ? "operación" : "operaciones"} en{" "}
                      {preview.summary.tradingDays}{" "}
                      {preview.summary.tradingDays === 1 ? "día" : "días"}
                    </span>
                    <span className="text-faint" aria-hidden="true">
                      ·
                    </span>
                    <span
                      className={cn(
                        "font-mono font-semibold",
                        preview.summary.totalR > 0
                          ? "text-mint"
                          : preview.summary.totalR < 0
                            ? "text-coral"
                            : "text-ink",
                      )}
                    >
                      {formatR(preview.summary.totalR)}
                    </span>
                    <span
                      className={cn(
                        "font-mono font-medium",
                        preview.summary.totalUsd > 0
                          ? "text-mint"
                          : preview.summary.totalUsd < 0
                            ? "text-coral"
                            : "text-mist",
                      )}
                    >
                      {signedCurrency(preview.summary.totalUsd, currency)}
                    </span>
                    <span className="text-faint" aria-hidden="true">
                      ·
                    </span>
                    <span>
                      Días{" "}
                      <span className="font-mono font-semibold text-mint">
                        {preview.summary.positiveDays}
                      </span>{" "}
                      /{" "}
                      <span className="font-mono font-semibold text-coral">
                        {preview.summary.negativeDays}
                      </span>
                    </span>
                  </>
                ) : (
                  <span className="leading-relaxed text-dim">
                    {preview.monthLabel} no tiene operaciones en «{preview.accountName}». El
                    reporte se generará en ceros con la cuadrícula vacía.
                  </span>
                )}
              </div>
            ) : null}
          </>
        )}

        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
          <MonthlyReportExportButton
            buildReport={buildReport}
            disabled={!selectedPortfolio}
            disabledReason="Selecciona una cuenta para exportar el reporte"
            className="w-full sm:w-auto"
          />
          <p className="max-w-sm text-[10.5px] leading-relaxed text-dim sm:text-right">
            Se abre el diálogo de impresión del navegador: elige «Guardar como PDF» o una
            impresora. La hoja siempre se imprime en blanco y con tinta oscura, también en modo
            Noche.
          </p>
        </div>

        {preview ? (
          <p className="mt-3 text-[10px] leading-relaxed text-faint">
            Vista previa del mes: {formatNumber(preview.summary.trades, 0)}{" "}
            {preview.summary.trades === 1 ? "operación" : "operaciones"} ·{" "}
            {preview.summary.tradingDays}{" "}
            {preview.summary.tradingDays === 1 ? "día operativo" : "días operativos"} ·{" "}
            {preview.assets.length} {preview.assets.length === 1 ? "activo" : "activos"}.
          </p>
        ) : null}
      </div>
    </section>
  );
}
