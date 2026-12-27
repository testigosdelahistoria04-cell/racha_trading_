"use client";

import {
  Check,
  ChevronDown,
  CircleDashed,
  Info,
  Landmark,
  LoaderCircle,
  Save,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  PropFirmConfigurator,
  type PropFirmAssetChoice,
  type PropFirmDateRange,
  type PropFirmSystemChoice,
} from "@/components/funding/PropFirmConfigurator";
import { PropFirmResults } from "@/components/funding/PropFirmResults";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { PageHeader } from "@/components/ui/PageHeader";
import { cn, formatCurrency, formatRR } from "@/lib/format";
import { sortSystemAssets, sortSystems } from "@/lib/portfolio/selection";
import {
  formatAssetSessionLabel,
  shouldShowSessionLabel,
} from "@/lib/portfolio/session";
import {
  DEFAULT_PROP_FIRM_CONFIG,
  PROP_FIRM_PRESETS,
  applyPropFirmPreset,
  comparePropFirmRisk,
  filterPropFirmTrades,
  propFirmOperatingDates,
  simulatePropFirm,
  validatePropFirmConfig,
  type PropFirmConfig,
  type PropFirmConfigIssue,
  type PropFirmPresetId,
} from "@/lib/propFirmSimulator";
import { buildPropFirmAccountDraft } from "@/lib/propFirmAccount";
import type { System, SystemAsset, Trade } from "@/types/trading";

/* -------------------------------------------------------------------------- */
/*  Derivaciones puras sobre el workspace                                     */
/* -------------------------------------------------------------------------- */

function dateRangeOf(trades: readonly Trade[]): PropFirmDateRange | null {
  let first: string | null = null;
  let last: string | null = null;
  for (const trade of trades) {
    const date = trade.fecha_operativa.slice(0, 10);
    if (first === null || date < first) first = date;
    if (last === null || date > last) last = date;
  }
  return first !== null && last !== null ? { first, last } : null;
}

function buildInitialConfig(
  realTrades: readonly Trade[],
  systems: readonly System[],
  systemAssets: readonly SystemAsset[],
): PropFirmConfig {
  const systemsWithTrades = new Set(realTrades.map((trade) => trade.system_id));
  const available = sortSystems(systems).filter((system) => systemsWithTrades.has(system.id));
  const preferred =
    available.find((system) => Math.abs(Number(system.rr_objetivo) - 0.5) < 1e-9) ??
    available.find((system) => Math.abs(Number(system.rr_objetivo) - 0.75) < 1e-9) ??
    available[0];
  if (!preferred) return DEFAULT_PROP_FIRM_CONFIG;

  const systemTrades = realTrades.filter((trade) => trade.system_id === preferred.id);
  const tradedAssetIds = new Set(systemTrades.map((trade) => trade.system_asset_id));
  const configured = systemAssets.filter((item) => item.system_id === preferred.id);
  const withTrades = configured.filter((item) => tradedAssetIds.has(item.id)).map((item) => item.id);
  const allIds = configured.map((item) => item.id);
  const range = dateRangeOf(systemTrades);

  return {
    ...DEFAULT_PROP_FIRM_CONFIG,
    systemId: preferred.id,
    systemAssetIds: withTrades.length > 0 ? withTrades : allIds,
    startDate: range?.first ?? null,
  };
}

/* -------------------------------------------------------------------------- */
/*  Página                                                                    */
/* -------------------------------------------------------------------------- */

export function PropFirmPageView() {
  const { trades, systems, systemAssets } = useWorkspace();
  const realTrades = useMemo(() => trades.filter((trade) => !trade.es_demo), [trades]);
  const hasSimulatableData = useMemo(
    () =>
      systems.some((system) => realTrades.some((trade) => trade.system_id === system.id)),
    [systems, realTrades],
  );

  return (
    <div className="pb-1">
      <PageHeader
        eyebrow="Cuentas de Fondeo CFDs"
        title={
          <>
            Tu challenge, <span className="text-mint">con tus propios trades.</span>
          </>
        }
        description="Configura las reglas como las de tu prop firm y rebobina tu Bitácora real, trade a trade: en cuántos días operativos pasarías las fases y cuánto cobrarías ya fondeado. Solo trades reales; la demo nunca entra."
        meta={
          <div className="flex max-w-xl items-start gap-2.5 rounded-2xl border border-mint/20 bg-mint/[0.055] px-3.5 py-2.5">
            <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border border-mint/25 bg-mint/[0.08] text-mint">
              <Landmark className="size-3" strokeWidth={1.9} aria-hidden="true" />
            </span>
            <p className="text-[11.5px] leading-relaxed text-mist">
              <span className="font-semibold text-ink">Simulador Independiente</span>
              {" · Usa tus trades reales de la Bitácora Maestra (no afecta ni depende de la cuenta activa)."}
            </p>
          </div>
        }
      />

      {hasSimulatableData ? (
        <PropFirmWorkbench
          realTrades={realTrades}
          systems={systems}
          systemAssets={systemAssets}
        />
      ) : (
        <FundingEmptyState realTradeCount={realTrades.length} />
      )}
    </div>
  );
}

function FundingEmptyState({ realTradeCount }: { realTradeCount: number }) {
  return (
    <section
      className="surface-card rise-late mt-7 overflow-hidden"
      aria-labelledby="fondeo-empty-title"
    >
      <div className="hairline-top" aria-hidden="true" />
      <div className="flex flex-col items-start gap-4 p-6 sm:p-8">
        <span className="flex size-12 items-center justify-center rounded-2xl border border-mint/15 bg-mint/[0.05] text-mint">
          <Landmark className="size-5" strokeWidth={1.7} aria-hidden="true" />
        </span>
        <div>
          <p className="eyebrow text-mint">Sin datos para simular</p>
          <h2
            id="fondeo-empty-title"
            className="mt-2.5 text-[22px] font-semibold tracking-[-0.035em] text-ink"
          >
            {realTradeCount > 0
              ? "Tus trades reales no tienen un sistema reconocible"
              : "Todavía no hay trades reales en tu Bitácora"}
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-mist">
            {realTradeCount > 0
              ? "Revisa que el sistema de tus operaciones siga existiendo en la Bitácora Maestra y vuelve a intentarlo."
              : "Este módulo solo usa operaciones reales: los datos demo nunca entran. Registra tus trades en la Bitácora Maestra y aquí podrás rebobinar cualquier sistema R:R y combinación de activos y sesiones."}
          </p>
        </div>
        <Link href="/bitacora" className="btn-ghost px-4">
          Ir a la Bitácora
        </Link>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Workbench: configuración editable + resultados en vivo                    */
/* -------------------------------------------------------------------------- */

function PropFirmWorkbench({
  realTrades,
  systems,
  systemAssets,
}: {
  realTrades: Trade[];
  systems: System[];
  systemAssets: SystemAsset[];
}) {
  const [config, setConfig] = useState<PropFirmConfig>(() =>
    buildInitialConfig(realTrades, systems, systemAssets),
  );
  const { createPortfolio, portfolios } = useWorkspace();
  const [savingAccount, setSavingAccount] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [savedAccountName, setSavedAccountName] = useState<string | null>(null);

  useEffect(() => {
    setAccountError(null);
    setSavedAccountName(null);
  }, [config]);

  const issues = useMemo(() => validatePropFirmConfig(config), [config]);
  const filteredTrades = useMemo(
    () => filterPropFirmTrades(realTrades, config),
    [realTrades, config],
  );
  const simulation = useMemo(
    () => (issues.length === 0 ? simulatePropFirm({ trades: filteredTrades, config }) : null),
    [filteredTrades, config, issues],
  );
  const riskRows = useMemo(
    () =>
      simulation && simulation.outcome !== "sin-datos"
        ? comparePropFirmRisk({
            trades: filteredTrades,
            config,
            // En Directo a Fondeada no existe evaluación: el riesgo de
            // evaluación no cambia el resultado y no hace falta repetirlo.
            ...(config.phases === 0
              ? { evaluationRisks: [config.evaluationRiskPct] }
              : {}),
          })
        : [],
    [filteredTrades, config, simulation],
  );

  const systemChoices = useMemo<PropFirmSystemChoice[]>(() => {
    const counts = new Map<string, number>();
    for (const trade of realTrades) {
      counts.set(trade.system_id, (counts.get(trade.system_id) ?? 0) + 1);
    }
    return sortSystems(systems)
      .filter((system) => (counts.get(system.id) ?? 0) > 0)
      .map((system) => ({ system, tradeCount: counts.get(system.id) ?? 0 }));
  }, [systems, realTrades]);

  const assetChoices = useMemo<PropFirmAssetChoice[]>(() => {
    const counts = new Map<number, number>();
    for (const trade of realTrades) {
      if (trade.system_id !== config.systemId) continue;
      counts.set(trade.system_asset_id, (counts.get(trade.system_asset_id) ?? 0) + 1);
    }
    return sortSystemAssets(
      systemAssets.filter((item) => item.system_id === config.systemId),
    ).map((item) => ({
      systemAsset: item,
      tradeCount: counts.get(item.id) ?? 0,
      label: formatAssetSessionLabel(
        item.asset.simbolo,
        item.sesion,
        shouldShowSessionLabel(item, systemAssets),
      ),
    }));
  }, [systemAssets, realTrades, config.systemId]);

  // Rango disponible de la selección actual (sistema + activos marcados),
  // sin aplicar todavía la fecha de inicio: alimenta los atajos de fecha.
  const availableSelection = useMemo(() => {
    const selectedIds = new Set(config.systemAssetIds);
    const selectedTrades = realTrades.filter(
      (trade) =>
        trade.system_id === config.systemId && selectedIds.has(trade.system_asset_id),
    );
    return {
      range: dateRangeOf(selectedTrades),
      operatingDates: propFirmOperatingDates(selectedTrades),
    };
  }, [realTrades, config.systemId, config.systemAssetIds]);
  const availableRange = availableSelection.range;
  const availableOperatingDates = availableSelection.operatingDates;
  const filteredRange = useMemo(() => dateRangeOf(filteredTrades), [filteredTrades]);

  function patchConfig(changes: Partial<PropFirmConfig>, customRules = false) {
    setConfig((previous) => ({
      ...previous,
      ...changes,
      ...(customRules ? { presetId: "personalizada" as const } : {}),
    }));
  }

  function applyPreset(presetId: PropFirmPresetId) {
    setConfig((previous) => applyPropFirmPreset(previous, presetId));
  }

  async function saveAsRealAccount() {
    if (savingAccount || issues.length > 0) return;
    const system = systems.find((item) => item.id === config.systemId) ?? null;
    if (!system) {
      setAccountError("No se encontró el sistema R:R seleccionado. Recarga la página.");
      return;
    }
    const selectedIds = new Set(config.systemAssetIds);
    const pairs = systemAssets
      .filter((item) => item.system_id === config.systemId && selectedIds.has(item.id))
      .map((item) => ({
        system_id: item.system_id,
        asset_id: item.asset_id,
        system_asset_id: item.id,
      }));
    if (pairs.length === 0) {
      setAccountError("Marca al menos un activo para crear la cuenta real.");
      return;
    }

    setSavingAccount(true);
    setAccountError(null);
    setSavedAccountName(null);
    try {
      // Nombre legible y único (la base valida (user_id, nombre)). Se puede
      // editar después en /cuentas.
      const baseName = `Prop Firm · ${formatRR(system.rr_objetivo)} · ${formatCurrency(
        config.capital,
        "USD",
      )}`.slice(0, 76).trim();
      const existingNames = new Set(portfolios.map((portfolio) => portfolio.nombre));
      let candidate = baseName || "Cuenta de Fondeo CFD";
      let suffix = 2;
      while (existingNames.has(candidate)) {
        const tail = ` (${suffix})`;
        candidate = `${baseName.slice(0, 80 - tail.length).trim()}${tail}`;
        suffix += 1;
      }

      const draft = buildPropFirmAccountDraft(config, candidate);
      const result = await createPortfolio(draft, pairs);
      if (result.error) {
        setAccountError(result.error.message);
        return;
      }
      setSavedAccountName(candidate);
    } catch (caught) {
      console.error("[racha] Error inesperado guardando la cuenta Prop Firm:", caught);
      setAccountError(
        "No pudimos conectar con Supabase. No se guardó la cuenta; inténtalo de nuevo.",
      );
    } finally {
      setSavingAccount(false);
    }
  }

  function selectSystem(systemId: string) {
    setConfig((previous) => {
      const systemTrades = realTrades.filter((trade) => trade.system_id === systemId);
      const tradedAssetIds = new Set(systemTrades.map((trade) => trade.system_asset_id));
      const configured = systemAssets.filter((item) => item.system_id === systemId);
      const withTrades = configured
        .filter((item) => tradedAssetIds.has(item.id))
        .map((item) => item.id);
      const dates = systemTrades.map((trade) => trade.fecha_operativa.slice(0, 10)).sort();
      return {
        ...previous,
        systemId,
        systemAssetIds:
          withTrades.length > 0 ? withTrades : configured.map((item) => item.id),
        startDate: dates[0] ?? null,
      };
    });
  }

  return (
    <>
      <PresetBar activePresetId={config.presetId} onApply={applyPreset} />

      <div className="mt-5 grid items-start gap-5 xl:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
        <PropFirmConfigurator
          config={config}
          issues={issues}
          systemChoices={systemChoices}
          assetChoices={assetChoices}
          selectedTradeCount={filteredTrades.length}
          filteredRange={filteredRange}
          availableRange={availableRange}
          availableOperatingDates={availableOperatingDates}
          onPatch={patchConfig}
          onSelectSystem={selectSystem}
        />

        <div id="fondeo-resultado" className="min-w-0 scroll-mt-24 lg:scroll-mt-8">
          {issues.length > 0 ? (
            <ConfigIssues issues={issues} />
          ) : simulation ? (
            <>
              <SaveAccountPanel
                saving={savingAccount}
                error={accountError}
                savedName={savedAccountName}
                startStageLabel={config.phases === 0 ? "Fondeada" : "Fase 1"}
                onSave={saveAsRealAccount}
              />
              <PropFirmResults config={config} simulation={simulation} riskRows={riskRows} />
            </>
          ) : null}
        </div>
      </div>

      <FundingMethod />
    </>
  );
}

function SaveAccountPanel({
  saving,
  error,
  savedName,
  startStageLabel,
  onSave,
}: {
  saving: boolean;
  error: string | null;
  savedName: string | null;
  startStageLabel: string;
  onSave: () => void | Promise<void>;
}) {
  return (
    <section
      aria-labelledby="fondeo-save-title"
      className="surface-card relative mb-4 overflow-hidden p-4 sm:p-5"
    >
      <div className="hairline-top" aria-hidden="true" />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-[13px] border border-gold/25 bg-gold/[0.07] text-gold">
            <Landmark className="size-[18px]" strokeWidth={1.85} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="eyebrow text-gold">Cuenta real</p>
            <h2
              id="fondeo-save-title"
              className="mt-1 text-[17px] font-semibold tracking-[-0.03em] text-ink"
            >
              ¿Es tu challenge real?
            </h2>
            <p className="mt-1 max-w-2xl text-[11px] leading-relaxed text-mist">
              Guarda esta configuración como una Cuenta de Fondeo CFD en Cuentas: capital,
              activos, riesgo de evaluación, riesgo de fondeada, interés compuesto, DD,
              objetivos, días mínimos, Profit Split, frecuencia, fee y fecha de inicio.
              Arranca en <strong className="font-semibold text-ink">{startStageLabel}</strong>{" "}
              y podrás editar la etapa cuando avances.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void onSave()}
          disabled={saving}
          className="btn-primary min-h-12 w-full shrink-0 cursor-pointer justify-center px-4 text-center text-[12.5px] whitespace-normal sm:w-auto sm:max-w-[250px]"
        >
          {saving ? (
            <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <Save className="size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
          )}
          {saving ? "Guardando cuenta…" : "Guardar configuración como cuenta real"}
        </button>
      </div>

      {error ? (
        <p
          role="alert"
          className="relative mt-3 rounded-2xl border border-coral/20 bg-coral/[0.065] px-3.5 py-2.5 text-[11.5px] leading-relaxed text-coral"
        >
          {error}
        </p>
      ) : null}

      {savedName ? (
        <div
          role="status"
          className="relative mt-3 rounded-2xl border border-mint/20 bg-mint/[0.05] px-3.5 py-3 text-[11.5px] leading-relaxed text-mint"
        >
          <p className="flex items-start gap-2">
            <Check className="mt-0.5 size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
            <span>
              Cuenta «{savedName}» creada y activada. Ya lee tus operaciones reales de la
              Bitácora; revisa su etapa y reglas en Cuentas y su seguimiento en el Panel.
            </span>
          </p>
          <div className="mt-2 flex flex-wrap gap-2 pl-6">
            <Link
              href="/cuentas"
              className="inline-flex min-h-9 items-center rounded-lg border border-mint/25 px-3 font-semibold text-mint transition-colors hover:bg-mint/[0.08]"
            >
              Ir a Cuentas
            </Link>
            <Link
              href="/"
              className="inline-flex min-h-9 items-center rounded-lg border border-mint/25 px-3 font-semibold text-mint transition-colors hover:bg-mint/[0.08]"
            >
              Ver en el Panel
            </Link>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Presets rápidos                                                           */
/* -------------------------------------------------------------------------- */

type PresetChoice = {
  id: PropFirmPresetId;
  name: string;
  targetLabel: string;
  tagline: string;
};

const PRESET_CHOICES: readonly PresetChoice[] = [
  ...PROP_FIRM_PRESETS.map((preset) => ({
    id: preset.id as PropFirmPresetId,
    name: preset.name,
    targetLabel: preset.targetLabel,
    tagline: preset.tagline,
  })),
  {
    id: "personalizada",
    name: "Personalizada",
    targetLabel: "Tú decides",
    tagline: "Edita cualquier regla sin partir de un preset.",
  },
];

function PresetBar({
  activePresetId,
  onApply,
}: {
  activePresetId: PropFirmPresetId;
  onApply: (presetId: PropFirmPresetId) => void;
}) {
  return (
    <section className="mt-6" aria-labelledby="fondeo-presets-title">
      <div>
        <p className="eyebrow text-mint">Presets rápidos</p>
        <h2
          id="fondeo-presets-title"
          className="mt-1 text-[15px] font-semibold tracking-[-0.02em] text-ink"
        >
          Un clic carga reglas típicas; después edita cualquier valor.
        </h2>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 xl:grid-cols-4">
        {PRESET_CHOICES.map((choice) => {
          const active = activePresetId === choice.id;
          return (
            <button
              key={choice.id}
              type="button"
              aria-pressed={active}
              onClick={() => onApply(choice.id)}
              className={cn(
                "flex min-h-[86px] w-full flex-col items-start rounded-[18px] border px-3.5 py-3 text-left",
                "transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                active
                  ? "border-mint/40 bg-mint/[0.075]"
                  : "border-line bg-surface hover:border-line-strong hover:bg-veil",
              )}
            >
              <span className="flex w-full items-center justify-between gap-2">
                <span
                  className={cn(
                    "text-[12.5px] font-semibold leading-tight tracking-[-0.01em]",
                    active ? "text-ink" : "text-mist",
                  )}
                >
                  {choice.name}
                </span>
                {active ? (
                  <Check className="size-3.5 shrink-0 text-mint" strokeWidth={2.4} aria-hidden="true" />
                ) : null}
              </span>
              <span
                className={cn(
                  "mt-1 font-mono text-[10.5px] font-semibold",
                  active ? "text-mint" : "text-dim",
                )}
              >
                {choice.targetLabel}
              </span>
              <span className="mt-1 line-clamp-2 text-[9.5px] leading-snug text-faint">
                {choice.tagline}
              </span>
            </button>
          );
        })}
      </div>

      <p className="mt-2 max-w-4xl text-[10px] leading-relaxed text-faint">
        Presets orientativos: FTMO, FundingPips, The5ers, Alpha Capital y otras cambian
        condiciones por promoción. Ajusta cada valor a las reglas reales de tu cuenta. Al
        aplicar un preset se conservan tu capital, sistema, activos, riesgo, fee y fecha de
        inicio.
      </p>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Configuración inválida                                                    */
/* -------------------------------------------------------------------------- */

function ConfigIssues({ issues }: { issues: readonly PropFirmConfigIssue[] }) {
  return (
    <section
      role="alert"
      className="surface-card rise-late p-5 sm:p-6"
      aria-labelledby="fondeo-issues-title"
    >
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[13px] border border-gold/20 bg-gold/[0.06] text-gold">
          <CircleDashed className="size-[18px]" strokeWidth={1.9} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="eyebrow text-gold">Configuración incompleta</p>
          <h2
            id="fondeo-issues-title"
            className="mt-1 text-[20px] font-semibold tracking-[-0.035em] text-ink"
          >
            Ajusta los campos marcados para recalcular
          </h2>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-dim">
            La simulación se detiene mientras algún valor no sea válido, para no mezclar un
            resultado viejo con reglas nuevas.
          </p>
        </div>
      </div>
      <ul className="mt-4 grid gap-1.5 border-t border-line pt-4 text-[11.5px] leading-relaxed text-mist">
        {issues.map((issue, index) => (
          <li key={`${issue.field}-${index}`} className="flex gap-2">
            <span className="mt-[7px] size-1 shrink-0 rounded-full bg-gold" aria-hidden="true" />
            <span>{issue.message}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Metodología y supuestos                                                   */
/* -------------------------------------------------------------------------- */

function MethodItem({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <h3 className="text-[11.5px] font-semibold tracking-[-0.005em] text-ink">{title}</h3>
      <p className="mt-1 text-[10.5px] leading-relaxed text-mist">{children}</p>
    </div>
  );
}

function FundingMethod() {
  return (
    <>
      <details className="surface-card group mt-5 px-5 py-4 sm:px-6">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg text-[12.5px] font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-2">
            <Info className="size-4 shrink-0 text-mint" strokeWidth={1.85} aria-hidden="true" />
            Cómo se calcula esta simulación
          </span>
          <ChevronDown
            className="size-4 shrink-0 text-dim transition-transform duration-200 group-open:rotate-180"
            strokeWidth={1.9}
            aria-hidden="true"
          />
        </summary>

        <div className="mt-4 grid gap-x-6 gap-y-4 border-t border-line pt-4 sm:grid-cols-2">
          <MethodItem title="Datos y orden">
            Solo entran operaciones reales (es_demo = false) del sistema elegido y de las
            sesiones Activo + Sesión marcadas, con fecha operativa igual o posterior al inicio.
            Se rejuegan en orden: fecha, orden intradía del par, creación e id.
          </MethodItem>
          <MethodItem title="Dinero y doble riesgo">
            Cada trade gana o pierde R × riesgo en dólares. En Fase 1 y Fase 2 se aplica el
            riesgo de evaluación; desde el primer trade de la etapa Fondeada se aplica el
            riesgo de fondeada (también desde el inicio en Directo a Fondeada). Sin interés
            compuesto el riesgo es un porcentaje del capital inicial de la etapa; con
            compuesto, del equity inmediatamente anterior a la operación. Un 0R no mueve el
            balance.
          </MethodItem>
          <MethodItem title="Drawdown">
            La pérdida diaria se mide contra el equity al inicio del día operativo. La total es
            estática (capital inicial de la etapa) o trailing (máximo equity de la etapa). Se
            comprueba tras cada trade: tocar el límite quema la cuenta y registra fecha,
            activo y drawdown alcanzado. No se procesan más operaciones.
          </MethodItem>
          <MethodItem title="Fases y reinicios">
            Cada fase arranca con el capital inicial; al pasar a fondeada también se reinicia
            (la ganancia de la evaluación no se arrastra). Se aprueba al cierre de un día si el
            equity alcanza el objetivo y ya se cumplieron los días mínimos. Día operativo =
            fecha con al menos un trade de la selección.
          </MethodItem>
          <MethodItem title="Payouts">
            Quincenal y mensual cuentan días naturales desde el inicio de la fondeada y se
            liquidan al cierre del primer día operativo en que vencen. A demanda se liquida al
            cierre del primer día que alcanza el X %. Solo hay retiro si el balance supera el
            capital inicial; si el ciclo cierra en pérdidas o plano, la pérdida se arrastra.
            Tras cobrar, balance y trailing vuelven al capital inicial. El fee se suma una
            sola vez al primer retiro.
          </MethodItem>
          <MethodItem title="Alcance">
            La simulación termina con tu último trade real de la selección: no inventa
            operaciones futuras. Los presets son orientativos y las reglas reales cambian por
            empresa y promoción. Pasado no garantiza aprobación ni pagos.
          </MethodItem>
        </div>
      </details>

      <p className="mt-4 px-1 text-[10px] leading-relaxed text-faint">
        Simulación orientativa hecha en tu navegador con tu histórico real. No es asesoría
        financiera ni garantía de aprobación: contrasta siempre las reglas vigentes de tu prop
        firm.
      </p>
    </>
  );
}
