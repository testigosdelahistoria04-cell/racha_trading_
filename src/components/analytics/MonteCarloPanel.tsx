"use client";

import {
  Dices,
  History,
  Info,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Target,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { useMemo, useState } from "react";
import { MonteCarloFanChart } from "@/components/analytics/MonteCarloFanChart";
import { cn, formatCurrency, formatNumber, formatPercent, formatR } from "@/lib/format";
import {
  MONTE_CARLO_DEFAULT_SEED,
  MONTE_CARLO_HORIZONS,
  MONTE_CARLO_SIMULATIONS,
  runMonteCarlo,
  type AnalyticsPortfolio,
  type AnalyticsTrade,
  type MonteCarloHorizon,
  type MonteCarloMode,
  type MonteCarloResult,
  type MonteCarloScenario,
  type SimulationAsset,
  type TradingAnalytics,
} from "@/lib/tradingAnalytics";

function numberToInput(value: number | null | undefined, fallback: number): string {
  const safe =
    value !== null && value !== undefined && Number.isFinite(value) ? value : fallback;
  return String(Math.round(safe * 100) / 100);
}

/** Acepta coma o punto decimal. Devuelve NaN si el texto no es un número. */
function parseDecimalInput(value: string): number {
  const normalized = value.trim().replace(",", ".");
  if (normalized === "") return Number.NaN;
  return Number(normalized);
}

function signedPercent(value: number): string {
  const sign = value > 0 ? "+" : value < 0 ? "\u2212" : "";
  return `${sign}${formatNumber(Math.abs(value), 1)} %`;
}

type SegmentedOption<T extends string | number> = {
  value: T;
  label: string;
};

function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex max-w-full flex-wrap rounded-xl border border-line bg-inset p-1"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "min-h-8 cursor-pointer rounded-lg px-3 font-mono text-[10px] font-semibold tracking-[0.02em] transition-colors duration-150",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
              active ? "bg-mint/[0.12] text-mint" : "text-dim hover:text-ink",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function FieldLabel({ htmlFor, children }: { htmlFor?: string; children: React.ReactNode }) {
  return (
    <label
      htmlFor={htmlFor}
      className="block text-[10px] font-medium uppercase tracking-[0.09em] text-dim"
    >
      {children}
    </label>
  );
}

function ProbabilityCard({
  kind,
  result,
  currency,
}: {
  kind: "target" | "ruin";
  result: MonteCarloResult;
  currency: string;
}) {
  const isTarget = kind === "target";
  const value = isTarget ? result.probabilityTargetPct : result.probabilityRuinPct;
  const count = isTarget ? result.counts.target : result.counts.ruin;
  const width = Math.max(0, Math.min(100, value));

  return (
    <article
      className={cn(
        "surface-card relative overflow-hidden p-5 sm:p-6",
        isTarget ? "border-mint/20" : "border-coral/20",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={cn("eyebrow", isTarget ? "text-mint" : "text-coral")}>
            {isTarget ? "Evento favorable" : "Riesgo de varianza"}
          </p>
          <h3 className="mt-2 text-[17px] font-semibold leading-snug tracking-[-0.025em] text-ink sm:text-[19px]">
            {isTarget
              ? "Alcanzar la meta antes de tocar el límite"
              : result.hasDrawdownLimit
                ? "Tocar el límite de drawdown antes de la meta"
                : "Quedarte sin equity (ruina) antes de la meta"}
          </h3>
        </div>
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-[13px] border",
            isTarget
              ? "border-mint/15 bg-mint/[0.05] text-mint"
              : "border-coral/15 bg-coral/[0.05] text-coral",
          )}
        >
          {isTarget ? (
            <Target className="size-[18px]" strokeWidth={1.8} aria-hidden="true" />
          ) : (
            <ShieldAlert className="size-[18px]" strokeWidth={1.8} aria-hidden="true" />
          )}
        </span>
      </div>

      <p
        className={cn(
          "mt-4 font-mono text-[2.4rem] font-medium leading-none tracking-[-0.06em] tabular-nums sm:text-[2.7rem]",
          isTarget ? "text-mint" : "text-coral",
        )}
      >
        {formatPercent(value, { decimals: 1 })}
      </p>

      <p className="mt-2.5 text-[11.5px] leading-relaxed text-mist">
        {isTarget
          ? `Meta +${formatNumber(result.targetReturnPct, 2)} % (${formatCurrency(result.targetEquityUsd, currency)}) en ${result.horizon} operaciones, antes del límite.`
          : result.hasDrawdownLimit && result.drawdownLimitPct !== null
            ? `Límite ${formatNumber(result.drawdownLimitPct, result.drawdownLimitPct % 1 === 0 ? 0 : 2)} % ${result.drawdownType === "trailing" ? "trailing (desde el máximo)" : "estático (desde capital base)"}.`
            : "Sin límite total configurado en la cuenta: la ruina se mide como equity ≤ 0."}
      </p>

      <div
        className="mt-4 h-1.5 overflow-hidden rounded-full bg-veil-strong"
        role="progressbar"
        aria-label={isTarget ? "Probabilidad de alcanzar la meta" : "Probabilidad de ruina o violación de drawdown"}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(width)}
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-500",
            isTarget ? "bg-mint" : "bg-coral",
          )}
          style={{ width: `${width}%` }}
        />
      </div>
      <p className="mt-2 font-mono text-[10px] text-faint">
        {count} de {formatNumber(result.simulations, 0)} simulaciones
      </p>
    </article>
  );
}

function ScenarioCard({
  scenario,
  currency,
  limitPct,
}: {
  scenario: MonteCarloScenario;
  currency: string;
  limitPct: number | null;
}) {
  const isConservative = scenario.key === "conservative";
  const isOptimistic = scenario.key === "optimistic";
  const tone = isConservative ? "text-coral" : isOptimistic ? "text-mint" : "text-ink";
  const cushionPp = limitPct === null ? null : limitPct - scenario.maxDrawdownPct;

  return (
    <article className="surface-inset flex h-full flex-col p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="eyebrow text-faint">{scenario.label}</p>
        <span className="rounded-full border border-line bg-veil px-2 py-0.5 font-mono text-[8.5px] font-medium uppercase tracking-[0.08em] text-dim">
          Capital P{scenario.capitalPercentile} · DD P{scenario.drawdownPercentile}
        </span>
      </div>

      <p
        className={cn(
          "mt-3.5 font-mono text-[1.6rem] font-medium leading-none tracking-[-0.05em] tabular-nums sm:text-[1.75rem]",
          tone,
        )}
      >
        {formatCurrency(scenario.finalEquityUsd, currency)}
      </p>
      <p className="mt-1.5 text-[10.5px] text-dim">
        Retorno{" "}
        <span className={cn("font-mono font-medium", scenario.returnPct >= 0 ? "text-mint" : "text-coral")}>
          {signedPercent(scenario.returnPct)}
        </span>{" "}
        sobre capital base
      </p>

      <div className="mt-auto grid grid-cols-2 gap-3 border-t border-line pt-3.5">
        <div>
          <p className="text-[9.5px] font-medium uppercase tracking-[0.08em] text-dim">
            Colchón vs. límite
          </p>
          <p
            className={cn(
              "mt-1 font-mono text-[12px] font-medium tabular-nums",
              cushionPp === null
                ? "text-dim"
                : cushionPp < 0
                  ? "text-coral"
                  : "text-ink",
            )}
          >
            {cushionPp === null
              ? "—"
              : cushionPp < 0
                ? `−${formatNumber(Math.abs(cushionPp), 1)} pp`
                : `${formatNumber(cushionPp, 1)} pp`}
          </p>
          <p className="mt-0.5 text-[9px] text-faint">
            {limitPct === null
              ? "sin límite total"
              : `límite ${formatNumber(limitPct, limitPct % 1 === 0 ? 0 : 2)} %`}
          </p>
        </div>
        <div>
          <p className="text-[9.5px] font-medium uppercase tracking-[0.08em] text-dim">
            Drawdown máx.
          </p>
          <p className="mt-1 font-mono text-[12px] font-medium text-ink tabular-nums">
            {formatPercent(scenario.maxDrawdownPct, { decimals: 2 })}
          </p>
          <p className="mt-0.5 text-[9px] text-faint">
            percentil {scenario.drawdownPercentile}
          </p>
        </div>
      </div>
    </article>
  );
}

export type MonteCarloPanelProps = {
  analytics: TradingAnalytics;
  /** Operaciones de la cuenta activa (incluye los pares pausados que informa el motor). */
  trades: readonly AnalyticsTrade[];
  portfolio: AnalyticsPortfolio;
  assets: readonly SimulationAsset[];
};

/**
 * Tercera sub-pestaña de /analitica. Ejecuta el Montecarlo puro con las
 * operaciones reales de la cuenta activa o con parámetros manuales, y muestra
 * probabilidades de meta/ruina, escenarios P5/P50/P95 y el abanico de capital.
 */
export function MonteCarloPanel({
  analytics,
  trades,
  portfolio,
  assets,
}: MonteCarloPanelProps) {
  const [mode, setMode] = useState<MonteCarloMode>("historical");
  const [horizon, setHorizon] = useState<MonteCarloHorizon>(100);
  const [targetInput, setTargetInput] = useState("10");
  const [manualWinInput, setManualWinInput] = useState(() =>
    numberToInput(analytics.edge.winRatePct, 50),
  );
  const [manualPayoffInput, setManualPayoffInput] = useState(() =>
    numberToInput(analytics.edge.payoffReal, 2),
  );
  const [seed, setSeed] = useState<number>(MONTE_CARLO_DEFAULT_SEED);

  const targetPct = parseDecimalInput(targetInput);
  const targetValid = Number.isFinite(targetPct) && targetPct > 0 && targetPct <= 100000;

  const manualWin = parseDecimalInput(manualWinInput);
  const manualPayoff = parseDecimalInput(manualPayoffInput);
  const manualValid =
    Number.isFinite(manualWin) &&
    manualWin >= 0 &&
    manualWin <= 100 &&
    Number.isFinite(manualPayoff) &&
    manualPayoff > 0;

  const hasHistoricalSample = analytics.edge.totalOps > 0;

  const result = useMemo<MonteCarloResult | null>(() => {
    if (!targetValid) return null;
    if (mode === "manual" && !manualValid) return null;
    if (mode === "historical" && !hasHistoricalSample) return null;

    return runMonteCarlo({
      trades,
      portfolio,
      assets,
      horizon,
      targetReturnPct: targetPct,
      mode,
      manual: mode === "manual" ? { winRatePct: manualWin, payoff: manualPayoff } : null,
      simulations: MONTE_CARLO_SIMULATIONS,
      seed,
    });
  }, [
    assets,
    hasHistoricalSample,
    horizon,
    manualPayoff,
    manualValid,
    manualWin,
    mode,
    portfolio,
    seed,
    targetPct,
    targetValid,
    trades,
  ]);

  const currency = result?.currency ?? portfolio.moneda ?? "USD";
  const horizonOptions: readonly SegmentedOption<MonteCarloHorizon>[] = MONTE_CARLO_HORIZONS.map(
    (value) => ({ value, label: String(value) }),
  );

  const suggestionWin = numberToInput(analytics.edge.winRatePct, 50);
  const suggestionPayoff = numberToInput(analytics.edge.payoffReal, 2);

  function applyHistoricalSuggestion() {
    setManualWinInput(suggestionWin);
    setManualPayoffInput(suggestionPayoff);
  }

  let emptyMessage: string | null = null;
  if (!targetValid) {
    emptyMessage = "Escribe una meta de ganancia mayor que 0 % para proyectar la cuenta.";
  } else if (mode === "manual" && !manualValid) {
    emptyMessage =
      "Revisa los parámetros manuales: el % de acierto debe estar entre 0 y 100 y el payoff debe ser mayor que 0.";
  } else if (mode === "historical" && !hasHistoricalSample) {
    emptyMessage =
      "Esta cuenta aún no tiene operaciones reales en pares activos. Activa «Parámetros manuales» para simular con tu hipótesis de acierto y payoff.";
  } else if (!result) {
    emptyMessage =
      "No se pudo simular con la configuración actual de la cuenta. Revisa capital base, riesgo y que exista al menos una operación o parámetros manuales válidos.";
  }

  return (
    <section className="mt-2" aria-labelledby="montecarlo-title">
      <div>
        <p className="eyebrow flex items-center gap-2.5 text-mint">
          <span className="h-px w-5 bg-mint/45" aria-hidden="true" />
          Varianza y riesgo de ruina
        </p>
        <h2
          id="montecarlo-title"
          className="mt-2.5 text-[24px] font-semibold leading-tight tracking-[-0.045em] text-ink sm:text-[28px]"
        >
          Montecarlo: ¿meta o ruina?
        </h2>
        <p className="mt-1.5 max-w-3xl text-[13px] leading-relaxed text-mist">
          {formatNumber(MONTE_CARLO_SIMULATIONS, 0)} futuros posibles para tu cuenta activa. Cada
          simulación encadena operaciones muestreadas de tu historial real (o de tu hipótesis
          manual) con tu capital base, riesgo, interés compuesto y límite de drawdown máximo.
          Calculado en tu dispositivo, sin tocar Supabase.
        </p>
      </div>

      {/* Configuración */}
      <div className="surface-card mt-4 overflow-hidden">
        <div className="hairline-top" aria-hidden="true" />
        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="eyebrow text-mint">Configuración</p>
              <h3 className="mt-1.5 text-[18px] font-semibold tracking-[-0.03em] text-ink">
                Diseña el escenario
              </h3>
            </div>
            <span className="inline-flex items-center gap-2 rounded-full border border-line bg-veil px-2.5 py-1 font-mono text-[9px] font-medium uppercase tracking-[0.1em] text-dim">
              <Dices className="size-3.5 text-mint" aria-hidden="true" />
              Semilla {seed}
            </span>
          </div>

          <div className="mt-5 grid gap-x-6 gap-y-5 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-5">
              <p className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
                Fuente de los resultados
              </p>
              <div className="mt-2">
                <Segmented<MonteCarloMode>
                  label="Fuente de los resultados del Montecarlo"
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: "historical", label: "Historial real" },
                    { value: "manual", label: "Parámetros manuales" },
                  ]}
                />
              </div>
              <p className="mt-2 text-[10.5px] leading-relaxed text-dim">
                {mode === "historical"
                  ? `Bootstrap con reemplazo sobre ${analytics.edge.totalOps} ${analytics.edge.totalOps === 1 ? "operación real incluida" : "operaciones reales incluidas"}: conserva ceros, colas y distribución empírica.`
                  : "Bernoulli: cada operación gana +payoff R con probabilidad p y pierde −1R. Útil cuando aún hay pocas operaciones o para estresar hipótesis."}
              </p>
            </div>

            <div className="min-w-0 lg:col-span-3">
              <p className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
                Horizonte
              </p>
              <div className="mt-2">
                <Segmented<MonteCarloHorizon>
                  label="Número de operaciones futuras a simular"
                  value={horizon}
                  onChange={setHorizon}
                  options={horizonOptions}
                />
              </div>
              <p className="mt-2 text-[10.5px] leading-relaxed text-dim">
                operaciones futuras por simulación.
              </p>
            </div>

            <div className="min-w-0 lg:col-span-2">
              <FieldLabel htmlFor="montecarlo-target">Meta de ganancia</FieldLabel>
              <div className="relative mt-2">
                <input
                  id="montecarlo-target"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={targetInput}
                  onChange={(event) => setTargetInput(event.target.value)}
                  aria-invalid={!targetValid}
                  aria-describedby="montecarlo-target-hint"
                  className="field h-11 min-h-11 w-full px-3 pr-7 text-right font-mono text-[13px] font-medium tabular-nums"
                />
                <span
                  className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[12px] text-dim"
                  aria-hidden="true"
                >
                  %
                </span>
              </div>
              <p id="montecarlo-target-hint" className="mt-2 text-[10.5px] leading-relaxed text-dim">
                {targetValid
                  ? `Equivale a ${formatCurrency(portfolio.capital_base * (1 + targetPct / 100), portfolio.moneda || "USD")}.`
                  : "Debe ser mayor que 0 %."}
              </p>
            </div>

            <div className="flex min-w-0 items-end lg:col-span-2">
              <button
                type="button"
                onClick={() => setSeed((current) => (current >= 4294967295 ? 1 : current + 1))}
                title="Genera otro remuestreo aleatorio manteniendo tus parámetros"
                className="btn-primary h-11 min-h-11 w-full px-3 text-[12px]"
              >
                <RotateCcw className="size-4" strokeWidth={2} aria-hidden="true" />
                Recalcular
              </button>
            </div>
          </div>

          {mode === "manual" ? (
            <div className="mt-5 rounded-2xl border border-gold/20 bg-gold/[0.045] p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-[9px] border border-gold/20 bg-gold/[0.06] text-gold">
                    <SlidersHorizontal className="size-3.5" strokeWidth={1.9} aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-[12px] font-semibold text-ink">Parámetros manuales activos</p>
                    <p className="mt-0.5 text-[10.5px] leading-relaxed text-dim">
                      Cada acierto suma +payoff R y cada fallo resta 1R. No se usa tu historial.
                    </p>
                  </div>
                </div>
                {analytics.edge.winRatePct !== null || analytics.edge.payoffReal !== null ? (
                  <button
                    type="button"
                    onClick={applyHistoricalSuggestion}
                    className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-veil px-3 text-[10px] font-semibold text-mist transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
                  >
                    <History className="size-3.5" strokeWidth={1.9} aria-hidden="true" />
                    Usar referencia de mi historial
                  </button>
                ) : null}
              </div>

              <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end">
                <div className="w-full sm:w-36">
                  <FieldLabel htmlFor="montecarlo-winrate">% de acierto</FieldLabel>
                  <div className="relative mt-2">
                    <input
                      id="montecarlo-winrate"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={manualWinInput}
                      onChange={(event) => setManualWinInput(event.target.value)}
                      aria-invalid={!manualValid}
                      className="field h-11 min-h-11 w-full px-3 pr-7 text-right font-mono text-[13px] font-medium tabular-nums"
                    />
                    <span
                      className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[12px] text-dim"
                      aria-hidden="true"
                    >
                      %
                    </span>
                  </div>
                </div>

                <div className="w-full sm:w-36">
                  <FieldLabel htmlFor="montecarlo-payoff">Payoff (R)</FieldLabel>
                  <div className="relative mt-2">
                    <input
                      id="montecarlo-payoff"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={manualPayoffInput}
                      onChange={(event) => setManualPayoffInput(event.target.value)}
                      aria-invalid={!manualValid}
                      className="field h-11 min-h-11 w-full px-3 pr-8 text-right font-mono text-[13px] font-medium tabular-nums"
                    />
                    <span
                      className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[12px] text-dim"
                      aria-hidden="true"
                    >
                      R
                    </span>
                  </div>
                </div>

                <div className="min-w-0 flex-1 text-[10.5px] leading-relaxed text-dim">
                  {manualValid ? (
                    <>
                      Acierto <span className="font-mono text-mist">{formatNumber(manualWin, 2)} %</span>{" "}
                      · payoff <span className="font-mono text-mist">{formatNumber(manualPayoff, 2)}</span>{" "}
                      · expectativa{" "}
                      <span className="font-mono text-mist">
                        {formatR((manualWin / 100) * manualPayoff - (1 - manualWin / 100))}
                      </span>{" "}
                      por operación.
                    </>
                  ) : (
                    <span className="text-coral">
                      % de acierto entre 0 y 100 · payoff mayor que 0.
                    </span>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[10.5px] text-dim">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-mint" aria-hidden="true" />
                Muestra real: {analytics.edge.totalOps}{" "}
                {analytics.edge.totalOps === 1 ? "operación" : "operaciones"}
              </span>
              <span>
                Acierto{" "}
                <span className="font-mono text-mist">
                  {analytics.edge.winRatePct === null
                    ? "—"
                    : formatPercent(analytics.edge.winRatePct, { decimals: 1 })}
                </span>
              </span>
              <span>
                Payoff{" "}
                <span className="font-mono text-mist">
                  {analytics.edge.payoffReal === null
                    ? "—"
                    : `${formatNumber(analytics.edge.payoffReal, 2)}×`}
                </span>
              </span>
              <span>
                Expectativa{" "}
                <span className="font-mono text-mist">
                  {analytics.edge.expectancyR === null ? "—" : formatR(analytics.edge.expectancyR)}
                </span>
              </span>
            </div>
          )}
        </div>
      </div>

      {emptyMessage || !result ? (
        <div className="surface-card mt-4 flex items-start gap-3 p-5 sm:p-6">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-gold/20 bg-gold/[0.05] text-gold">
            <Info className="size-4" strokeWidth={1.8} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-ink">Aún no hay proyección</p>
            <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-mist">
              {emptyMessage ?? "Completa la configuración para ejecutar el Montecarlo."}
            </p>
            {mode === "historical" && !hasHistoricalSample ? (
              <button
                type="button"
                onClick={() => setMode("manual")}
                className="btn-primary mt-4 min-h-10 px-4 text-[12px]"
              >
                <SlidersHorizontal className="size-4" strokeWidth={1.9} aria-hidden="true" />
                Activar Parámetros manuales
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <>
          <div className="mt-4 grid items-stretch gap-4 lg:grid-cols-2 xl:gap-5">
            <ProbabilityCard kind="target" result={result} currency={currency} />
            <ProbabilityCard kind="ruin" result={result} currency={currency} />
          </div>

          <p className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-[10.5px] leading-relaxed text-dim">
            <span className="inline-flex items-center gap-1.5">
              <TrendingUp className="size-3.5 text-mint" aria-hidden="true" />
              Meta primero: {formatPercent(result.probabilityTargetPct, { decimals: 1 })}
            </span>
            <span className="text-faint" aria-hidden="true">
              ·
            </span>
            <span className="inline-flex items-center gap-1.5">
              <TrendingDown className="size-3.5 text-coral" aria-hidden="true" />
              Límite primero: {formatPercent(result.probabilityRuinPct, { decimals: 1 })}
            </span>
            <span className="text-faint" aria-hidden="true">
              ·
            </span>
            <span>
              Sin resolver al cabo de {result.horizon} operaciones:{" "}
              <span className="font-mono text-mist">
                {formatPercent(result.probabilityUnresolvedPct, { decimals: 1 })}
              </span>
            </span>
            <span className="text-faint" aria-hidden="true">
              ·
            </span>
            <span>Los tres eventos son excluyentes y suman 100 %.</span>
          </p>

          <div className="mt-4 grid items-stretch gap-3 sm:grid-cols-3">
            {[result.scenarios.conservative, result.scenarios.median, result.scenarios.optimistic].map(
              (scenario) => (
                <ScenarioCard
                  key={scenario.key}
                  scenario={scenario}
                  currency={currency}
                  limitPct={result.drawdownLimitPct}
                />
              ),
            )}
          </div>
          <p className="mt-2 px-1 text-[10px] leading-relaxed text-dim">
            El conservador empareja el capital final P5 con el drawdown máximo P95; el optimista,
            P95 con P5; el mediano, P50 con P50. El drawdown máximo usa la definición de la cuenta:{" "}
            {result.drawdownType === "trailing"
              ? "caída desde el máximo equity alcanzado (trailing)."
              : "caída desde el capital base (estático)."}{" "}
            «Colchón vs. límite» es la distancia en puntos porcentuales entre ese drawdown y el
            límite total de la cuenta.
          </p>

          <div className="surface-card mt-4 overflow-hidden p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="eyebrow text-mint">Abanico de proyección</p>
                <h3
                  id="montecarlo-fan-title"
                  className="mt-2 text-[19px] font-semibold tracking-[-0.03em] text-ink"
                >
                  Dónde puede terminar tu capital
                </h3>
                <p className="mt-1.5 max-w-2xl text-[12px] leading-relaxed text-mist">
                  Percentiles del capital en cada paso, de la operación 0 a la {result.horizon}.
                  La línea roja punteada marca el nivel de equity que viola el drawdown máximo.
                </p>
              </div>
              <span className="shrink-0 rounded-xl border border-line bg-veil px-3 py-1.5 font-mono text-[10px] text-mist tabular-nums">
                {formatNumber(result.simulations, 0)} simulaciones
              </span>
            </div>
            <div className="mt-4">
              <MonteCarloFanChart result={result} />
            </div>
          </div>

          <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-line bg-veil-soft px-4 py-3.5 text-[10.5px] leading-[1.7] text-dim">
            <Info className="mt-0.5 size-3.5 shrink-0 text-faint" aria-hidden="true" />
            <p>
              Cada simulación arranca en{" "}
              <span className="font-mono text-mist">
                {formatCurrency(result.capitalBase, currency)}
              </span>{" "}
              y recorre {result.horizon} operaciones.{" "}
              {result.mode === "historical"
                ? `Cada R se muestrea con reemplazo de las ${result.tradesUsed} operaciones reales incluidas.`
                : `Cada operación gana +${formatNumber(result.payoff ?? 0, 2)}R con probabilidad ${formatNumber(result.winRatePct, 2)} % y pierde −1R en caso contrario.`}{" "}
              1R ={" "}
              {result.compounding
                ? "equity × riesgo"
                : "capital_base × riesgo"}{" "}
              ({formatPercent(result.riskPerOperation, { fraction: true, decimals: 2 })}). El límite
              total se comprueba tras cada operación con la definición{" "}
              {result.drawdownType === "trailing" ? "trailing" : "estática"} de la cuenta; el límite
              diario no se simula porque el horizonte son operaciones, no jornadas. Misma semilla ={" "}
              mismo resultado. Los resultados son escenarios, no una predicción ni una garantía.
            </p>
          </div>
        </>
      )}
    </section>
  );
}
