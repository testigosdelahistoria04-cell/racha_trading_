"use client";

import {
  CalendarClock,
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  FileChartColumnIncreasing,
  Layers,
  WalletCards,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import {
  Component,
  useEffect,
  useMemo,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { AxiSelectBadge } from "@/components/axi/AxiSelectBadge";
import { CopTrmChip } from "@/components/currency/CopTrmChip";
import { AccountSwitcher } from "@/components/dashboard/AccountSwitcher";
import { useSidebar } from "@/components/layout/SidebarContext";
import { PropFirmBadge } from "@/components/prop-firm/PropFirmBadge";
import { useCopCurrency } from "@/components/providers/CopCurrencyProvider";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { ReportInfographicCanvas } from "@/components/reports/ReportInfographicCanvas";
import { PageHeader } from "@/components/ui/PageHeader";
import { cn, formatPercent } from "@/lib/format";
import { sidebarCollapsedForReportPeriod } from "@/lib/sidebar";
import {
  formatCop,
  formatCopEquivalent,
  resolveCopConversion,
} from "@/lib/currencyCop";
import {
  propFirmBadgeLabel,
  propFirmPayoutFrequencyLabel,
  resolvePropFirmAccountSettings,
} from "@/lib/propFirmAccount";
import {
  buildPerformanceReport,
  buildSystemPerformanceReport,
  formatReportMoney,
  formatReportR,
  formatReportRWithReturnPct,
  hasTradesInReportPeriod,
  isReportWeekend,
  latestReportAnchor,
  normalizeReportAnchor,
  reportCurrencySymbol,
  reportPeriodLabel,
  reportPeriodRange,
  resolveCurrentOrLatestReportAnchor,
  shiftReportAnchor,
  type PerformanceReportDisplayMode,
  type PerformanceReportPeriod,
} from "@/lib/performanceReport";
import { getBogotaDateTime } from "@/lib/tradingAnalytics";

type PeriodTab = {
  id: PerformanceReportPeriod;
  label: string;
  icon: LucideIcon;
};

const PERIOD_TABS: PeriodTab[] = [
  { id: "daily", label: "Diario", icon: CalendarClock },
  { id: "weekly", label: "Semanal", icon: CalendarRange },
  { id: "monthly", label: "Mensual", icon: CalendarDays },
];

const DISPLAY_MODES: Array<{
  id: PerformanceReportDisplayMode;
  label: string;
  title: string;
}> = [
  { id: "R", label: "R", title: "Mostrar los resultados principales en múltiplos de R" },
  { id: "USD", label: "USD ($)", title: "Mostrar los resultados principales en dinero" },
  { id: "BOTH", label: "Ambos", title: "Mostrar los resultados principales en R y en dinero" },
];

type ReportScope = "account" | "system";

/** Etiqueta directa del selector de sistemas: 0.5 → «Sistema 1:0.50». */
function reportSystemLabel(system: { nombre: string; rr_objetivo: number }): string {
  const rr = Number(system.rr_objetivo);
  if (!Number.isFinite(rr)) return system.nombre || "Sistema";
  return `Sistema 1:${rr.toFixed(2)}`;
}

type ReportPreviewBoundaryState = { failed: boolean };
type ReportPreviewBoundaryProps = { children: ReactNode; resetKey: string };

/**
 * Red de seguridad para errores de render del componente de vista previa.
 * Los fallos de dibujo del canvas se capturan en `ReportInfographicCanvas`
 * (try/catch del `paintPreview`); este límite cubre cualquier error síncrono
 * de React que impida montar la vista previa y muestra un respaldo visible.
 */
class ReportPreviewBoundary extends Component<
  ReportPreviewBoundaryProps,
  ReportPreviewBoundaryState
> {
  state: ReportPreviewBoundaryState = { failed: false };

  static getDerivedStateFromError(): ReportPreviewBoundaryState {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    console.error("[racha] Error al mostrar la vista previa de la infografía:", error);
  }

  componentDidUpdate(previousProps: ReportPreviewBoundaryProps): void {
    // Al cambiar de período, fecha o formato se puede intentar de nuevo.
    if (this.state.failed && previousProps.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  render() {
    if (this.state.failed) {
      return (
        <div
          role="alert"
          className="flex min-h-[220px] flex-col items-center justify-center gap-2 rounded-[26px] border border-coral/25 bg-void px-6 py-10 text-center shadow-card"
        >
          <p className="text-[13px] font-semibold tracking-[-0.015em] text-ink">
            No pudimos mostrar la vista previa
          </p>
          <p className="max-w-[320px] text-[11.5px] leading-relaxed text-mist">
            Este período no se pudo dibujar. Cambia la fecha o el formato de los resultados e
            inténtalo de nuevo.
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

export function ReportsPageView() {
  const {
    portfolios,
    activePortfolio,
    simulationPortfolio,
    portfolioTrades,
    trades,
    systems,
    systemAssets,
  } = useWorkspace();
  const { settings: copSettings } = useCopCurrency();
  const { isDesktop, setCollapsed, setReportsMonthlyLayout } = useSidebar();

  const [period, setPeriod] = useState<PerformanceReportPeriod>("daily");
  const [anchorDate, setAnchorDate] = useState<string>(() =>
    normalizeReportAnchor("daily", getBogotaDateTime().date),
  );
  const [displayMode, setDisplayMode] = useState<PerformanceReportDisplayMode>("R");
  const [dateNotice, setDateNotice] = useState<string | null>(null);
  const [scope, setScope] = useState<ReportScope>("account");
  const [selectedSystemId, setSelectedSystemId] = useState<string | null>(null);

  // El layout a ancho completo de /informes solo existe en Mensual de
  // escritorio. Diario, Semanal y móvil conservan el contenedor histórico.
  useEffect(() => {
    setReportsMonthlyLayout(isDesktop && period === "monthly");
  }, [isDesktop, period, setReportsMonthlyLayout]);

  useEffect(
    () => () => {
      setReportsMonthlyLayout(false);
    },
    [setReportsMonthlyLayout],
  );

  const today = getBogotaDateTime().date;
  const isConsolidated = scope === "system";
  const reportingPortfolio = simulationPortfolio ?? activePortfolio;
  const propFirmSettings =
    !isConsolidated && reportingPortfolio
      ? resolvePropFirmAccountSettings(reportingPortfolio)
      : null;

  const reportSystems = useMemo(
    () =>
      [...systems].sort(
        (a, b) =>
          Number(a.rr_objetivo) - Number(b.rr_objetivo) ||
          a.nombre.localeCompare(b.nombre, "es"),
      ),
    [systems],
  );
  const defaultSystem = useMemo(
    () =>
      reportSystems.find((system) => Math.abs(Number(system.rr_objetivo) - 0.5) < 0.0005) ??
      reportSystems.find((system) => Math.abs(Number(system.rr_objetivo) - 0.75) < 0.0005) ??
      reportSystems[0] ??
      null,
    [reportSystems],
  );
  const selectedSystem =
    reportSystems.find((system) => system.id === selectedSystemId) ?? defaultSystem;
  const consolidatedAssets = useMemo(() => {
    if (!selectedSystem) return [];
    return systemAssets
      .filter((configured) => configured.system_id === selectedSystem.id)
      .map((configured) => ({
        symbol: configured.asset?.simbolo ?? "Activo",
        session: configured.sesion,
        order: configured.orden_intradia,
      }));
  }, [selectedSystem, systemAssets]);
  const consolidatedTrades = useMemo(() => {
    if (!selectedSystem) return [];
    // Bitácora Maestra completa: solo operaciones reales del sistema elegido.
    return trades.filter(
      (trade) => trade.es_demo === false && trade.system_id === selectedSystem.id,
    );
  }, [selectedSystem, trades]);

  const report = useMemo(() => {
    if (scope === "system") {
      if (!selectedSystem) return null;
      return buildSystemPerformanceReport({
        trades: consolidatedTrades,
        system: selectedSystem,
        assets: consolidatedAssets,
        period,
        anchorDate,
        now: new Date(),
      });
    }
    if (!reportingPortfolio) return null;
    return buildPerformanceReport({
      trades: portfolioTrades,
      portfolio: reportingPortfolio,
      period,
      anchorDate,
      now: new Date(),
    });
  }, [
    anchorDate,
    consolidatedAssets,
    consolidatedTrades,
    period,
    portfolioTrades,
    reportingPortfolio,
    scope,
    selectedSystem,
  ]);
  const copConversion =
    report && report.scope === "account"
      ? resolveCopConversion(copSettings, report.currency)
      : null;
  const effectiveTrades = isConsolidated ? consolidatedTrades : portfolioTrades;
  const effectiveDisplayMode: PerformanceReportDisplayMode = isConsolidated ? "R" : displayMode;

  const normalizedAnchor = normalizeReportAnchor(period, anchorDate);
  const currentAnchor = normalizeReportAnchor(period, today);
  const hasCurrentData = hasTradesInReportPeriod(effectiveTrades, period, currentAnchor);
  const latestDataAnchor = latestReportAnchor(effectiveTrades, period);
  const middleAnchor = resolveCurrentOrLatestReportAnchor(period, effectiveTrades);
  const middleLabel = hasCurrentData || latestDataAnchor === null ? "Actual" : "Último con datos";
  const canGoNext = shiftReportAnchor(period, anchorDate, 1) <= currentAnchor;
  const isOnMiddleAnchor = normalizedAnchor === middleAnchor;

  const range = reportPeriodRange(period, anchorDate);
  const dateInputValue =
    period === "daily"
      ? normalizedAnchor
      : period === "weekly"
        ? range.startDate
        : range.startDate.slice(0, 7);
  const dateInputMax = period === "monthly" ? today.slice(0, 7) : today;
  const dateInputLabel =
    period === "daily"
      ? "Fecha del informe"
      : period === "weekly"
        ? "Semana (lunes a domingo)"
        : "Mes del informe";

  function selectPeriod(nextPeriod: PerformanceReportPeriod) {
    const nextAnchor = normalizeReportAnchor(nextPeriod, anchorDate);
    if (nextPeriod === "daily" && nextAnchor !== anchorDate) {
      setDateNotice(
        `Los fines de semana no se incluyen en el informe diario. Ajustamos al día hábil anterior: ${reportPeriodLabel(
          "daily",
          nextAnchor,
        )}.`,
      );
    } else {
      setDateNotice(null);
    }
    setPeriod(nextPeriod);
    setAnchorDate(nextAnchor);

    // En escritorio, Mensual usa el rail compacto para ensanchar la vista
    // previa; Diario y Semanal restauran la barra completa. En móvil el
    // helper devuelve null y la navegación actual no cambia.
    const nextCollapsed = sidebarCollapsedForReportPeriod(nextPeriod, isDesktop);
    if (nextCollapsed !== null) setCollapsed(nextCollapsed);
  }

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ): void {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % PERIOD_TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + PERIOD_TABS.length) % PERIOD_TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = PERIOD_TABS.length - 1;
    if (nextIndex === null) return;

    event.preventDefault();
    const next = PERIOD_TABS[nextIndex];
    selectPeriod(next.id);
    const tabList = event.currentTarget.parentElement;
    window.requestAnimationFrame(() => {
      tabList?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus();
    });
  }

  function handleDateChange(value: string) {
    if (!/^\d{4}-\d{2}(-\d{2})?$/.test(value)) return;
    const candidate = period === "monthly" ? `${value}-01` : value;
    if (candidate > today) return;
    const normalized = normalizeReportAnchor(period, candidate);
    if (period === "daily" && isReportWeekend(candidate)) {
      setDateNotice(
        `Los fines de semana no se incluyen en el informe diario. Ajustamos al día hábil anterior: ${reportPeriodLabel(
          "daily",
          normalized,
        )}.`,
      );
    } else {
      setDateNotice(null);
    }
    setAnchorDate(normalized);
  }

  function goToAnchor(delta: number) {
    setDateNotice(null);
    setAnchorDate(shiftReportAnchor(period, anchorDate, delta));
  }

  function goToMiddleAnchor() {
    setDateNotice(null);
    setAnchorDate(middleAnchor);
  }

  const isMonthly = period === "monthly";

  const dateField =
    period === "monthly" ? (
      <input
        id="report-date"
        type="month"
        value={dateInputValue}
        max={dateInputMax}
        onChange={(event) => handleDateChange(event.target.value)}
        className="field min-h-[3rem] px-3.5 font-semibold"
      />
    ) : (
      <input
        id="report-date"
        type="date"
        value={dateInputValue}
        max={dateInputMax}
        onChange={(event) => handleDateChange(event.target.value)}
        className="field min-h-[3rem] px-3.5 font-semibold"
      />
    );

  return (
    <div className="pb-1">
      <PageHeader
        compact={isMonthly}
        eyebrow="Informes visuales"
        title={
          <>
            Tu rendimiento, <span className="text-mint">listo para compartir.</span>
          </>
        }
        description={
          isConsolidated
            ? "Convierte un sistema completo en una infografía nítida de Racha: todos sus activos y sesiones en R, listos para consultar o descargar en PNG de alta resolución. Se calcula en vivo con la Bitácora Maestra, sin tocar Supabase."
            : "Convierte el período que elijas en una infografía nítida de Racha: resultado neto, KPIs, desglose y balance, lista para consultar en pantalla o descargar en PNG de alta resolución. Se calcula en vivo con los datos ya cargados de tu cuenta activa, sin tocar Supabase."
        }
        action={!isConsolidated && portfolios.length > 0 ? <AccountSwitcher /> : undefined}
      />

      <section
        className={cn(
          "mt-6 rounded-2xl border border-line bg-veil-soft p-3 sm:p-4",
          isMonthly && "lg:mt-3 lg:px-3.5 lg:py-2.5",
        )}
        aria-label="Alcance del informe"
      >
        <div
          className={cn(
            "flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between",
            isMonthly && "lg:gap-2",
          )}
        >
          <div className="min-w-0">
            <p className="font-mono text-[9px] font-medium uppercase tracking-[0.15em] text-dim">
              Alcance del informe
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-mist">
              {isConsolidated
                ? "Todos los trades reales de un sistema completo, sin filtros ni fechas de inicio de cuentas."
                : "Usa la cuenta activa y sus reglas actuales de operación."}
            </p>
          </div>
          <div
            role="group"
            aria-label="Alcance del informe"
            className="grid w-full shrink-0 grid-cols-2 gap-1.5 rounded-[16px] border border-line bg-inset p-1.5 sm:w-auto"
          >
            <button
              type="button"
              aria-pressed={!isConsolidated}
              onClick={() => setScope("account")}
              className={cn(
                "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-[12px] font-bold tracking-[-0.01em] transition-colors duration-150",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                !isConsolidated
                  ? "border-mint/25 bg-mint/[0.1] text-mint"
                  : "border-transparent text-mist hover:bg-veil hover:text-ink",
              )}
            >
              <WalletCards className="size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
              Cuenta activa
            </button>
            <button
              type="button"
              aria-pressed={isConsolidated}
              onClick={() => setScope("system")}
              className={cn(
                "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-[12px] font-bold tracking-[-0.01em] transition-colors duration-150",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                isConsolidated
                  ? "border-mint/25 bg-mint/[0.1] text-mint"
                  : "border-transparent text-mist hover:bg-veil hover:text-ink",
              )}
            >
              <Layers className="size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
              Consolidado por Sistema
            </button>
          </div>
        </div>

        {isConsolidated ? (
          <div className="mt-3 rounded-2xl border border-line bg-surface/60 px-3.5 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-mono text-[9px] font-medium uppercase tracking-[0.15em] text-dim">
                Sistema del informe
              </p>
              <span className="rounded-full border border-line px-2 py-1 font-mono text-[8px] uppercase tracking-[0.12em] text-dim">
                {selectedSystem ? reportSystemLabel(selectedSystem) : "Sin sistema"}
              </span>
            </div>
            {reportSystems.length > 0 ? (
              <div
                role="group"
                aria-label="Sistema del informe consolidado"
                className={cn(
                  "mt-2 grid gap-1.5 rounded-[16px] border border-line bg-inset p-1.5",
                  reportSystems.length <= 2
                    ? "grid-cols-2"
                    : "grid-cols-2 sm:grid-cols-3",
                )}
              >
                {reportSystems.map((system) => {
                  const selected = selectedSystem?.id === system.id;
                  return (
                    <button
                      key={system.id}
                      type="button"
                      aria-pressed={selected}
                      title={system.nombre}
                      onClick={() => setSelectedSystemId(system.id)}
                      className={cn(
                        "min-h-12 rounded-xl border px-3 py-2 text-left transition-colors duration-150",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                        selected
                          ? "border-mint/25 bg-mint/[0.1] text-mint"
                          : "border-transparent text-mist hover:bg-veil hover:text-ink",
                      )}
                    >
                      <span className="block text-[12px] font-bold tracking-[-0.01em]">
                        {reportSystemLabel(system)}
                      </span>
                      <span className="mt-0.5 block font-mono text-[8px] uppercase tracking-[0.1em] text-dim">
                        {system.activo ? "Activo" : "Pausado"}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="mt-2 text-[11.5px] leading-relaxed text-mist">
                No hay sistemas configurados en la Bitácora Maestra. Crea o activa un sistema
                para generar un consolidado.
              </p>
            )}
          </div>
        ) : null}
      </section>

      {!report ? (
        <section
          className="surface-card rise-late mt-7 overflow-hidden"
          aria-labelledby="reports-no-account-title"
        >
          <div className="hairline-top" aria-hidden="true" />
          <div className="flex flex-col items-start gap-5 p-6 sm:p-8">
            <span className="flex size-12 items-center justify-center rounded-2xl border border-mint/15 bg-mint/[0.05] text-mint">
              <WalletCards className="size-5" strokeWidth={1.7} aria-hidden="true" />
            </span>
            <div>
              <p className="eyebrow text-mint">
                {isConsolidated ? "Sistema pendiente" : "Cuenta pendiente"}
              </p>
              <h2
                id="reports-no-account-title"
                className="mt-2.5 text-[22px] font-semibold tracking-[-0.035em] text-ink"
              >
                {isConsolidated
                  ? "No hay un sistema disponible"
                  : "Los informes necesitan una cuenta activa"}
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-mist">
                {isConsolidated
                  ? "No encontramos sistemas en tu Bitácora Maestra. Crea o activa un sistema para generar su informe consolidado."
                  : "No encontramos un portafolio para tu usuario. Crea una cuenta en Cuentas y registra tus operaciones para generar tu primera infografía. No hace falta cambiar nada en la base de datos."}
              </p>
            </div>
            <Link href={isConsolidated ? "/bitacora" : "/cuentas"} className="btn-ghost px-4">
              {isConsolidated ? (
                <Layers className="size-4" strokeWidth={1.8} aria-hidden="true" />
              ) : (
                <WalletCards className="size-4" strokeWidth={1.8} aria-hidden="true" />
              )}
              {isConsolidated ? "Ir a Bitácora" : "Ir a Cuentas"}
            </Link>
          </div>
        </section>
      ) : (
        <>
          <div
            className={cn(
              "mt-6 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 rounded-2xl border border-line bg-veil-soft px-4 py-3 sm:px-5",
              isMonthly && "lg:mt-3 lg:gap-x-4 lg:py-2",
            )}
            aria-label="Resumen del período"
          >
            <div
              className={cn(
                "min-w-0",
                isMonthly && "lg:flex lg:items-baseline lg:gap-2.5",
              )}
            >
              <p className="font-mono text-[9px] font-medium uppercase tracking-[0.15em] text-dim">
                Resumen del período
              </p>
              <p
                className={cn(
                  "mt-1 break-words text-[13px] font-semibold tracking-[-0.015em] text-ink",
                  isMonthly && "lg:mt-0",
                )}
              >
                {reportPeriodLabel(period, anchorDate)}
              </p>
            </div>
            <p
              className={cn(
                "font-mono text-[19px] font-semibold leading-none tracking-[-0.04em] tabular-nums sm:text-[22px]",
                report.sign === "positive"
                  ? "text-mint"
                  : report.sign === "negative"
                    ? "text-coral"
                    : "text-gold",
              )}
            >
              {report.scope === "system"
                ? formatReportR(report.summary.totalR)
                : formatReportRWithReturnPct(report.summary.totalR, report.returnPct)}
            </p>
          </div>

          <div
          data-report-layout={isMonthly ? "monthly" : "compact"}
          className={cn(
            "grid items-start gap-6",
            isMonthly
              ? "mt-4 lg:mt-3 xl:grid-cols-[minmax(0,290px)_minmax(0,1fr)] xl:gap-4"
              : "mt-4 xl:mt-5 xl:grid-cols-[minmax(0,390px)_minmax(0,450px)] xl:justify-center xl:gap-9",
          )}
          >
          {/* Controles del informe */}
          <section
            className="surface-card overflow-hidden"
            aria-labelledby="report-controls-title"
            data-report-config
          >
            <div className="hairline-top" aria-hidden="true" />
            <div className={cn("p-4 sm:p-5", isMonthly && "lg:p-3.5")}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="eyebrow text-mint">Configura tu informe</p>
                  <h2
                    id="report-controls-title"
                    className="mt-2 text-[21px] font-semibold tracking-[-0.035em] text-ink"
                  >
                    Elige el período
                  </h2>
                </div>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl border border-mint/15 bg-mint/[0.05] text-mint">
                  <FileChartColumnIncreasing className="size-[18px]" strokeWidth={1.8} aria-hidden="true" />
                </span>
              </div>

              {!isConsolidated ? (
                <CopTrmChip className={cn("mt-3", isMonthly && "lg:mt-2")} />
              ) : null}

              <div
                role="tablist"
                aria-label="Temporalidad del informe"
                className={cn(
                  "mt-4 grid grid-cols-3 gap-1.5 rounded-[18px] border border-line bg-inset p-1.5",
                  isMonthly && "lg:mt-3",
                )}
              >
                {PERIOD_TABS.map((tab, index) => {
                  const Icon = tab.icon;
                  const selected = period === tab.id;
                  return (
                    <button
                      key={tab.id}
                      id={`report-tab-${tab.id}`}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      aria-controls="report-period-panel"
                      tabIndex={selected ? 0 : -1}
                      onClick={() => selectPeriod(tab.id)}
                      onKeyDown={(event) => handleTabKeyDown(event, index)}
                      className={cn(
                        "flex min-h-[3.35rem] flex-col items-center justify-center gap-1.5 rounded-[13px] border px-2 py-2.5",
                        "text-[12.5px] font-semibold tracking-[-0.01em] transition-colors duration-150",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                        selected
                          ? "border-mint/25 bg-mint/[0.09] text-ink shadow-glow"
                          : "border-transparent text-mist hover:bg-veil hover:text-ink",
                      )}
                    >
                      <Icon
                        className={cn("size-[17px]", selected ? "text-mint" : "text-dim")}
                        strokeWidth={selected ? 2.1 : 1.75}
                        aria-hidden="true"
                      />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div
                id="report-period-panel"
                role="tabpanel"
                aria-labelledby={`report-tab-${period}`}
                className={cn("mt-4", isMonthly && "lg:mt-3")}
              >
                <label
                  htmlFor="report-date"
                  className="font-mono text-[9px] font-medium uppercase tracking-[0.15em] text-dim"
                >
                  {dateInputLabel}
                </label>
                <div className="mt-2">{dateField}</div>
                <p className="mt-2 text-[12px] font-semibold text-mist" aria-live="polite">
                  {reportPeriodLabel(period, anchorDate)}
                </p>
                <p className="mt-1 text-[10.5px] leading-relaxed text-dim">
                  {period === "daily"
                    ? "Calendario en hora Bogotá (UTC−5). En diario se opera de lunes a viernes: sábados y domingos se omiten."
                    : "Calendario en hora Bogotá (UTC−5). Semana de lunes a domingo."}
                </p>
                {dateNotice ? (
                  <p
                    role="status"
                    className="mt-2 rounded-lg border border-gold/25 bg-gold/[0.07] px-2.5 py-2 text-[10.5px] font-semibold leading-relaxed text-gold"
                  >
                    {dateNotice}
                  </p>
                ) : null}

                <div
                  className={cn(
                    "mt-3.5 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch gap-2",
                    isMonthly && "lg:mt-3",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => goToAnchor(-1)}
                    aria-label={`${period === "daily" ? "Día" : period === "weekly" ? "Semana" : "Mes"} anterior`}
                    className="btn-ghost min-h-11 justify-center gap-1.5 px-2.5 text-[11.5px]"
                  >
                    <ChevronLeft className="size-4 shrink-0" strokeWidth={1.9} aria-hidden="true" />
                    Anterior
                  </button>
                  <button
                    type="button"
                    onClick={goToMiddleAnchor}
                    disabled={isOnMiddleAnchor}
                    title={
                      middleLabel === "Último con datos"
                        ? "El período actual no tiene operaciones: ir al último período con datos"
                        : "Ir al período actual"
                    }
                    className={cn(
                      "inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-xl border px-3.5",
                      "text-[11.5px] font-bold tracking-[-0.01em] transition-colors duration-150",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                      isOnMiddleAnchor
                        ? "cursor-default border-mint/20 bg-mint/[0.08] text-mint"
                        : "border-mint/30 bg-mint/[0.05] text-mint hover:bg-mint/[0.11]",
                    )}
                  >
                    {middleLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => goToAnchor(1)}
                    disabled={!canGoNext}
                    aria-label={`${period === "daily" ? "Día" : period === "weekly" ? "Semana" : "Mes"} siguiente`}
                    className="btn-ghost min-h-11 justify-center gap-1.5 px-2.5 text-[11.5px] disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    Siguiente
                    <ChevronRight className="size-4 shrink-0" strokeWidth={1.9} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {!isConsolidated ? (
                <div
                  className={cn(
                    "mt-5 border-t border-line pt-4",
                    isMonthly && "lg:mt-4 lg:pt-3",
                  )}
                >
                  <div className="flex items-center justify-between gap-3">
                    <p className="font-mono text-[9px] font-medium uppercase tracking-[0.15em] text-dim">
                      Resultados principales
                    </p>
                    <span className="rounded-full border border-line px-2 py-1 font-mono text-[8px] uppercase tracking-[0.12em] text-dim">
                      {report.currency}
                    </span>
                  </div>
                  <div
                    role="group"
                    aria-label="Formato de los resultados principales"
                    className="mt-2 grid grid-cols-3 gap-1.5 rounded-[16px] border border-line bg-inset p-1.5"
                  >
                    {DISPLAY_MODES.map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        aria-pressed={displayMode === mode.id}
                        title={mode.title}
                        onClick={() => setDisplayMode(mode.id)}
                        className={cn(
                          "min-h-11 rounded-xl border px-2 py-2 text-[12px] font-bold tracking-[-0.01em] transition-colors duration-150",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                          displayMode === mode.id
                            ? "border-mint/25 bg-mint/[0.1] text-mint"
                            : "border-transparent text-mist hover:bg-veil hover:text-ink",
                        )}
                      >
                        {mode.id === "USD"
                          ? `${report.currency} (${reportCurrencySymbol(report.currency)})`
                          : mode.label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-[10.5px] leading-relaxed text-dim">
                    {period === "monthly"
                      ? "El informe mensual muestra siempre el PnL en R, USD y COP (cuando la conversión está activa). El selector destaca la moneda principal."
                      : "El hero y el desglose cambian de moneda. Los KPIs de ganancias y pérdidas y el balance del pie siempre se expresan en R."}
                  </p>
                </div>
              ) : (
                <div className="mt-5 rounded-2xl border border-mint/20 bg-mint/[0.05] px-3.5 py-3.5">
                  <p className="font-mono text-[9px] font-medium uppercase tracking-[0.14em] text-dim">
                    Métrica exclusiva
                  </p>
                  <p className="mt-1.5 font-mono text-[22px] font-semibold leading-none tracking-[-0.04em] text-mint">
                    R
                  </p>
                  <p className="mt-2 text-[10.5px] leading-relaxed text-mist">
                    El informe consolidado expresa todos los resultados, KPIs y el desglose en
                    múltiplos de R.
                  </p>
                </div>
              )}

              {!isConsolidated ? (
              <div
                className={cn(
                  "mt-5 rounded-2xl border border-line bg-veil-soft px-3.5 py-3.5",
                  isMonthly && "lg:mt-4 lg:px-3 lg:py-3",
                )}
              >
                <div className="flex items-center gap-2">
                  <WalletCards className="size-3.5 text-mint" strokeWidth={1.8} aria-hidden="true" />
                  <p className="font-mono text-[9px] font-medium uppercase tracking-[0.14em] text-dim">
                    Cuenta activa
                  </p>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                  <p className="break-words text-[13px] font-semibold tracking-[-0.015em] text-ink">
                    {reportingPortfolio?.nombre ?? report.accountName}
                  </p>
                  {propFirmSettings?.activa ? (
                    <PropFirmBadge label={propFirmBadgeLabel(propFirmSettings)} />
                  ) : null}
                  {report.axiSelect ? (
                    <AxiSelectBadge label={report.axiSelect.badgeLabel} />
                  ) : null}
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-mist">
                  Riesgo {formatPercent(reportingPortfolio?.riesgo_por_operacion ?? report.riskPerOperation, { fraction: true, decimals: 2 })} por operación ·{" "}
                  {(reportingPortfolio?.interes_compuesto ?? report.compounding) ? "interés compuesto" : "riesgo fijo"} ·{" "}
                  {report.currency}
                </p>
                {report.axiSelect ? (
                  <div className="mt-3 rounded-xl border border-sky/15 bg-sky/[0.045] px-3 py-2.5">
                    <p className="font-mono text-[8.5px] font-semibold uppercase tracking-[0.13em] text-dim">
                      Ganancia Neta Retirable estimada
                    </p>
                    <p
                      className={cn(
                        "mt-1 font-mono text-[17px] font-medium leading-none tracking-[-0.04em] tabular-nums",
                        report.axiSelect.gananciaNetaRetirable > 0
                          ? "text-mint"
                          : "text-ink",
                      )}
                    >
                      {formatReportMoney(
                        report.axiSelect.gananciaNetaRetirable,
                        report.currency,
                      )}
                    </p>
                    {copConversion ? (
                      <p className="mt-1.5 font-mono text-[11px] font-medium leading-none tracking-[-0.02em] tabular-nums text-dim">
                        {formatCopEquivalent(
                          report.axiSelect.gananciaNetaRetirable,
                          copConversion.trm,
                        )}
                      </p>
                    ) : null}
                    <p className="mt-1.5 text-[10px] leading-snug text-dim">
                      {report.axiSelect.esNegativo
                        ? "Período negativo: las pérdidas solo afectan tu cuenta base y lo retirable es $0,00."
                        : `Incluye el multiplicador ${report.axiSelect.multiplicador}x y el Profit Share.`}
                    </p>
                  </div>
                ) : null}
                {report.propFirm ? (
                  <div className="mt-3 rounded-xl border border-gold/20 bg-gold/[0.045] px-3 py-2.5">
                    <p className="font-mono text-[8.5px] font-semibold uppercase tracking-[0.13em] text-dim">
                      Ganancia Neta Retirable · Fondeada
                    </p>
                    <p className="mt-1 font-mono text-[17px] font-medium leading-none tracking-[-0.04em] tabular-nums text-mint">
                      {formatReportMoney(
                        report.propFirm.netWithdrawableUsd,
                        report.currency,
                      )}
                    </p>
                    {copConversion ? (
                      <p className="mt-1.5 font-mono text-[11px] font-medium leading-none tracking-[-0.02em] tabular-nums text-dim">
                        {formatCopEquivalent(
                          report.propFirm.netWithdrawableUsd,
                          copConversion.trm,
                        )}
                      </p>
                    ) : null}
                    <p className="mt-1.5 text-[10px] leading-snug text-dim">
                      {report.propFirm.breached
                        ? `Se superó un límite de drawdown en este ciclo: el quiebre queda latched y no hay retiro estimable. Pago ${propFirmPayoutFrequencyLabel(
                            report.propFirm.payoutFrequency,
                          ).toLowerCase()}.`
                        : report.propFirm.pnlUsd > 0
                          ? `PnL del período ${formatReportMoney(report.propFirm.pnlUsd, report.currency)} sobre un acumulado del ciclo de ${formatReportMoney(report.propFirm.cyclePnlUsd, report.currency)}. Solo la ganancia positiva del ciclo × ${formatPercent(
                              report.propFirm.profitSplit * 100,
                              {
                                decimals:
                                  (report.propFirm.profitSplit * 100) % 1 === 0 ? 0 : 2,
                              },
                            )} Profit Split es retirable. Pago ${propFirmPayoutFrequencyLabel(
                              report.propFirm.payoutFrequency,
                            ).toLowerCase()}.`
                          : `El período no tiene ganancia positiva: la ganancia neta retirable es ${formatReportMoney(0, report.currency)}.${
                              report.propFirm.cycleLossCarryUsd > 0
                                ? ` El ciclo aún arrastra ${formatReportMoney(report.propFirm.cycleLossCarryUsd, report.currency)} de pérdida sin recuperar.`
                                : ""
                            }`}
                    </p>
                  </div>
                ) : null}
                <p className="mt-2 text-[10.5px] leading-relaxed text-dim">
                  La infografía usa las operaciones y los ajustes de riesgo en vivo de esta cuenta.
                  No modifica ni guarda datos en Supabase.
                </p>
                {copConversion ? (
                  <p className="mt-1.5 font-mono text-[9.5px] leading-relaxed text-dim">
                    TRM aplicada: {formatCop(copConversion.trm)} por USD.
                  </p>
                ) : null}
              </div>
              ) : (
                <div
                  className={cn(
                    "mt-5 rounded-2xl border border-line bg-veil-soft px-3.5 py-3.5",
                    isMonthly && "lg:mt-4 lg:px-3 lg:py-3",
                  )}
                >
                  <div className="flex items-center gap-2">
                    <Layers className="size-3.5 text-mint" strokeWidth={1.8} aria-hidden="true" />
                    <p className="font-mono text-[9px] font-medium uppercase tracking-[0.14em] text-dim">
                      Consolidado por sistema
                    </p>
                  </div>
                  <p className="mt-2 break-words text-[13px] font-semibold tracking-[-0.015em] text-ink">
                    {selectedSystem ? reportSystemLabel(selectedSystem) : report.accountName}
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-mist">
                    {report.breakdown.length} activos / sesiones configurados ·{" "}
                    {report.summary.totalTrades} trades reales en el período
                  </p>
                  <p className="mt-2 text-[10.5px] leading-relaxed text-dim">
                    Toma todas las operaciones reales de la Bitácora Maestra pertenecientes a
                    este sistema. No aplica filtros ni fechas de inicio de cuentas individuales
                    y no modifica ni guarda datos en Supabase.
                  </p>
                </div>
              )}
            </div>
          </section>

          {/* Lienzo y descarga */}
          <div
            data-report-preview
            className={cn(
              "mx-auto w-full",
              isMonthly
                ? "max-w-[980px] lg:max-w-none"
                : "max-w-[450px]",
            )}
          >
            <ReportPreviewBoundary
              resetKey={`${report.scope}:${report.period}:${report.anchorDate}:${effectiveDisplayMode}:${selectedSystem?.id ?? ""}`}
            >
              <ReportInfographicCanvas
                key={`${report.scope}:${report.period}:${selectedSystem?.id ?? ""}`}
                report={report}
                displayMode={effectiveDisplayMode}
              />
            </ReportPreviewBoundary>
          </div>
          </div>
        </>
      )}
    </div>
  );
}
