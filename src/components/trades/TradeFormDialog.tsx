"use client";

import {
  ArrowDownRight,
  BookOpenText,
  CalendarDays,
  Check,
  Equal,
  Layers,
  LoaderCircle,
  TrendingUp,
  TriangleAlert,
  X,
} from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useModalDialog } from "@/components/ui/useModalDialog";
import { cn, formatDateShort, formatRR } from "@/lib/format";
import {
  getBogotaDateTime,
  getOperationalDateForAsset,
  isValidIsoDate,
} from "@/lib/tradingAnalytics";
import {
  formatAssetSessionLabel,
  hasMultipleSessionsForAsset,
  normalizeSessionLabel,
  sessionOffsetShortLabel,
} from "@/lib/portfolio/session";
import {
  DEFAULT_SESSION_LABEL,
  type System,
  type SystemAsset,
} from "@/types/trading";
import type { EditableTrade } from "./types";

const EXECUTION_LABELS = [
  "Plan perfecto",
  "Error emocional",
  "Fuera de horario",
  "Spread/Noticia",
] as const;

type TradeFormDialogProps = {
  mode: "create" | "edit";
  /** Sistema que se preselecciona al abrir el alta desde la Bitácora. */
  initialSystemId?: string | null;
  /** Operación a editar (modo edit). */
  trade?: EditableTrade;
  onClose: () => void;
  onSaved: (message: string) => void;
};

type FieldErrors = Partial<Record<"system" | "asset" | "fecha" | "resultado" | "form", string>>;

function parseDecimal(value: string): number {
  return Number(value.trim().replace(",", "."));
}

function formatButtonR(value: number): string {
  return new Intl.NumberFormat("es-CO", { maximumFractionDigits: 3 }).format(value);
}

function parseResultValue(value: string): number {
  if (!value.trim()) return Number.NaN;
  return parseDecimal(value);
}

function roughlyEqual(a: number, b: number): boolean {
  return Number.isFinite(a) && Math.abs(a - b) < 1e-9;
}

function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="mt-1.5 flex items-start gap-1.5 text-[11px] leading-relaxed text-coral">
      <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

function sortSystemAssets(configured: readonly SystemAsset[]): SystemAsset[] {
  return [...configured].sort(
    (a, b) =>
      a.orden_intradia - b.orden_intradia ||
      a.asset.simbolo.localeCompare(b.asset.simbolo) ||
      a.id - b.id,
  );
}

/**
 * Formulario táctil de alta/edición de operaciones. El destino es siempre la
 * Bitácora Maestra: se elige el Sistema (R:R) y el Activo, nunca una cuenta.
 * Los botones rápidos y la fecha operativa se adaptan al sistema y al activo.
 */
export function TradeFormDialog({
  mode,
  initialSystemId,
  trade,
  onClose,
  onSaved,
}: TradeFormDialogProps) {
  const { systems, systemAssets, rules, portfolios, createTrade, updateTrade } = useWorkspace();
  const dialogRef = useModalDialog(true);
  const isEdit = mode === "edit" && Boolean(trade);

  const activeSystems = systems.filter((system) => system.activo);
  const originalSystem =
    isEdit && trade ? systems.find((system) => system.id === trade.system_id) ?? null : null;
  // Si se edita una operación de un sistema pausado, ese sistema sigue disponible.
  const selectableSystems: System[] =
    originalSystem && !originalSystem.activo
      ? [...activeSystems, originalSystem]
      : activeSystems;

  const requestedSystemId = isEdit && trade ? trade.system_id : initialSystemId;
  const initialSystem =
    selectableSystems.find((system) => system.id === requestedSystemId) ??
    selectableSystems[0] ??
    null;

  const configuredFor = (systemId: string | null) =>
    systemId
      ? sortSystemAssets(systemAssets.filter((configured) => configured.system_id === systemId))
      : [];

  // Si el activo original fue retirado del sistema, conservamos una opción
  // sintética para que editar notas/fecha no cambie en silencio el activo ni
  // el sistema de una operación histórica.
  const linksForSystem = (systemId: string | null): SystemAsset[] => {
    const configured = configuredFor(systemId);
    if (
      isEdit &&
      trade?.asset &&
      systemId === trade.system_id &&
      !configured.some((item) =>
        trade.system_asset_id > 0
          ? item.id === trade.system_asset_id
          : item.asset_id === trade.asset_id &&
            normalizeSessionLabel(item.sesion) ===
              normalizeSessionLabel(trade.sesion),
      )
    ) {
      return [
        ...configured,
        {
          id: -1,
          system_id: trade.system_id,
          asset_id: trade.asset_id,
          sesion: normalizeSessionLabel(trade.sesion) || DEFAULT_SESSION_LABEL,
          desplazamiento_dia: trade.sesion === DEFAULT_SESSION_LABEL ? 0 : 1,
          orden_intradia: trade.asset.orden_intradia,
          asset: { id: trade.asset.id, simbolo: trade.asset.simbolo },
        },
      ];
    }
    return configured;
  };

  const originalAssetId = isEdit && trade ? trade.asset_id : null;
  const initialConfigured = linksForSystem(initialSystem?.id ?? null);
  const initialLink =
    initialConfigured.find((configured) =>
      isEdit && trade && trade.system_asset_id > 0
        ? configured.id === trade.system_asset_id
        : configured.asset_id === originalAssetId,
    ) ??
    initialConfigured[0] ??
    null;

  const [selectedSystemId, setSelectedSystemId] = useState<string | null>(
    initialSystem?.id ?? null,
  );
  const [selectedLinkId, setSelectedLinkId] = useState<number | null>(
    initialLink?.id ?? null,
  );
  const [fechaOperativa, setFechaOperativa] = useState<string>(() => {
    if (isEdit && trade) return trade.fecha_operativa;
    if (initialLink) return getOperationalDateForAsset(initialLink).operationalDate;
    return getBogotaDateTime(new Date()).date;
  });
  const [rrPlanificado, setRrPlanificado] = useState<number>(() => {
    if (isEdit && trade) return trade.rr_planificado;
    return initialSystem?.rr_objetivo ?? 0;
  });
  const [resultadoR, setResultadoR] = useState<string>(() =>
    isEdit && trade ? String(trade.resultado_r) : "",
  );
  const [etiqueta, setEtiqueta] = useState<string | null>(() =>
    isEdit && trade?.etiqueta_ejecucion ? trade.etiqueta_ejecucion : null,
  );
  const [notas, setNotas] = useState<string>(() => (isEdit && trade?.notas ? trade.notas : ""));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [isSaving, setIsSaving] = useState(false);

  const selectedSystem = systems.find((system) => system.id === selectedSystemId) ?? null;
  const systemLinks = linksForSystem(selectedSystemId);
  const selectedLink =
    systemLinks.find((configured) => configured.id === selectedLinkId) ?? null;

  const bogotaNow = getBogotaDateTime(new Date());
  const autoDate = selectedLink && selectedLink.id > 0
    ? getOperationalDateForAsset(selectedLink, new Date()).operationalDate
    : null;

  const canSave = Boolean(selectedSystem && selectedLink && selectedLink.id > 0);
  const rrTarget = selectedSystem?.rr_objetivo ?? 0;
  const parsedResult = parseResultValue(resultadoR);
  const isTargetSelected = roughlyEqual(parsedResult, rrTarget) && rrTarget > 0;
  const isBreakEvenSelected = roughlyEqual(parsedResult, 0);
  const isLossSelected = roughlyEqual(parsedResult, -1);

  // La operación alimentará todas las cuentas (reales o demo, según su origen)
  // que tengan activo este mismo par y no lo hayan pausado en la simulación.
  const isDemoOperation = isEdit && trade ? trade.es_demo : false;
  const affectedAccounts =
    selectedSystem?.activo && selectedLink
      ? portfolios.filter(
          (portfolio) =>
            portfolio.es_demo === isDemoOperation &&
            rules.some(
              (rule) =>
                rule.portfolio_id === portfolio.id &&
                rule.system_asset_id === selectedLink.id &&
                rule.incluido_en_simulacion,
            ),
        )
      : [];

  const labelOptions: string[] = [...EXECUTION_LABELS];
  if (etiqueta && !labelOptions.includes(etiqueta)) labelOptions.push(etiqueta);

  function clearFieldError(field: keyof FieldErrors) {
    setErrors((current) => {
      if (!current[field] && !current.form) return current;
      const next = { ...current };
      delete next[field];
      delete next.form;
      return next;
    });
  }

  function isOriginalTradeLink(link: SystemAsset, systemId: string): boolean {
    if (!isEdit || !trade || systemId !== trade.system_id) return false;
    if (trade.system_asset_id > 0) return link.id === trade.system_asset_id;
    return (
      link.asset_id === trade.asset_id &&
      normalizeSessionLabel(link.sesion) === normalizeSessionLabel(trade.sesion)
    );
  }

  function selectSystem(systemId: string) {
    if (isSaving || systemId === selectedSystemId) return;

    const nextSystem = systems.find((system) => system.id === systemId) ?? null;
    const nextLinks = linksForSystem(systemId);
    const nextLink =
      nextLinks.find(
        (configured) =>
          configured.asset_id === selectedLink?.asset_id &&
          normalizeSessionLabel(configured.sesion) ===
            normalizeSessionLabel(selectedLink?.sesion),
      ) ??
      nextLinks.find(
        (configured) => configured.asset_id === selectedLink?.asset_id,
      ) ??
      nextLinks[0] ??
      null;

    setSelectedSystemId(systemId);
    setSelectedLinkId(nextLink?.id ?? null);
    clearFieldError("system");
    clearFieldError("asset");
    clearFieldError("fecha");

    const backToOriginal = Boolean(nextLink && isOriginalTradeLink(nextLink, systemId));
    setRrPlanificado(backToOriginal && trade ? trade.rr_planificado : nextSystem?.rr_objetivo ?? 0);
    setFechaOperativa(
      backToOriginal && trade
        ? trade.fecha_operativa
        : nextLink
          ? getOperationalDateForAsset(nextLink, new Date()).operationalDate
          : bogotaNow.date,
    );
  }

  function selectLink(systemAssetId: number) {
    if (isSaving || !selectedSystemId) return;

    const nextLink = systemLinks.find((configured) => configured.id === systemAssetId);
    if (!nextLink) return;

    setSelectedLinkId(nextLink.id);
    clearFieldError("asset");
    clearFieldError("fecha");

    const backToOriginal = isOriginalTradeLink(nextLink, selectedSystemId);
    setRrPlanificado(
      backToOriginal && trade ? trade.rr_planificado : selectedSystem?.rr_objetivo ?? 0,
    );
    setFechaOperativa(
      backToOriginal && trade
        ? trade.fecha_operativa
        : getOperationalDateForAsset(nextLink, new Date()).operationalDate,
    );
  }

  function setQuickResult(value: number) {
    setResultadoR(String(value));
    clearFieldError("resultado");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving) return;

    const nextErrors: FieldErrors = {};
    if (!selectedSystem) nextErrors.system = "Elige un sistema operativo.";
    if (!selectedLink) nextErrors.asset = "Elige un activo configurado en el sistema.";
    else if (selectedLink.id <= 0) {
      nextErrors.asset =
        "Esta sesión histórica ya no está configurada. Añádela de nuevo en la Bitácora para poder guardar la operación.";
    }
    if (!fechaOperativa || !isValidIsoDate(fechaOperativa)) {
      nextErrors.fecha = "Elige una fecha operativa válida.";
    }
    const result = parseResultValue(resultadoR);
    if (!resultadoR.trim() || !Number.isFinite(result) || Math.abs(result) > 99_999_999.9999) {
      nextErrors.resultado = "Escribe un resultado válido en R. Puede ser positivo, cero o negativo.";
    }
    if (Object.keys(nextErrors).length > 0 || !selectedSystem || !selectedLink) {
      setErrors(nextErrors);
      return;
    }

    const roundedResult = Math.round(result * 10000) / 10000;
    const roundedRR =
      Math.round(
        (Number.isFinite(rrPlanificado) && rrPlanificado > 0 ? rrPlanificado : rrTarget) * 1000,
      ) / 1000;
    const cleanLabel = etiqueta?.trim() ? etiqueta.trim() : null;
    const cleanNotes = notas.trim() ? notas.trim() : null;
    const payload = {
      system_id: selectedSystem.id,
      asset_id: selectedLink.asset_id,
      system_asset_id: selectedLink.id,
      fecha_operativa: fechaOperativa,
      resultado_r: roundedResult,
      rr_planificado: roundedRR,
      etiqueta_ejecucion: cleanLabel,
      notas: cleanNotes,
    };

    setErrors({});
    setIsSaving(true);

    try {
      const response =
        isEdit && trade ? await updateTrade(trade.id, payload) : await createTrade(payload);

      if (response.error) {
        setErrors({ form: response.error.message });
        return;
      }

      onSaved(isEdit ? "Operación actualizada." : "Operación registrada en la Bitácora Maestra.");
    } catch (error) {
      console.error("[racha] Error inesperado guardando operación:", error);
      setErrors({
        form: "No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo.",
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="trade-dialog-title"
      className="asset-dialog m-auto max-h-none w-[calc(100%-1rem)] max-w-[540px] overflow-hidden rounded-[26px] border border-line bg-surface p-0 text-ink shadow-dialog sm:w-[calc(100%-2rem)]"
      onClose={() => {
        if (!isSaving) onClose();
      }}
      onCancel={(event) => {
        if (isSaving) event.preventDefault();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !isSaving) onClose();
      }}
    >
      <div className="flex max-h-[calc(100dvh-1.5rem)] flex-col sm:max-h-[min(92dvh,860px)]">
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6 sm:py-5">
          <div>
            <p className="eyebrow text-mint">
              {isEdit ? "Editar registro" : "Bitácora Maestra · Registro rápido"}
            </p>
            <h2
              id="trade-dialog-title"
              className="mt-1.5 text-[22px] font-semibold leading-tight tracking-[-0.04em] text-ink"
            >
              {isEdit ? "Ajusta la operación" : "Nueva operación"}
            </h2>
            <p className="mt-1 text-[12px] leading-relaxed text-mist">
              {isEdit
                ? "Se edita una sola vez y todas las cuentas que lean su sesión se recalculan."
                : "Se registra una vez en la Bitácora Maestra y alimenta las cuentas que incluyan esta sesión."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Cerrar formulario de operación"
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-dim transition-colors hover:bg-veil-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:opacity-40"
          >
            <X className="size-[18px]" strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5">
            {errors.form ? (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2.5 rounded-2xl border border-coral/20 bg-coral/[0.065] px-4 py-3 text-[12.5px] leading-relaxed text-coral"
              >
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-coral" aria-hidden="true" />
                <p>{errors.form}</p>
              </div>
            ) : null}

            {/* Destino único: la Bitácora Maestra */}
            <div className="surface-inset flex items-start justify-between gap-3 px-3.5 py-3">
              <div className="flex min-w-0 items-start gap-2.5">
                <BookOpenText
                  className="mt-0.5 size-4 shrink-0 text-mint"
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-[9px] font-medium uppercase tracking-[0.12em] text-faint">
                    Se guarda en
                  </p>
                  <p className="mt-0.5 truncate text-[12.5px] font-semibold text-ink">
                    Bitácora Maestra
                    {isDemoOperation ? " · demo" : ""}
                  </p>
                  <p className="mt-1 text-[10.5px] leading-relaxed text-dim">
                    {selectedLink
                      ? affectedAccounts.length === 0
                        ? "Ninguna cuenta lee todavía esta sesión con la simulación activa."
                        : `Alimenta a ${affectedAccounts.length} ${
                            affectedAccounts.length === 1 ? "cuenta" : "cuentas"
                          }: ${affectedAccounts.map((portfolio) => portfolio.nombre).join(", ")}.`
                      : "Elige sistema y activo para ver qué cuentas lo leerán."}
                  </p>
                </div>
              </div>
            </div>

            {selectableSystems.length === 0 ? (
              <div className="mt-5 rounded-2xl border border-gold/20 bg-gold/[0.055] p-4 text-[12.5px] leading-relaxed text-gold">
                <p className="font-semibold text-gold">No hay sistemas activos</p>
                <p className="mt-1">
                  Crea o reactiva un sistema operativo en la Bitácora para poder registrar
                  operaciones.
                </p>
                <Link href="/bitacora" prefetch={true} onClick={onClose} className="btn-ghost mt-4 px-4">
                  Ir a Bitácora
                </Link>
              </div>
            ) : (
              <>
                {/* Sistema (R:R) */}
                <div className="mt-4">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <p id="trade-system-label" className="text-[12.5px] font-semibold text-ink">
                      Sistema operativo
                    </p>
                    <span className="text-[10px] text-dim">Define el R:R objetivo</span>
                  </div>
                  <div
                    role="group"
                    aria-labelledby="trade-system-label"
                    className="grid grid-cols-2 gap-2"
                  >
                    {selectableSystems.map((system) => {
                      const selected = system.id === selectedSystemId;
                      return (
                        <button
                          key={system.id}
                          type="button"
                          aria-pressed={selected}
                          disabled={isSaving}
                          onClick={() => selectSystem(system.id)}
                          className={cn(
                            "min-h-[3.55rem] rounded-2xl border px-3 py-2.5 text-left transition-colors duration-150",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:opacity-50",
                            selected
                              ? "border-mint/45 bg-mint/[0.09]"
                              : "border-line bg-inset hover:border-line-strong",
                          )}
                        >
                          <span className="flex items-center justify-between gap-2">
                            <span className="truncate text-[12.5px] font-semibold tracking-[-0.01em] text-ink">
                              {system.nombre}
                            </span>
                            {selected ? (
                              <Check className="size-3.5 shrink-0 text-mint" strokeWidth={2.2} aria-hidden="true" />
                            ) : null}
                          </span>
                          <span className="mt-1 block truncate font-mono text-[9.5px] text-dim">
                            +{formatButtonR(system.rr_objetivo)}R · −1R
                            {!system.activo ? " · pausado" : ""}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {errors.system ? <FieldError id="trade-system-error">{errors.system}</FieldError> : null}
                </div>

                {/* Activo del sistema */}
                {!selectedSystem ? (
                  <div className="mt-4 rounded-2xl border border-gold/20 bg-gold/[0.055] p-4 text-[12.5px] leading-relaxed text-gold">
                    <p className="font-semibold text-gold">Elige un sistema</p>
                    <p className="mt-1">Después podrás escoger uno de sus activos configurados.</p>
                  </div>
                ) : systemLinks.length === 0 ? (
                  <div className="mt-4 rounded-2xl border border-gold/20 bg-gold/[0.055] p-4 text-[12.5px] leading-relaxed text-gold">
                    <p className="font-semibold text-gold">
                      {selectedSystem.nombre} no tiene activos configurados
                    </p>
                    <p className="mt-1">
                      Añade al menos un activo a este sistema en la Bitácora para registrar
                      operaciones en él.
                    </p>
                    <Link href="/bitacora" prefetch={true} onClick={onClose} className="btn-ghost mt-4 px-4">
                      Configurar activos
                    </Link>
                  </div>
                ) : (
                  <div className="mt-4">
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <p id="trade-asset-label" className="text-[12.5px] font-semibold text-ink">
                        Activo
                      </p>
                      <span className="inline-flex items-center gap-1 text-[10px] text-dim">
                        <Layers className="size-3" aria-hidden="true" />
                        Del sistema {selectedSystem.nombre}
                      </span>
                    </div>
                    <div
                      role="group"
                      aria-labelledby="trade-asset-label"
                      className="grid grid-cols-2 gap-2 sm:grid-cols-3"
                    >
                      {systemLinks.map((configured) => {
                        const selected = configured.id === selectedLinkId;
                        const asset = configured.asset;
                        const showSession =
                          hasMultipleSessionsForAsset(configured, systemLinks) ||
                          normalizeSessionLabel(configured.sesion) !== DEFAULT_SESSION_LABEL;
                        const displayLabel = formatAssetSessionLabel(
                          asset.simbolo,
                          configured.sesion,
                          showSession,
                        );
                        return (
                          <button
                            key={configured.id}
                            type="button"
                            aria-pressed={selected}
                            aria-label={
                              configured.id < 0
                                ? `${displayLabel}, configuración histórica sin sesión activa`
                                : `${displayLabel}, ${sessionOffsetShortLabel(configured.desplazamiento_dia)}, orden ${configured.orden_intradia}`
                            }
                            title={displayLabel}
                            disabled={isSaving}
                            onClick={() => selectLink(configured.id)}
                            className={cn(
                              "min-h-[3.55rem] rounded-2xl border px-3 py-2.5 text-left transition-colors duration-150",
                              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:opacity-50",
                              selected
                                ? "border-mint/45 bg-mint/[0.09]"
                                : "border-line bg-inset hover:border-line-strong",
                            )}
                          >
                            <span className="flex items-center justify-between gap-2">
                              <span className="truncate font-mono text-[12.5px] font-semibold tracking-[0.01em] text-ink">
                                {displayLabel}
                              </span>
                              {selected ? (
                                <Check className="size-3.5 shrink-0 text-mint" strokeWidth={2.2} aria-hidden="true" />
                              ) : null}
                            </span>
                            <span className="mt-1 block truncate text-[9.5px] text-dim">
                              {configured.id < 0
                                ? "Activo histórico · sin configurar"
                                : `+${formatButtonR(rrTarget)}R · ${sessionOffsetShortLabel(
                                    configured.desplazamiento_dia,
                                  )} · orden ${configured.orden_intradia}`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {errors.asset ? <FieldError id="trade-asset-error">{errors.asset}</FieldError> : null}
                    {selectedLink && selectedLink.id < 0 ? (
                      <p className="mt-2 text-[11px] leading-relaxed text-gold">
                        Esta operación pertenece a una sesión que ya no está configurada. Añádela de
                        nuevo en la Bitácora para poder guardar cambios sin perder su historial.
                      </p>
                    ) : null}
                  </div>
                )}

                {canSave ? (
                  <>
                    {/* Fecha operativa */}
                    <div className="mt-4">
                      <label
                        htmlFor="trade-date"
                        className="mb-2 block text-[12.5px] font-semibold text-ink"
                      >
                        Fecha operativa
                      </label>
                      <div className="relative">
                        <CalendarDays
                          className="pointer-events-none absolute left-4 top-1/2 size-[17px] -translate-y-1/2 text-dim"
                          strokeWidth={1.8}
                          aria-hidden="true"
                        />
                        <input
                          id="trade-date"
                          name="fecha_operativa"
                          type="date"
                          value={fechaOperativa}
                          onChange={(event) => {
                            setFechaOperativa(event.target.value);
                            clearFieldError("fecha");
                          }}
                          disabled={isSaving}
                          aria-invalid={Boolean(errors.fecha)}
                          aria-describedby={errors.fecha ? "trade-date-error" : "trade-date-hint"}
                          className="field h-[52px] min-h-[52px] pl-11 pr-4 font-mono text-[13px] font-medium"
                        />
                      </div>
                      {errors.fecha ? (
                        <FieldError id="trade-date-error">{errors.fecha}</FieldError>
                      ) : (
                        <p id="trade-date-hint" className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[10.5px] leading-relaxed text-dim">
                          <span>
                            {!selectedLink
                              ? "Elige un activo para calcular la fecha automática."
                              : selectedLink.id < 0
                                ? "Sesión histórica sin configuración actual en el sistema; no se puede guardar hasta volver a configurarla."
                              : selectedLink.desplazamiento_dia === 1
                                ? `Sesión «${selectedLink.sesion}»: cuenta para el día siguiente (+1d) con la fecha de Bogotá.`
                                : `Sesión «${selectedLink.sesion}»: cuenta para el mismo día (0d) con la fecha de Bogotá.`}
                          </span>
                          {autoDate ? (
                            <button
                              type="button"
                              onClick={() => {
                                setFechaOperativa(autoDate);
                                clearFieldError("fecha");
                              }}
                              className="font-mono text-mist underline decoration-line-strong underline-offset-2 transition-colors hover:text-mint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
                            >
                              Automática: {formatDateShort(autoDate)} · Bogotá {bogotaNow.time.slice(0, 5)}
                            </button>
                          ) : null}
                        </p>
                      )}
                    </div>

                    {/* Resultado */}
                    <div className="mt-4">
                      <div className="mb-2 flex items-center justify-between gap-3">
                        <p className="text-[12.5px] font-semibold text-ink">Resultado</p>
                        <span className="text-[10px] text-dim">en múltiplos de R</span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
                        <button
                          type="button"
                          aria-label={`Usar resultado +${formatButtonR(rrTarget)} R`}
                          aria-pressed={isTargetSelected}
                          disabled={isSaving || rrTarget <= 0}
                          onClick={() => setQuickResult(rrTarget)}
                          className={cn(
                            "flex min-h-[4.3rem] flex-col items-center justify-center gap-1.5 rounded-2xl border px-2 py-3 text-center transition-colors duration-150 sm:px-3",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:opacity-50",
                            isTargetSelected
                              ? "border-mint/55 bg-mint/[0.15] inset-highlight"
                              : "border-mint/20 bg-mint/[0.065] hover:border-mint/35 hover:bg-mint/[0.1]",
                          )}
                        >
                          <span className="flex items-center gap-1 whitespace-nowrap font-mono text-[1rem] font-semibold leading-none text-mint sm:gap-1.5 sm:text-[1.38rem]">
                            <TrendingUp className="hidden size-4 shrink-0 sm:block" strokeWidth={2} aria-hidden="true" />
                            +{formatButtonR(rrTarget)}R
                          </span>
                          <span className="text-[9px] font-medium uppercase leading-[1.35] tracking-[0.1em] text-mint">
                            Objetivo del sistema
                          </span>
                        </button>

                        <button
                          type="button"
                          aria-label="Usar resultado Break Even (0R)"
                          aria-pressed={isBreakEvenSelected}
                          disabled={isSaving}
                          onClick={() => setQuickResult(0)}
                          className={cn(
                            "flex min-h-[4.3rem] flex-col items-center justify-center gap-1.5 rounded-2xl border px-2 py-3 text-center transition-colors duration-150 sm:px-3",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:opacity-50",
                            isBreakEvenSelected
                              ? "border-mist/55 bg-veil-strong inset-highlight"
                              : "border-line-strong bg-veil hover:border-mist/40 hover:bg-veil-strong",
                          )}
                        >
                          <span
                            className={cn(
                              "flex items-center gap-1 whitespace-nowrap font-mono text-[1rem] font-semibold leading-none sm:gap-1.5 sm:text-[1.38rem]",
                              isBreakEvenSelected ? "text-ink" : "text-mist",
                            )}
                          >
                            <Equal className="hidden size-4 shrink-0 sm:block" strokeWidth={2} aria-hidden="true" />
                            0R
                          </span>
                          <span
                            className={cn(
                              "text-[9px] font-medium uppercase leading-[1.35] tracking-[0.1em]",
                              isBreakEvenSelected ? "text-ink" : "text-mist",
                            )}
                          >
                            Break Even
                          </span>
                        </button>

                        <button
                          type="button"
                          aria-label="Usar resultado -1 R"
                          aria-pressed={isLossSelected}
                          disabled={isSaving}
                          onClick={() => setQuickResult(-1)}
                          className={cn(
                            "flex min-h-[4.3rem] flex-col items-center justify-center gap-1.5 rounded-2xl border px-2 py-3 text-center transition-colors duration-150 sm:px-3",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral disabled:opacity-50",
                            isLossSelected
                              ? "border-coral/50 bg-coral/[0.14] inset-highlight"
                              : "border-coral/20 bg-coral/[0.06] hover:border-coral/35 hover:bg-coral/[0.09]",
                          )}
                        >
                          <span className="flex items-center gap-1 whitespace-nowrap font-mono text-[1rem] font-semibold leading-none text-coral sm:gap-1.5 sm:text-[1.38rem]">
                            <ArrowDownRight className="hidden size-4 shrink-0 sm:block" strokeWidth={2} aria-hidden="true" />
                            −1R
                          </span>
                          <span className="text-[9px] font-medium uppercase leading-[1.35] tracking-[0.1em] text-coral">
                            Pérdida completa
                          </span>
                        </button>
                      </div>

                      <div className="relative mt-2.5">
                        <label htmlFor="trade-result" className="sr-only">
                          Otro resultado libre en R
                        </label>
                        <input
                          id="trade-result"
                          name="resultado_r"
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          value={resultadoR}
                          onChange={(event) => {
                            setResultadoR(event.target.value);
                            clearFieldError("resultado");
                          }}
                          disabled={isSaving}
                          placeholder="Otro resultado: 0.75, -0.5 o 0"
                          aria-invalid={Boolean(errors.resultado)}
                          aria-describedby={errors.resultado ? "trade-result-error" : "trade-result-hint"}
                          className="field h-[52px] min-h-[52px] pl-4 pr-11 font-mono text-[17px] font-semibold"
                        />
                        <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 font-mono text-[13px] text-dim">
                          R
                        </span>
                      </div>

                      {errors.resultado ? (
                        <FieldError id="trade-result-error">{errors.resultado}</FieldError>
                      ) : (
                        <p id="trade-result-hint" className="mt-1.5 text-[10.5px] leading-relaxed text-dim">
                          {isBreakEvenSelected ? (
                            <span className="text-mist">
                              Break Even (0R): ni ganancia ni pérdida.{" "}
                            </span>
                          ) : null}
                          R:R planificado guardado:{" "}
                          <span className="font-mono text-mist">{formatRR(rrPlanificado)}</span>
                          {" · "}objetivo del sistema {selectedSystem?.nombre}.
                        </p>
                      )}
                    </div>

                    {/* Etiqueta de ejecución */}
                    <fieldset className="mt-4">
                      <legend className="mb-2 text-[12.5px] font-semibold text-ink">
                        Ejecución <span className="font-normal text-dim">(opcional)</span>
                      </legend>
                      <div className="flex flex-wrap gap-2">
                        {labelOptions.map((label) => {
                          const selected = etiqueta === label;
                          return (
                            <button
                              key={label}
                              type="button"
                              aria-pressed={selected}
                              disabled={isSaving}
                              onClick={() => setEtiqueta(selected ? null : label)}
                              className={cn(
                                "min-h-10 rounded-full border px-3.5 py-2 text-[11.5px] font-medium transition-colors duration-150",
                                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:opacity-50",
                                selected
                                  ? "border-mint/35 bg-mint/[0.1] text-mint"
                                  : "border-line bg-inset text-mist hover:border-line-strong hover:text-ink",
                              )}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                      <p className="mt-1.5 text-[10.5px] text-dim">
                        Toca una etiqueta para marcarla; tócala otra vez para quitarla.
                      </p>
                    </fieldset>

                    {/* Notas */}
                    <div className="mt-4">
                      <div className="mb-2 flex items-center justify-between gap-3">
                        <label htmlFor="trade-notes" className="text-[12.5px] font-semibold text-ink">
                          Notas <span className="font-normal text-dim">(opcional)</span>
                        </label>
                        <span className="font-mono text-[9px] text-faint">{notas.length}/600</span>
                      </div>
                      <textarea
                        id="trade-notes"
                        name="notas"
                        rows={2}
                        maxLength={600}
                        value={notas}
                        onChange={(event) => setNotas(event.target.value)}
                        disabled={isSaving}
                        placeholder="¿Qué viste? ¿Cómo gestionaste?…"
                        className="field min-h-[78px] resize-none px-4 py-3 text-[13px] leading-relaxed"
                      />
                    </div>
                  </>
                ) : null}
              </>
            )}
          </div>

          <div className="flex shrink-0 flex-col-reverse gap-2.5 border-t border-line bg-surface px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="btn-ghost w-full cursor-pointer px-5 sm:w-auto"
            >
              {canSave ? "Cancelar" : "Cerrar"}
            </button>
            {canSave ? (
              <button
                type="submit"
                disabled={isSaving}
                className="btn-primary w-full cursor-pointer px-5 sm:w-auto"
              >
                {isSaving ? (
                  <>
                    <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                    Guardando…
                  </>
                ) : (
                  <>
                    <Check className="size-4" strokeWidth={2.2} aria-hidden="true" />
                    {isEdit ? "Guardar cambios" : "Registrar en Bitácora"}
                  </>
                )}
              </button>
            ) : null}
          </div>
        </form>
      </div>
    </dialog>
  );
}
