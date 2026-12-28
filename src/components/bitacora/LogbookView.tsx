"use client";

import {
  BookOpenText,
  Check,
  ChevronDown,
  ChevronRight,
  Layers,
  LoaderCircle,
  PauseCircle,
  PlayCircle,
  Plus,
  Settings2,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import Link from "next/link";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { DailyClosingChecklist } from "@/components/bitacora/DailyClosingChecklist";
import { SessionHistorySummaryBar } from "@/components/bitacora/SessionHistorySummary";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { QuickTradeButton, TradeRowActions } from "@/components/trades/QuickTradeControls";
import { PageHeader } from "@/components/ui/PageHeader";
import { useModalDialog } from "@/components/ui/useModalDialog";
import {
  cn,
  formatDateShort,
  formatDateWithYear,
  formatPercent,
  formatR,
  formatRR,
  formatRRValue,
  systemNameForRR,
} from "@/lib/format";
import {
  selectLogbookTrades,
  sortSystemAssets,
  sortSystems,
} from "@/lib/portfolio/selection";
import {
  formatAssetSessionLabel,
  formatTradeSessionLabel,
  normalizeSessionLabel,
  SESSION_LABEL_PRESETS,
  sessionLabelError,
} from "@/lib/portfolio/session";
import {
  buildHistorySessionOptions,
  filterTradesBySystemAsset,
  summarizeSessionHistory,
} from "@/lib/logbookHistory";
import {
  isTradeIncludedByPortfolioStartDate,
  normalizePortfolioStartDate,
} from "@/lib/tradingAnalytics";
import {
  DEFAULT_SESSION_LABEL,
  MAX_SESSION_LABEL_LENGTH,
  type System,
  type SystemAsset,
} from "@/types/trading";

type LogbookModal =
  | { kind: "new-system" }
  | { kind: "add-asset"; systemId: string }
  | { kind: "new-symbol"; systemId: string }
  | { kind: "edit-asset"; systemAssetId: number }
  | { kind: "remove-asset"; systemAssetId: number }
  | null;

function parseDecimal(value: string): number {
  return Number(value.trim().replace(",", "."));
}

function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="mt-1.5 flex items-start gap-1.5 text-[11px] leading-relaxed text-coral">
      <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

function offsetLabel(offset: number): string {
  return offset === 1 ? "Día siguiente" : "Mismo día";
}

function nextOrder(configured: readonly SystemAsset[]): number {
  if (configured.length === 0) return 1;
  return Math.min(9999, Math.max(...configured.map((item) => item.orden_intradia)) + 1);
}

function validateOrder(raw: string): number | null {
  const order = Number(raw.trim());
  return raw.trim() && Number.isInteger(order) && order >= 0 && order <= 9999 ? order : null;
}

function SessionLabelField({
  id,
  value,
  onChange,
  disabled,
  usedLabels = [],
  hint,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  usedLabels?: readonly string[];
  hint?: string;
}) {
  const clean = normalizeSessionLabel(value);
  const listId = `${id}-suggestions`;
  return (
    <div className="mt-4">
      <label htmlFor={id} className="mb-2 block text-[12.5px] font-semibold text-ink">
        Etiqueta de sesión
      </label>
      <input
        id={id}
        name="sesion"
        type="text"
        list={listId}
        autoComplete="off"
        maxLength={MAX_SESSION_LABEL_LENGTH}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        placeholder="Noche (Asia)"
        className="field h-[52px] min-h-[52px] px-4 text-[14px] font-medium"
      />
      <datalist id={listId}>
        {SESSION_LABEL_PRESETS.map((preset) => (
          <option key={preset} value={preset} />
        ))}
      </datalist>
      <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Sugerencias de etiqueta de sesión">
        {SESSION_LABEL_PRESETS.map((preset) => {
          const selected = clean === preset;
          return (
            <button
              key={preset}
              type="button"
              aria-pressed={selected}
              disabled={disabled}
              onClick={() => onChange(preset)}
              className={cn(
                "min-h-8 rounded-full border px-2.5 py-1 text-[10.5px] font-medium transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:opacity-50",
                selected
                  ? "border-mint/40 bg-mint/[0.08] text-mint"
                  : "border-line bg-inset text-mist hover:border-line-strong hover:text-ink",
              )}
            >
              {preset}
            </button>
          );
        })}
      </div>
      <p className="mt-1.5 text-[10.5px] leading-relaxed text-dim">
        {hint ??
          "Puedes escribirla o elegir una sugerencia. Deja «Única» si este activo solo se opera en un horario."}
      </p>
      {usedLabels.length > 0 ? (
        <p className="mt-1 text-[10.5px] leading-relaxed text-gold">
          Sesiones ya configuradas para este activo en el sistema: {usedLabels.join(", ")}.
        </p>
      ) : null}
    </div>
  );
}

function DialogShell({
  dialogRef,
  labelledBy,
  eyebrow,
  title,
  description,
  isBusy,
  onClose,
  children,
  maxWidth = "max-w-[520px]",
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  labelledBy: string;
  eyebrow: string;
  title: string;
  description?: string;
  isBusy: boolean;
  onClose: () => void;
  children: ReactNode;
  maxWidth?: string;
}) {
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={labelledBy}
      className={cn(
        "asset-dialog m-auto max-h-none w-[calc(100%-1rem)] overflow-hidden rounded-[26px] border border-line bg-surface p-0 text-ink shadow-dialog sm:w-[calc(100%-2rem)]",
        maxWidth,
      )}
      onClose={() => {
        if (!isBusy) onClose();
      }}
      onCancel={(event) => {
        if (isBusy) event.preventDefault();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !isBusy) onClose();
      }}
    >
      <div className="flex max-h-[calc(100dvh-1.5rem)] flex-col sm:max-h-[min(92dvh,860px)]">
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6 sm:py-5">
          <div>
            <p className="eyebrow text-mint">{eyebrow}</p>
            <h2
              id={labelledBy}
              className="mt-1.5 text-[22px] font-semibold leading-tight tracking-[-0.04em] text-ink"
            >
              {title}
            </h2>
            {description ? (
              <p className="mt-1 text-[12px] leading-relaxed text-mist">{description}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label="Cerrar diálogo"
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-dim transition-colors hover:bg-veil-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:opacity-40"
          >
            <X className="size-[18px]" strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

/* ------------------------------ Nuevo sistema ----------------------------- */

function CreateSystemDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (systemId: string | undefined, label: string) => void;
}) {
  const { createSystem } = useWorkspace();
  const dialogRef = useModalDialog(true);
  const [rr, setRr] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const parsed = parseDecimal(rr);
  const preview = Number.isFinite(parsed) && parsed > 0 ? systemNameForRR(parsed) : "Sistema 1:R:R";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving) return;
    setError(null);

    if (!rr.trim() || !Number.isFinite(parsed) || parsed <= 0) {
      setError("Escribe un R:R objetivo mayor que 0. Ejemplo: 1 para 1:1.");
      return;
    }
    if (parsed > 99999.999) {
      setError("El R:R objetivo es demasiado grande.");
      return;
    }
    if (Math.abs(parsed * 1000 - Math.round(parsed * 1000)) > 1e-7) {
      setError("Usa como máximo 3 decimales.");
      return;
    }

    const rounded = Math.round(parsed * 1000) / 1000;
    setIsSaving(true);
    try {
      const result = await createSystem({ rr_objetivo: rounded });
      if (result.error) {
        setError(result.error.message);
        return;
      }
      onCreated(result.systemId, systemNameForRR(rounded));
    } catch (caught) {
      console.error("[racha] Error inesperado creando sistema:", caught);
      setError("No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <DialogShell
      dialogRef={dialogRef}
      labelledBy="new-system-title"
      eyebrow="Bitácora · Sistema operativo"
      title="Nuevo sistema R:R"
      description="Un sistema agrupa tus operaciones con un mismo objetivo de R:R. Después le añades sus propios activos."
      isBusy={isSaving}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5">
          {error ? (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-2xl border border-coral/20 bg-coral/[0.065] px-4 py-3 text-[12.5px] leading-relaxed text-coral"
            >
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-coral" aria-hidden="true" />
              <p>{error}</p>
            </div>
          ) : null}

          <label htmlFor="system-rr" className="mb-2 block text-[12.5px] font-semibold text-ink">
            R:R objetivo
          </label>
          <div className="relative">
            <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 font-mono text-[13px] text-dim">
              1:
            </span>
            <input
              id="system-rr"
              name="rr_objetivo"
              type="number"
              inputMode="decimal"
              min="0.001"
              step="0.001"
              autoFocus
              value={rr}
              onChange={(event) => {
                setRr(event.target.value);
                setError(null);
              }}
              disabled={isSaving}
              placeholder="1"
              aria-invalid={Boolean(error)}
              aria-describedby="system-rr-hint"
              className="field h-[52px] min-h-[52px] pl-10 pr-4 font-mono text-[17px] font-semibold"
            />
          </div>
          <p id="system-rr-hint" className="mt-2 text-[11px] leading-relaxed text-dim">
            Ejemplos: 0.5 (Sistema 1:0.5), 0.75 (Sistema 1:0.75), 1 (Sistema 1:1). Los botones
            rápidos de registro usarán +{Number.isFinite(parsed) && parsed > 0 ? formatRRValue(parsed) : "R:R"}R
            frente a −1R.
          </p>

          <div className="surface-inset mt-4 flex items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <p className="font-mono text-[9px] font-medium uppercase tracking-[0.13em] text-faint">
                Nombre automático
              </p>
              <p className="mt-1 text-[14px] font-semibold text-ink">{preview}</p>
            </div>
            <span className="rounded-full border border-mint/20 bg-mint/[0.05] px-2.5 py-1 font-mono text-[10px] text-mint">
              +{Number.isFinite(parsed) && parsed > 0 ? formatRRValue(parsed) : "?"}R
            </span>
          </div>
          <p className="mt-3 text-[10.5px] leading-relaxed text-dim">
            El sistema nace activo y vacío: añádele los activos que operas, con su desplazamiento
            de jornada y orden intradía. No se puede repetir un R:R en el mismo usuario.
          </p>
        </div>
        <div className="flex shrink-0 flex-col-reverse gap-2.5 border-t border-line bg-surface px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <button type="button" onClick={onClose} disabled={isSaving} className="btn-ghost w-full cursor-pointer px-5 sm:w-auto">
            Cancelar
          </button>
          <button type="submit" disabled={isSaving} className="btn-primary w-full cursor-pointer px-5 sm:w-auto">
            {isSaving ? (
              <>
                <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                Creando…
              </>
            ) : (
              <>
                <Plus className="size-4" strokeWidth={2.2} aria-hidden="true" />
                Crear sistema
              </>
            )}
          </button>
        </div>
      </form>
    </DialogShell>
  );
}

/* --------------------------- Añadir activo existente ----------------------- */

function AddAssetDialog({
  system,
  configuredAssets,
  suggestedOrder,
  onClose,
  onAdded,
  onCreateNew,
}: {
  system: System;
  configuredAssets: readonly SystemAsset[];
  suggestedOrder: number;
  onClose: () => void;
  onAdded: (symbol: string) => void;
  onCreateNew: () => void;
}) {
  const { assets, addSystemAsset } = useWorkspace();
  const dialogRef = useModalDialog(true);
  // Un símbolo puede repetirse: cada fila es una sesión distinta del activo.
  const available = assets;
  const [selectedAssetId, setSelectedAssetId] = useState<number | null>(available[0]?.id ?? null);
  const [sesion, setSesion] = useState(DEFAULT_SESSION_LABEL);
  const [offset, setOffset] = useState<"0" | "1">("1");
  const [order, setOrder] = useState(String(suggestedOrder));
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving || selectedAssetId === null) return;
    const parsedOrder = validateOrder(order);
    if (parsedOrder === null) {
      setError("Usa un número entero entre 0 y 9999 para el orden intradía.");
      return;
    }
    const cleanSession = normalizeSessionLabel(sesion);
    const sessionError = sessionLabelError(cleanSession);
    if (sessionError) {
      setError(sessionError);
      return;
    }
    if (
      configuredAssets.some(
        (configured) =>
          configured.asset_id === selectedAssetId &&
          normalizeSessionLabel(configured.sesion) === cleanSession,
      )
    ) {
      setError(
        `Ese activo ya tiene una sesión «${cleanSession}» en este sistema. Elige otra etiqueta para añadir un horario distinto.`,
      );
      return;
    }
    setError(null);
    setIsSaving(true);
    try {
      const result = await addSystemAsset(system.id, selectedAssetId, {
        sesion: cleanSession,
        desplazamiento_dia: offset === "1" ? 1 : 0,
        orden_intradia: parsedOrder,
      });
      if (result.error) {
        setError(result.error.message);
        return;
      }
      const symbol = available.find((asset) => asset.id === selectedAssetId)?.simbolo ?? "Activo";
      onAdded(formatAssetSessionLabel(symbol, cleanSession, true));
    } catch (caught) {
      console.error("[racha] Error inesperado añadiendo activo:", caught);
      setError("No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <DialogShell
      dialogRef={dialogRef}
      labelledBy="add-asset-title"
      eyebrow={system.nombre}
      title="Añadir activo del catálogo"
      description="Añade una sesión del activo. El mismo símbolo puede repetirse con otra etiqueta, jornada y orden."
      isBusy={isSaving}
      onClose={onClose}
    >
      {available.length === 0 ? (
        <div className="px-5 py-5 sm:px-6">
          <div className="rounded-2xl border border-gold/20 bg-gold/[0.055] p-4 text-[12.5px] leading-relaxed text-gold">
            <p className="font-semibold text-gold">El catálogo de símbolos está vacío</p>
            <p className="mt-1">Crea un símbolo nuevo y quedará añadido a este sistema con su sesión.</p>
          </div>
          <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <button type="button" onClick={onClose} className="btn-ghost w-full cursor-pointer px-5 sm:w-auto">
              Cerrar
            </button>
            <button type="button" onClick={onCreateNew} className="btn-primary w-full cursor-pointer px-5 sm:w-auto">
              <Plus className="size-4" aria-hidden="true" />
              Crear nuevo símbolo
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5">
            {error ? (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2.5 rounded-2xl border border-coral/20 bg-coral/[0.065] px-4 py-3 text-[12.5px] leading-relaxed text-coral"
              >
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-coral" aria-hidden="true" />
                <p>{error}</p>
              </div>
            ) : null}

            <p id="add-asset-label" className="mb-2 text-[12.5px] font-semibold text-ink">
              Símbolo del catálogo
            </p>
            <div role="group" aria-labelledby="add-asset-label" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {available.map((asset) => {
                const selected = asset.id === selectedAssetId;
                return (
                  <button
                    key={asset.id}
                    type="button"
                    aria-pressed={selected}
                    disabled={isSaving}
                    onClick={() => {
                      setSelectedAssetId(asset.id);
                      setError(null);
                    }}
                    className={cn(
                      "flex min-h-[48px] items-center justify-between gap-2 rounded-[14px] border px-3.5 py-2.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:opacity-50",
                      selected
                        ? "border-mint/45 bg-mint/[0.09]"
                        : "border-line bg-inset hover:border-line-strong",
                    )}
                  >
                    <span className="truncate font-mono text-[12.5px] font-semibold text-ink">{asset.simbolo}</span>
                    {selected ? <Check className="size-3.5 shrink-0 text-mint" aria-hidden="true" /> : null}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={onCreateNew}
              className="mt-3 inline-flex items-center gap-1.5 text-[11px] font-semibold text-mint transition-colors hover:text-mint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              ¿No está? Crear un símbolo nuevo en este sistema
            </button>

            <SessionLabelField
              id="add-asset-session"
              value={sesion}
              onChange={(value) => {
                setSesion(value);
                setError(null);
              }}
              disabled={isSaving}
              usedLabels={configuredAssets
                .filter((configured) => configured.asset_id === selectedAssetId)
                .map((configured) => configured.sesion)}
            />

            <fieldset className="mt-5">
              <legend className="mb-2 text-[12.5px] font-semibold text-ink">Desplazamiento de jornada</legend>
              <div className="grid grid-cols-2 gap-2.5">
                {(
                  [
                    { value: "0", title: "Mismo día", description: "La fecha operativa es la fecha calendario." },
                    { value: "1", title: "Día siguiente", description: "Suma un día a la fecha calendario." },
                  ] as const
                ).map((option) => {
                  const selected = offset === option.value;
                  return (
                    <label
                      key={option.value}
                      className={cn(
                        "flex min-h-[60px] cursor-pointer items-start gap-2.5 rounded-[16px] border p-3 transition-colors duration-150 focus-within:ring-2 focus-within:ring-mint",
                        selected ? "border-mint/35 bg-mint/[0.065]" : "border-line bg-inset hover:border-line-strong",
                      )}
                    >
                      <input
                        type="radio"
                        name="offset-days"
                        value={option.value}
                        checked={selected}
                        onChange={() => setOffset(option.value)}
                        disabled={isSaving}
                        className="sr-only"
                      />
                      <span
                        className={cn(
                          "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
                          selected ? "border-mint" : "border-line-strong",
                        )}
                        aria-hidden="true"
                      >
                        {selected ? <span className="size-2 rounded-full bg-mint" /> : null}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[12px] font-semibold text-ink">{option.title}</span>
                        <span className="mt-1 block text-[10px] leading-snug text-dim">{option.description}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <div className="mt-4">
              <label htmlFor="add-asset-order" className="mb-2 block text-[12.5px] font-semibold text-ink">
                Orden intradía en {system.nombre}
              </label>
              <input
                id="add-asset-order"
                name="orden_intradia"
                type="number"
                inputMode="numeric"
                min="0"
                max="9999"
                step="1"
                value={order}
                onChange={(event) => {
                  setOrder(event.target.value);
                  setError(null);
                }}
                disabled={isSaving}
                className="field h-[52px] min-h-[52px] px-4 font-mono text-[15px] font-semibold"
              />
              <p className="mt-1.5 text-[10.5px] leading-relaxed text-dim">
                Desempata operaciones dentro de una misma fecha operativa. Sugerido: {suggestedOrder}.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-col-reverse gap-2.5 border-t border-line bg-surface px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
            <button type="button" onClick={onClose} disabled={isSaving} className="btn-ghost w-full cursor-pointer px-5 sm:w-auto">
              Cancelar
            </button>
            <button type="submit" disabled={isSaving || selectedAssetId === null} className="btn-primary w-full cursor-pointer px-5 sm:w-auto">
              {isSaving ? (
                <>
                  <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                  Añadiendo…
                </>
              ) : (
                <>
                  <Plus className="size-4" strokeWidth={2.2} aria-hidden="true" />
                  Añadir al sistema
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </DialogShell>
  );
}

/* ----------------------------- Nuevo símbolo ------------------------------ */

function NewSymbolDialog({
  system,
  suggestedOrder,
  onClose,
  onCreated,
}: {
  system: System;
  suggestedOrder: number;
  onClose: () => void;
  onCreated: (symbol: string) => void;
}) {
  const { createAsset, addSystemAsset } = useWorkspace();
  const dialogRef = useModalDialog(true);
  const [simbolo, setSimbolo] = useState("");
  const [sesion, setSesion] = useState(DEFAULT_SESSION_LABEL);
  const [offset, setOffset] = useState<"0" | "1">("1");
  const [order, setOrder] = useState(String(suggestedOrder));
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving) return;
    setError(null);

    const clean = simbolo.trim().toUpperCase();
    if (!clean) {
      setError("Escribe el símbolo del activo. Ejemplo: NAS100.");
      return;
    }
    if (clean.length > 20) {
      setError("El símbolo admite como máximo 20 caracteres.");
      return;
    }
    const parsedOrder = validateOrder(order);
    if (parsedOrder === null) {
      setError("Usa un número entero entre 0 y 9999 para el orden intradía.");
      return;
    }
    const cleanSession = normalizeSessionLabel(sesion);
    const sessionError = sessionLabelError(cleanSession);
    if (sessionError) {
      setError(sessionError);
      return;
    }

    setIsSaving(true);
    try {
      const assetResult = await createAsset({ simbolo: clean });
      if (assetResult.error || !assetResult.assetId) {
        setError(assetResult.error?.message ?? "No se pudo crear el símbolo.");
        return;
      }
      const linkResult = await addSystemAsset(system.id, assetResult.assetId, {
        sesion: cleanSession,
        desplazamiento_dia: offset === "1" ? 1 : 0,
        orden_intradia: parsedOrder,
      });
      if (linkResult.error) {
        setError(
          `El símbolo «${clean}» se creó en el catálogo, pero no se pudo añadir a ${system.nombre}: ${linkResult.error.message}`,
        );
        return;
      }
      onCreated(formatAssetSessionLabel(clean, cleanSession, true));
    } catch (caught) {
      console.error("[racha] Error inesperado creando símbolo:", caught);
      setError("No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <DialogShell
      dialogRef={dialogRef}
      labelledBy="new-symbol-title"
      eyebrow={system.nombre}
      title="Crear símbolo y añadirlo"
      description="El símbolo se crea en el catálogo global y queda configurado en este sistema con su sesión, jornada y orden."
      isBusy={isSaving}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5">
          {error ? (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-2xl border border-coral/20 bg-coral/[0.065] px-4 py-3 text-[12.5px] leading-relaxed text-coral"
            >
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-coral" aria-hidden="true" />
              <p>{error}</p>
            </div>
          ) : null}

          <label htmlFor="new-symbol" className="mb-2 block text-[12.5px] font-semibold text-ink">
            Símbolo
          </label>
          <input
            id="new-symbol"
            name="simbolo"
            type="text"
            autoFocus
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={20}
            value={simbolo}
            onChange={(event) => {
              setSimbolo(event.target.value.toUpperCase());
              setError(null);
            }}
            disabled={isSaving}
            placeholder="NAS100"
            className="field h-[52px] min-h-[52px] px-4 font-mono text-[14px] font-semibold uppercase tracking-[0.05em]"
          />
          <p className="mt-1.5 text-[10.5px] leading-relaxed text-dim">
            Se guarda en mayúsculas y sin espacios alrededor. No uses un símbolo que ya exista.
          </p>

          <SessionLabelField
            id="new-symbol-session"
            value={sesion}
            onChange={(value) => {
              setSesion(value);
              setError(null);
            }}
            disabled={isSaving}
          />

          <fieldset className="mt-4">
            <legend className="mb-2 text-[12.5px] font-semibold text-ink">Desplazamiento de jornada</legend>
            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  { value: "0", title: "Mismo día" },
                  { value: "1", title: "Día siguiente" },
                ] as const
              ).map((option) => {
                const selected = offset === option.value;
                return (
                  <label
                    key={option.value}
                    className={cn(
                      "flex min-h-[48px] cursor-pointer items-center justify-center rounded-[14px] border text-[12px] font-semibold transition-colors duration-150 focus-within:ring-2 focus-within:ring-mint",
                      selected ? "border-mint/40 bg-mint/[0.08] text-mint" : "border-line bg-inset text-mist hover:border-line-strong",
                    )}
                  >
                    <input
                      type="radio"
                      name="new-symbol-offset"
                      value={option.value}
                      checked={selected}
                      onChange={() => setOffset(option.value)}
                      disabled={isSaving}
                      className="sr-only"
                    />
                    {option.title}
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="mt-4">
            <label htmlFor="new-symbol-order" className="mb-2 block text-[12.5px] font-semibold text-ink">
              Orden intradía en {system.nombre}
            </label>
            <input
              id="new-symbol-order"
              name="orden_intradia"
              type="number"
              inputMode="numeric"
              min="0"
              max="9999"
              step="1"
              value={order}
              onChange={(event) => setOrder(event.target.value)}
              disabled={isSaving}
              className="field h-[52px] min-h-[52px] px-4 font-mono text-[15px] font-semibold"
            />
          </div>
        </div>
        <div className="flex shrink-0 flex-col-reverse gap-2.5 border-t border-line bg-surface px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <button type="button" onClick={onClose} disabled={isSaving} className="btn-ghost w-full cursor-pointer px-5 sm:w-auto">
            Cancelar
          </button>
          <button type="submit" disabled={isSaving} className="btn-primary w-full cursor-pointer px-5 sm:w-auto">
            {isSaving ? (
              <>
                <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                Creando…
              </>
            ) : (
              <>
                <Plus className="size-4" strokeWidth={2.2} aria-hidden="true" />
                Crear y añadir
              </>
            )}
          </button>
        </div>
      </form>
    </DialogShell>
  );
}

/* --------------------------- Editar activo del sistema -------------------- */

function EditAssetDialog({
  configured,
  system,
  usedLabels,
  onClose,
  onSaved,
}: {
  configured: SystemAsset;
  system: System;
  usedLabels: readonly string[];
  onClose: () => void;
  onSaved: (symbol: string) => void;
}) {
  const { updateSystemAsset } = useWorkspace();
  const dialogRef = useModalDialog(true);
  const [sesion, setSesion] = useState(configured.sesion);
  const [offset, setOffset] = useState<"0" | "1">(
    configured.desplazamiento_dia === 1 ? "1" : "0",
  );
  const [order, setOrder] = useState(String(configured.orden_intradia));
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving) return;
    const parsedOrder = validateOrder(order);
    if (parsedOrder === null) {
      setError("Usa un número entero entre 0 y 9999 para el orden intradía.");
      return;
    }
    const cleanSession = normalizeSessionLabel(sesion);
    const sessionError = sessionLabelError(cleanSession);
    if (sessionError) {
      setError(sessionError);
      return;
    }
    if (
      usedLabels.some(
        (label) => normalizeSessionLabel(label) === cleanSession,
      )
    ) {
      setError(
        `${configured.asset.simbolo} ya tiene una sesión «${cleanSession}» en este sistema. Usa otra etiqueta.`,
      );
      return;
    }
    setError(null);
    setIsSaving(true);
    try {
      const result = await updateSystemAsset(configured.id, {
        sesion: cleanSession,
        desplazamiento_dia: offset === "1" ? 1 : 0,
        orden_intradia: parsedOrder,
      });
      if (result.error) {
        setError(result.error.message);
        return;
      }
      onSaved(formatAssetSessionLabel(configured.asset.simbolo, cleanSession, true));
    } catch (caught) {
      console.error("[racha] Error inesperado actualizando activo del sistema:", caught);
      setError("No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <DialogShell
      dialogRef={dialogRef}
      labelledBy="edit-system-asset-title"
      eyebrow={`${system.nombre} · ${formatRR(system.rr_objetivo)}`}
      title={`Configurar ${formatAssetSessionLabel(configured.asset.simbolo, configured.sesion, true)}`}
      description="Estos valores solo afectan a esta sesión dentro de este sistema; las demás sesiones del mismo símbolo no cambian."
      isBusy={isSaving}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5">
          {error ? (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-2xl border border-coral/20 bg-coral/[0.065] px-4 py-3 text-[12.5px] leading-relaxed text-coral"
            >
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-coral" aria-hidden="true" />
              <p>{error}</p>
            </div>
          ) : null}

          <SessionLabelField
            id="edit-asset-session"
            value={sesion}
            onChange={(value) => {
              setSesion(value);
              setError(null);
            }}
            disabled={isSaving}
            usedLabels={usedLabels}
            hint="Renombrar la etiqueta conserva el vínculo de sus operaciones y reglas porque apuntan al id de esta sesión."
          />

          <fieldset>
            <legend className="mb-2 text-[12.5px] font-semibold text-ink">Desplazamiento de jornada</legend>
            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  { value: "0", title: "Mismo día", description: "La fecha operativa es la del calendario." },
                  { value: "1", title: "Día siguiente", description: "La operación cuenta para el día siguiente." },
                ] as const
              ).map((option) => {
                const selected = offset === option.value;
                return (
                  <label
                    key={option.value}
                    className={cn(
                      "flex min-h-[60px] cursor-pointer items-start gap-2.5 rounded-[16px] border p-3 transition-colors duration-150 focus-within:ring-2 focus-within:ring-mint",
                      selected ? "border-mint/35 bg-mint/[0.065]" : "border-line bg-inset hover:border-line-strong",
                    )}
                  >
                    <input
                      type="radio"
                      name="edit-asset-offset"
                      value={option.value}
                      checked={selected}
                      onChange={() => setOffset(option.value)}
                      disabled={isSaving}
                      className="sr-only"
                    />
                    <span
                      className={cn(
                        "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
                        selected ? "border-mint" : "border-line-strong",
                      )}
                      aria-hidden="true"
                    >
                      {selected ? <span className="size-2 rounded-full bg-mint" /> : null}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[12px] font-semibold text-ink">{option.title}</span>
                      <span className="mt-1 block text-[10px] leading-snug text-dim">{option.description}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="mt-4">
            <label htmlFor="edit-asset-order" className="mb-2 block text-[12.5px] font-semibold text-ink">
              Orden intradía
            </label>
            <input
              id="edit-asset-order"
              name="orden_intradia"
              type="number"
              inputMode="numeric"
              min="0"
              max="9999"
              step="1"
              value={order}
              onChange={(event) => {
                setOrder(event.target.value);
                setError(null);
              }}
              disabled={isSaving}
              className="field h-[52px] min-h-[52px] px-4 font-mono text-[15px] font-semibold"
            />
            <p className="mt-1.5 text-[10.5px] leading-relaxed text-dim">
              Número entero entre 0 y 9999. Desempata operaciones dentro del mismo día operativo.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-col-reverse gap-2.5 border-t border-line bg-surface px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <button type="button" onClick={onClose} disabled={isSaving} className="btn-ghost w-full cursor-pointer px-5 sm:w-auto">
            Cancelar
          </button>
          <button type="submit" disabled={isSaving} className="btn-primary w-full cursor-pointer px-5 sm:w-auto">
            {isSaving ? (
              <>
                <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                Guardando…
              </>
            ) : (
              <>
                <Check className="size-4" strokeWidth={2.2} aria-hidden="true" />
                Guardar configuración
              </>
            )}
          </button>
        </div>
      </form>
    </DialogShell>
  );
}

/* ---------------------------- Quitar activo ------------------------------- */

function RemoveAssetDialog({
  configured,
  system,
  tradeCount,
  onClose,
  onRemoved,
}: {
  configured: SystemAsset;
  system: System;
  tradeCount: number;
  onClose: () => void;
  onRemoved: (symbol: string) => void;
}) {
  const { removeSystemAsset } = useWorkspace();
  const dialogRef = useModalDialog(true);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function handleRemove() {
    if (isSaving || tradeCount > 0) return;
    setError(null);
    setIsSaving(true);
    try {
      const result = await removeSystemAsset(configured.id);
      if (result.error) {
        setError(result.error.message);
        return;
      }
      onRemoved(formatAssetSessionLabel(configured.asset.simbolo, configured.sesion, true));
    } catch (caught) {
      console.error("[racha] Error inesperado quitando activo del sistema:", caught);
      setError("No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <DialogShell
      dialogRef={dialogRef}
      labelledBy="remove-system-asset-title"
      eyebrow={system.nombre}
      title={`¿Quitar ${formatAssetSessionLabel(configured.asset.simbolo, configured.sesion, true)} de este sistema?`}
      description="Se quitará únicamente esta sesión: las demás sesiones del mismo activo y de otros sistemas no se tocan."
      isBusy={isSaving}
      onClose={onClose}
    >
      <div className="px-5 py-4 sm:px-6 sm:py-5">
        {tradeCount > 0 ? (
          <div className="rounded-2xl border border-gold/20 bg-gold/[0.055] px-4 py-3 text-[12px] leading-relaxed text-gold">
            Esta sesión tiene <strong className="font-semibold">{tradeCount}</strong>{" "}
            {tradeCount === 1 ? "operación vinculada" : "operaciones vinculadas"} en la Bitácora.
            No se puede quitar mientras conserve historial: elimina o reasigna esas operaciones
            primero. Así nunca se pierde ni queda huérfano ningún trade.
          </div>
        ) : (
          <div className="rounded-2xl border border-gold/20 bg-gold/[0.055] px-4 py-3 text-[12px] leading-relaxed text-gold">
            Esta sesión no tiene operaciones. Se quitará también de las cuentas que la tuvieran
            asignada en este R:R. El símbolo global y sus otras sesiones o sistemas no se tocan.
          </div>
        )}
        {error ? (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-2xl border border-coral/20 bg-coral/[0.065] px-4 py-3 text-[12px] leading-relaxed text-coral"
          >
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-coral" aria-hidden="true" />
            <p>{error}</p>
          </div>
        ) : null}
        <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={isSaving} className="btn-ghost w-full cursor-pointer px-5 sm:w-auto">
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleRemove}
            disabled={isSaving || tradeCount > 0}
            className="inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[14px] border border-coral/30 bg-coral/[0.12] px-5 text-[13.5px] font-bold text-coral transition-colors duration-150 hover:border-coral/45 hover:bg-coral/[0.17] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral disabled:cursor-wait disabled:opacity-55 sm:w-auto"
          >
            {isSaving ? (
              <>
                <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                Quitando…
              </>
            ) : (
              <>
                <Trash2 className="size-4" strokeWidth={1.9} aria-hidden="true" />
                Quitar del sistema
              </>
            )}
          </button>
        </div>
      </div>
    </DialogShell>
  );
}

/* ========================================================================== */
/*  Vista principal                                                           */
/* ========================================================================== */

/**
 * Bitácora Maestra: sistemas operativos (R:R), activos configurados por
 * sistema y registro único de operaciones. Las cuentas solo leen de aquí.
 */
export function LogbookView() {
  const {
    systems,
    systemAssets,
    trades,
    rules,
    portfolios,
    activePortfolio,
    setSystemActive,
  } = useWorkspace();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [modal, setModal] = useState<LogbookModal>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [togglingSystem, setTogglingSystem] = useState<string | null>(null);
  // La Bitácora abre limpia: solo operaciones reales. Los datos demo (es_demo)
  // quedan detrás de un interruptor explícito para no mezclarse con las métricas.
  const [showDemo, setShowDemo] = useState(false);
  // La Bitácora siempre abre con todo el histórico. Este filtro opcional solo
  // se ofrece cuando la cuenta activa tiene un corte operativo configurado.
  const [onlyFromStart, setOnlyFromStart] = useState(false);
  // Filtro del historial por Activo · Sesión (system_asset_id exacto).
  // null = todos los activos/sesiones del sistema seleccionado.
  const [historySessionId, setHistorySessionId] = useState<number | null>(null);
  const historySectionRef = useRef<HTMLElement | null>(null);
  const historyResultsRef = useRef<HTMLDivElement | null>(null);
  const historySelectRef = useRef<HTMLSelectElement | null>(null);
  const pendingHistoryScrollRef = useRef(false);

  const sortedSystems = useMemo(() => sortSystems(systems), [systems]);
  const selectedSystem =
    sortedSystems.find((system) => system.id === selectedId) ?? sortedSystems[0] ?? null;
  const effectiveSelectedId = selectedSystem?.id ?? null;

  const selectedAssets = useMemo(
    () =>
      selectedSystem
        ? sortSystemAssets(systemAssets.filter((configured) => configured.system_id === selectedSystem.id))
        : [],
    [selectedSystem, systemAssets],
  );
  const historySessionOptions = useMemo(
    () => buildHistorySessionOptions(selectedAssets),
    [selectedAssets],
  );
  const selectedHistorySession = useMemo(
    () =>
      historySessionId === null
        ? null
        : historySessionOptions.find(
            (option) => option.systemAssetId === historySessionId,
          ) ?? null,
    [historySessionId, historySessionOptions],
  );

  const accountStartDate = normalizePortfolioStartDate(activePortfolio?.fecha_inicio);
  const visibleTrades = useMemo(() => {
    const logbookTrades = selectLogbookTrades(trades, showDemo);
    if (!onlyFromStart || !accountStartDate) return logbookTrades;
    return logbookTrades.filter((trade) =>
      isTradeIncludedByPortfolioStartDate(trade, accountStartDate),
    );
  }, [trades, showDemo, onlyFromStart, accountStartDate]);
  const demoCount = useMemo(() => trades.filter((trade) => trade.es_demo).length, [trades]);

  const selectedTrades = useMemo(
    () =>
      selectedSystem
        ? visibleTrades
            .filter((trade) => trade.system_id === selectedSystem.id)
            .sort(
              (a, b) =>
                b.fecha_operativa.localeCompare(a.fecha_operativa) ||
                b.created_at.localeCompare(a.created_at) ||
                b.id.localeCompare(a.id),
          )
        : [],
    [selectedSystem, visibleTrades],
  );
  const historySessionTrades = useMemo(
    () =>
      selectedHistorySession
        ? filterTradesBySystemAsset(
            selectedTrades,
            selectedHistorySession.systemAssetId,
          )
        : [],
    [selectedTrades, selectedHistorySession],
  );
  const historySessionSummary = useMemo(
    () =>
      selectedHistorySession
        ? summarizeSessionHistory(historySessionTrades)
        : null,
    [selectedHistorySession, historySessionTrades],
  );
  const hiddenDemoInSystem = useMemo(
    () =>
      selectedSystem
        ? trades.filter(
            (trade) => trade.es_demo && trade.system_id === selectedSystem.id,
          ).length
        : 0,
    [selectedSystem, trades],
  );

  const selectedAccounts = useMemo(
    () =>
      selectedSystem
        ? portfolios.filter((portfolio) =>
            rules.some(
              (rule) =>
                rule.portfolio_id === portfolio.id &&
                rule.system_id === selectedSystem.id &&
                rule.incluido_en_simulacion,
            ),
          )
        : [],
    [selectedSystem, portfolios, rules],
  );

  const tradeSummary = useMemo(() => {
    const total = selectedTrades.length;
    const totalR = selectedTrades.reduce((sum, trade) => sum + Number(trade.resultado_r), 0);
    const wins = selectedTrades.filter((trade) => Number(trade.resultado_r) > 0).length;
    return { total, totalR, winRate: total > 0 ? (wins / total) * 100 : null };
  }, [selectedTrades]);

  const systemModal = useMemo(() => {
    if (!modal) return null;
    if (modal.kind === "new-system") return { kind: modal.kind } as const;
    if (modal.kind !== "add-asset" && modal.kind !== "new-symbol") return null;
    const systemId = modal.systemId;
    const system = sortedSystems.find((candidate) => candidate.id === systemId) ?? null;
    if (!system) return null;
    return { ...modal, system } as const;
  }, [modal, sortedSystems]);

  const configuredModal = useMemo(() => {
    if (!modal || (modal.kind !== "edit-asset" && modal.kind !== "remove-asset")) return null;
    const configured = systemAssets.find((item) => item.id === modal.systemAssetId) ?? null;
    if (!configured) return null;
    const system = systems.find((candidate) => candidate.id === configured.system_id) ?? null;
    return system ? { configured, system } : null;
  }, [modal, systemAssets, systems]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    setToggleError(null);
  }, [effectiveSelectedId]);

  useEffect(() => {
    pendingHistoryScrollRef.current = false;
    setHistorySessionId(null);
  }, [effectiveSelectedId]);

  useEffect(() => {
    if (historySessionId === null) return;
    if (
      !historySessionOptions.some(
        (option) => option.systemAssetId === historySessionId,
      )
    ) {
      pendingHistoryScrollRef.current = false;
      setHistorySessionId(null);
    }
  }, [historySessionId, historySessionOptions]);

  useEffect(() => {
    if (!pendingHistoryScrollRef.current) return;
    if (!selectedHistorySession) return;
    pendingHistoryScrollRef.current = false;
    scrollToHistoryResults();
  }, [selectedHistorySession]);

  async function handleToggleSystem(system: System) {
    if (togglingSystem) return;
    setToggleError(null);
    setTogglingSystem(system.id);
    const result = await setSystemActive(system.id, !system.activo);
    if (result.error) setToggleError(result.error.message);
    else setNotice(system.activo ? `${system.nombre} quedó pausado.` : `${system.nombre} volvió a estar activo.`);
    setTogglingSystem(null);
  }

  function handleSystemCreated(systemId: string | undefined, label: string) {
    setModal(null);
    if (systemId) setSelectedId(systemId);
    setNotice(`Sistema «${label}» creado. Ahora añádele sus activos.`);
  }

  function handleOpenHistory(systemAssetId: number) {
    if (!selectedAssets.some((configured) => configured.id === systemAssetId)) return;
    if (historySessionId === systemAssetId) {
      scrollToHistoryResults();
      return;
    }
    pendingHistoryScrollRef.current = true;
    setHistorySessionId(systemAssetId);
  }

  function scrollToHistoryResults() {
    const prefersReducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.requestAnimationFrame(() => {
      (historyResultsRef.current ?? historySectionRef.current)?.scrollIntoView({
        behavior: prefersReducedMotion ? "auto" : "smooth",
        block: "start",
      });
      historySelectRef.current?.focus({ preventScroll: true });
    });
  }

  const latestTrades = selectedTrades.slice(0, 12);
  const displayedTrades = selectedHistorySession ? historySessionTrades : latestTrades;
  const selectedHistorySessionTitle = selectedHistorySession
    ? `${selectedHistorySession.code} ${selectedHistorySession.label}`
    : null;
  const existingSystemForModal =
    systemModal && systemModal.kind !== "new-system" ? systemModal.system : null;

  return (
    <div className="pb-1">
      <PageHeader
        eyebrow="Bitácora Maestra · Sistemas operativos"
        title={
          <>
            Tu bitácora, <span className="text-mint">una sola vez.</span>
          </>
        }
        description="Registra cada operación real por Sistema (R:R) y Activo. Las cuentas y portafolios se alimentan automáticamente de aquí según los pares que les asignes, sin duplicar nada. Por defecto solo se muestran las operaciones reales."
        action={
          <QuickTradeButton systemId={effectiveSelectedId} label="Registrar trade" />
        }
      />

      {notice ? (
        <div
          role="status"
          aria-live="polite"
          className="rise mt-5 flex items-start gap-2.5 rounded-2xl border border-mint/15 bg-mint/[0.05] px-4 py-3 text-[12.5px] leading-relaxed text-mint"
        >
          <Check className="mt-0.5 size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
          <p>{notice}</p>
        </div>
      ) : null}

      {selectedSystem ? (
        <DailyClosingChecklist
          selectedSystemId={selectedSystem.id}
          onSelectSystem={setSelectedId}
          onOpenHistory={handleOpenHistory}
        />
      ) : null}

      <section className="surface-card mt-5 px-4 py-4 sm:px-5" aria-label="Cómo funciona la Bitácora Maestra">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-[12px] border border-mint/15 bg-mint/[0.05] text-mint">
            <BookOpenText className="size-[17px]" strokeWidth={1.8} aria-hidden="true" />
          </span>
          <p className="text-[12px] leading-relaxed text-mist">
            <strong className="font-semibold text-ink">Un registro, muchas cuentas.</strong> Cada
            operación pertenece a un Sistema R:R y a un Activo. Una cuenta combina los pares que
            marques en{" "}
            <Link href="/cuentas" className="text-mint underline decoration-mint/30 underline-offset-2 hover:text-mint-bright">
              Cuentas
            </Link>
            ; si cambias un registro aquí, todas las cuentas que lo lean se actualizan.
          </p>
        </div>
      </section>

      {/* Tabs de sistemas */}
      <section className="mt-5" aria-labelledby="systems-nav-title">
        <div className="mb-2.5 flex items-center justify-between gap-3">
          <p id="systems-nav-title" className="eyebrow text-faint">
            Sistemas operativos
          </p>
          <button
            type="button"
            onClick={() => setModal({ kind: "new-system" })}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-mint/25 bg-mint/[0.06] px-3.5 py-1.5 text-[11.5px] font-semibold text-mint transition-colors hover:border-mint/45 hover:bg-mint/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
          >
            <Plus className="size-3.5" strokeWidth={2.3} aria-hidden="true" />
            Nuevo sistema R:R
          </button>
        </div>

        {sortedSystems.length === 0 ? (
          <div className="surface-card p-6 text-center sm:p-8">
            <p className="text-[15px] font-semibold text-ink">Aún no hay sistemas operativos</p>
            <p className="mx-auto mt-2 max-w-md text-[12.5px] leading-relaxed text-mist">
              La migración crea automáticamente «Sistema 1:0.5» y «Sistema 1:0.75». Si estás en
              una base vacía o quieres otro R:R, crea un sistema nuevo y añádele sus activos.
            </p>
            <button
              type="button"
              onClick={() => setModal({ kind: "new-system" })}
              className="btn-primary mt-5 cursor-pointer px-5"
            >
              <Plus className="size-4" aria-hidden="true" />
              Crear primer sistema
            </button>
          </div>
        ) : (
          <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Sistemas operativos">
            {sortedSystems.map((system) => {
              const selected = system.id === effectiveSelectedId;
              const assetCount = systemAssets.filter((item) => item.system_id === system.id).length;
              const tradeCount = visibleTrades.filter((trade) => trade.system_id === system.id).length;
              return (
                <button
                  key={system.id}
                  type="button"
                  role="tab"
                  id={`system-tab-${system.id}`}
                  aria-selected={selected}
                  aria-controls="system-panel"
                  onClick={() => setSelectedId(system.id)}
                  className={cn(
                    "flex min-h-[4.1rem] shrink-0 flex-col items-start justify-center gap-1 rounded-2xl border px-4 py-2.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                    selected
                      ? "border-mint/40 bg-mint/[0.09]"
                      : "border-line bg-inset hover:border-line-strong",
                  )}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className={cn(
                        "size-1.5 rounded-full",
                        system.activo ? (selected ? "bg-mint" : "bg-mint/60") : "bg-gold/70",
                      )}
                      aria-hidden="true"
                    />
                    <span className={cn("text-[12.5px] font-semibold", selected ? "text-ink" : "text-mist")}>
                      {system.nombre}
                    </span>
                    <span className="rounded-full border border-line px-1.5 py-0.5 font-mono text-[8.5px] text-dim">
                      {formatRR(system.rr_objetivo)}
                    </span>
                  </span>
                  <span className="pl-3.5 font-mono text-[9px] uppercase tracking-[0.07em] text-dim">
                    {assetCount} {assetCount === 1 ? "activo" : "activos"} · {tradeCount}{" "}
                    {tradeCount === 1 ? "operación" : "operaciones"}
                    {!system.activo ? " · pausado" : ""}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {selectedSystem ? (
        <div
          id="system-panel"
          role="tabpanel"
          aria-labelledby={`system-tab-${selectedSystem.id}`}
          className="mt-5 space-y-4 sm:space-y-5"
        >
          {!selectedSystem.activo ? (
            <div className="flex items-start gap-2.5 rounded-2xl border border-gold/20 bg-gold/[0.055] px-4 py-3 text-[12px] leading-relaxed text-gold">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-gold" aria-hidden="true" />
              <p>
                <strong className="font-semibold text-gold">Sistema pausado.</strong> No
                alimenta ninguna cuenta y no aparece para registrar operaciones hasta que lo
                reactives. Sus operaciones históricas se conservan.
              </p>
            </div>
          ) : null}

          {toggleError ? (
            <div role="alert" className="flex items-start gap-2.5 rounded-2xl border border-coral/20 bg-coral/[0.065] px-4 py-3 text-[12px] leading-relaxed text-coral">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-coral" aria-hidden="true" />
              <p>{toggleError}</p>
            </div>
          ) : null}

          {/* Sistema seleccionado y sus activos */}
          <section className="surface-card overflow-hidden" aria-labelledby="selected-system-title">
            <div className="hairline-top" aria-hidden="true" />
            <div className="p-5 sm:p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="eyebrow text-mint">Sistema seleccionado</p>
                  <h2
                    id="selected-system-title"
                    className="mt-2 text-[24px] font-semibold tracking-[-0.04em] text-ink"
                  >
                    {selectedSystem.nombre}
                  </h2>
                  <p className="mt-1.5 text-[12.5px] leading-relaxed text-mist">
                    Objetivo <strong className="font-mono font-semibold text-mint">+{formatRRValue(selectedSystem.rr_objetivo)}R</strong>{" "}
                    frente a −1R. R:R = {formatRR(selectedSystem.rr_objetivo)}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleSystem(selectedSystem)}
                  disabled={togglingSystem === selectedSystem.id}
                  className={cn(
                    "inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-full border px-4 py-2 text-[11.5px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:cursor-wait disabled:opacity-60",
                    selectedSystem.activo
                      ? "border-line bg-veil text-mist hover:border-gold/30 hover:text-gold"
                      : "border-mint/30 bg-mint/[0.08] text-mint hover:border-mint/50",
                  )}
                >
                  {togglingSystem === selectedSystem.id ? (
                    <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : selectedSystem.activo ? (
                    <PauseCircle className="size-4" strokeWidth={1.9} aria-hidden="true" />
                  ) : (
                    <PlayCircle className="size-4" strokeWidth={1.9} aria-hidden="true" />
                  )}
                  {selectedSystem.activo ? "Pausar sistema" : "Reactivar sistema"}
                </button>
              </div>

              <dl className="mt-5 grid grid-cols-3 divide-x divide-line overflow-hidden rounded-2xl border border-line bg-inset">
                <div className="px-4 py-3.5">
                  <dt className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">Pares configurados</dt>
                  <dd className="mt-1 font-mono text-[20px] font-semibold tracking-[-0.04em] text-ink tabular-nums">
                    {selectedAssets.length}
                  </dd>
                </div>
                <div className="px-4 py-3.5">
                  <dt className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">Operaciones</dt>
                  <dd className="mt-1 font-mono text-[20px] font-semibold tracking-[-0.04em] text-ink tabular-nums">
                    {tradeSummary.total}
                  </dd>
                </div>
                <div className="px-4 py-3.5">
                  <dt className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">Cuentas que lo leen</dt>
                  <dd className="mt-1 font-mono text-[20px] font-semibold tracking-[-0.04em] text-ink tabular-nums">
                    {selectedAccounts.length}
                  </dd>
                </div>
              </dl>
              <p className="mt-2.5 text-[10.5px] leading-relaxed text-dim">
                {selectedAccounts.length === 0
                  ? "Ninguna cuenta incluye todavía activos de este sistema. Asígnalos en Cuentas."
                  : `Lo leen: ${selectedAccounts.map((portfolio) => portfolio.nombre).join(", ")}.`}
              </p>

              <div className="mt-6 border-t border-line pt-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="eyebrow text-faint">Activos que operan en este sistema</p>
                    <p className="mt-1.5 text-[12px] leading-relaxed text-mist">
                      Cada sesión del activo tiene su propia etiqueta, desplazamiento de jornada y
                      orden intradía. El mismo símbolo puede repetirse con otra sesión.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setModal({ kind: "add-asset", systemId: selectedSystem.id })
                      }
                      className="btn-ghost min-h-10 cursor-pointer px-3.5 text-[11.5px]"
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      Añadir activo
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setModal({ kind: "new-symbol", systemId: selectedSystem.id })
                      }
                      className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border border-line px-3.5 py-2 text-[11.5px] font-semibold text-mist transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      Nuevo símbolo
                    </button>
                  </div>
                </div>

                {selectedAssets.length === 0 ? (
                  <div className="mt-4 rounded-2xl border border-dashed border-line bg-inset px-5 py-7 text-center">
                    <span className="mx-auto flex size-10 items-center justify-center rounded-2xl border border-line bg-veil text-mint">
                      <Layers className="size-[18px]" strokeWidth={1.7} aria-hidden="true" />
                    </span>
                    <p className="mt-3 text-[13.5px] font-semibold text-ink">Este sistema aún no tiene activos</p>
                    <p className="mx-auto mt-1.5 max-w-md text-[11.5px] leading-relaxed text-dim">
                      Añade uno del catálogo (XAUUSD, JP225, HK50, UK100…) o crea un símbolo nuevo.
                      Sin activos configurados no se pueden registrar operaciones en este R:R.
                    </p>
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setModal({ kind: "add-asset", systemId: selectedSystem.id })
                        }
                        className="btn-primary min-h-10 cursor-pointer px-4 text-[11.5px]"
                      >
                        <Plus className="size-3.5" aria-hidden="true" />
                        Añadir activo del catálogo
                      </button>
                    </div>
                  </div>
                ) : (
                  <ul className="mt-4 grid gap-2.5 sm:grid-cols-2">
                    {selectedAssets.map((configured) => (
                      <li
                        key={configured.id}
                        className="flex items-center justify-between gap-3 rounded-[18px] border border-line bg-inset px-3.5 py-3"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className="flex size-10 shrink-0 items-center justify-center rounded-[12px] border border-mint/15 bg-mint/[0.05] font-mono text-[10.5px] font-medium tabular-nums text-mint"
                            title={`Orden intradía ${configured.orden_intradia}`}
                          >
                            {String(configured.orden_intradia).padStart(2, "0")}
                          </span>
                          <div className="min-w-0">
                            <p
                              className="truncate font-mono text-[13px] font-semibold tracking-[0.005em] text-ink"
                              title={formatAssetSessionLabel(
                                configured.asset.simbolo,
                                configured.sesion,
                                true,
                              )}
                            >
                              {formatAssetSessionLabel(
                                configured.asset.simbolo,
                                configured.sesion,
                                true,
                              )}
                            </p>
                            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-dim">
                              <span>Orden {configured.orden_intradia}</span>
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-medium",
                                  configured.desplazamiento_dia === 1
                                    ? "border-line bg-veil text-mist"
                                    : "border-mint/15 bg-mint/[0.05] text-mint",
                                )}
                              >
                                {offsetLabel(configured.desplazamiento_dia)}
                              </span>
                              <span className="font-mono">+{formatRRValue(selectedSystem.rr_objetivo)}R</span>
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              setModal({ kind: "edit-asset", systemAssetId: configured.id })
                            }
                            aria-label={`Editar sesión ${formatAssetSessionLabel(configured.asset.simbolo, configured.sesion, true)} en ${selectedSystem.nombre}`}
                            title="Editar sesión, jornada y orden"
                            className="inline-flex size-9 items-center justify-center rounded-xl text-dim transition-colors hover:bg-mint/[0.07] hover:text-mint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
                          >
                            <Settings2 className="size-[15px]" strokeWidth={1.85} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setModal({ kind: "remove-asset", systemAssetId: configured.id })
                            }
                            aria-label={`Quitar ${formatAssetSessionLabel(configured.asset.simbolo, configured.sesion, true)} de ${selectedSystem.nombre}`}
                            title="Quitar sesión del sistema"
                            className="inline-flex size-9 items-center justify-center rounded-xl text-dim transition-colors hover:bg-coral/[0.08] hover:text-coral focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral"
                          >
                            <Trash2 className="size-[15px]" strokeWidth={1.85} aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>

          {/* Operaciones del sistema en la Bitácora Maestra */}
          <section
            ref={historySectionRef}
            id="bitacora-historial"
            className="surface-card scroll-mt-24 overflow-hidden"
            aria-labelledby="system-log-title"
          >
            <div className="flex flex-col gap-4 px-5 pb-3 pt-5 sm:flex-row sm:items-start sm:justify-between sm:px-6 sm:pt-6">
              <div>
                <p className="eyebrow text-mint">Registro maestro · {selectedSystem.nombre}</p>
                <h2
                  id="system-log-title"
                  className="mt-2 text-[21px] font-semibold tracking-[-0.035em] text-ink"
                >
                  Operaciones de este sistema
                </h2>
                <p className="mt-1.5 max-w-xl text-[12.5px] leading-relaxed text-mist">
                  Se registran una vez aquí. Editar o eliminar una fila recalcula todas las cuentas
                  que lean su par Activo + Sistema R:R.
                </p>
                <div className="mt-4 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                  <label
                    htmlFor="history-session-filter"
                    className="shrink-0 text-[10px] font-medium uppercase tracking-[0.09em] text-dim"
                  >
                    Activo · Sesión
                  </label>
                  <div className="relative w-full sm:max-w-[340px]">
                    <select
                      ref={historySelectRef}
                      id="history-session-filter"
                      value={
                        selectedHistorySession
                          ? String(selectedHistorySession.systemAssetId)
                          : "all"
                      }
                      onChange={(event) => {
                        const value = event.target.value;
                        setHistorySessionId(value === "all" ? null : Number(value));
                      }}
                      aria-label="Filtrar historial por Activo · Sesión"
                      className="field h-11 min-h-11 w-full cursor-pointer appearance-none pl-3 pr-9 text-[12px] font-medium"
                    >
                      <option value="all">Todos los activos/sesiones</option>
                      {historySessionOptions.map((option) => (
                        <option
                          key={option.systemAssetId}
                          value={option.systemAssetId}
                        >
                          {option.code} {option.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-dim"
                      strokeWidth={1.9}
                      aria-hidden="true"
                    />
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
                  <div
                    role="group"
                    aria-label="Operaciones visibles en la Bitácora"
                    className="inline-flex rounded-xl border border-line bg-inset p-1"
                  >
                    <button
                      type="button"
                      aria-pressed={!showDemo}
                      onClick={() => setShowDemo(false)}
                      className={cn(
                        "inline-flex min-h-8 items-center rounded-lg px-3 font-mono text-[10px] font-semibold tracking-[0.05em] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                        !showDemo ? "bg-mint/[0.12] text-mint" : "text-dim hover:text-ink",
                      )}
                    >
                      Solo reales
                    </button>
                    <button
                      type="button"
                      aria-pressed={showDemo}
                      onClick={() => setShowDemo(true)}
                      className={cn(
                        "inline-flex min-h-8 items-center rounded-lg px-3 font-mono text-[10px] font-semibold tracking-[0.05em] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                        showDemo ? "bg-sky/[0.12] text-sky" : "text-dim hover:text-ink",
                      )}
                    >
                      Incluir demo{demoCount > 0 ? ` (${demoCount})` : ""}
                    </button>
                  </div>
                  {accountStartDate ? (
                    <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-line bg-inset px-3 text-[10.5px] font-medium text-mist transition-colors hover:border-line-strong">
                      <input
                        type="checkbox"
                        checked={onlyFromStart}
                        onChange={(event) => setOnlyFromStart(event.target.checked)}
                        className="size-3.5 shrink-0 accent-mint"
                      />
                      <span>
                        Solo desde el inicio de la cuenta{" "}
                        <span className="font-mono text-[9.5px] text-dim">
                          ({formatDateWithYear(accountStartDate)})
                        </span>
                      </span>
                    </label>
                  ) : null}
                  <p className="text-[10.5px] leading-relaxed text-dim">
                    {showDemo
                      ? demoCount > 0
                        ? `Mostrando ${demoCount} ${demoCount === 1 ? "operación demo" : "operaciones demo"} marcadas «Demo», además de las reales.`
                        : "Aún no hay operaciones demo para mostrar."
                      : demoCount > 0
                        ? `${demoCount} ${demoCount === 1 ? "operación demo oculta" : "operaciones demo ocultas"}. Activa «Incluir demo» para verlas.`
                        : "Solo verás tus operaciones reales."}
                    {accountStartDate && onlyFromStart
                      ? ` Filtro activo: se muestran solo las operaciones del ${formatDateWithYear(accountStartDate)} en adelante.`
                      : ""}
                  </p>
                </div>
              </div>
              <QuickTradeButton
                systemId={selectedSystem.id}
                label="Registrar operación"
                className="shrink-0"
              />
            </div>

            <div
              ref={historyResultsRef}
              data-history-results
              className="scroll-mt-24"
            >
              {selectedHistorySession &&
              historySessionSummary &&
              selectedHistorySessionTitle ? (
                <SessionHistorySummaryBar
                  title={selectedHistorySessionTitle}
                  summary={historySessionSummary}
                  onClear={() => setHistorySessionId(null)}
                />
              ) : null}

            {selectedTrades.length === 0 ? (
              <div className="flex flex-col items-center px-6 pb-10 pt-4 text-center">
                <span className="flex size-12 items-center justify-center rounded-2xl border border-line bg-veil text-mint">
                  <BookOpenText className="size-[21px]" strokeWidth={1.65} aria-hidden="true" />
                </span>
                <h3 className="mt-4 text-[16px] font-semibold tracking-[-0.02em] text-ink">
                  Sin operaciones en {selectedSystem.nombre}
                </h3>
                {onlyFromStart && accountStartDate ? (
                  <p className="mt-2 max-w-[360px] text-[12.5px] leading-[1.72] text-mist">
                    El filtro «Solo desde el inicio de la cuenta» oculta las operaciones
                    anteriores al {formatDateWithYear(accountStartDate)}. Desactívalo para ver
                    todo el histórico de la Bitácora.
                  </p>
                ) : !showDemo && hiddenDemoInSystem > 0 ? (
                  <p className="mt-2 max-w-[360px] text-[12.5px] leading-[1.72] text-mist">
                    Hay {hiddenDemoInSystem}{" "}
                    {hiddenDemoInSystem === 1 ? "operación demo oculta" : "operaciones demo ocultas"}{" "}
                    en este sistema. Activa «Incluir demo» para verlas; por defecto la Bitácora
                    solo muestra tus operaciones reales.
                  </p>
                ) : (
                  <p className="mt-2 max-w-[360px] text-[12.5px] leading-[1.72] text-mist">
                    La Bitácora Maestra arranca vacía. Usa «Registrar operación» para anotar tu
                    primera operación real con este R:R.
                  </p>
                )}
                {selectedAssets.length === 0 ? (
                  <p className="mt-3 inline-flex items-center gap-1.5 text-[11px] text-gold">
                    <TriangleAlert className="size-3.5" aria-hidden="true" />
                    Primero añade al menos un activo a este sistema.
                  </p>
                ) : null}
              </div>
            ) : (
              <>
                {!selectedHistorySession ? (
                  <div className="mx-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-line bg-inset px-4 py-3 text-[11.5px] text-mist sm:mx-6">
                    <span className="inline-flex items-center gap-2">
                      <span className="size-1.5 rounded-full bg-mint" aria-hidden="true" />
                      <strong className="font-semibold text-ink">{tradeSummary.total}</strong>{" "}
                      {tradeSummary.total === 1 ? "operación" : "operaciones"}
                    </span>
                    <span className="text-faint" aria-hidden="true">/</span>
                    <span>
                      R acumulado{" "}
                      <strong
                        className={cn(
                          "font-mono font-semibold",
                          tradeSummary.totalR > 0 ? "text-mint" : tradeSummary.totalR < 0 ? "text-coral" : "text-ink",
                        )}
                      >
                        {formatR(tradeSummary.totalR)}
                      </strong>
                    </span>
                    <span className="text-faint" aria-hidden="true">/</span>
                    <span>
                      Acierto{" "}
                      <strong className="font-mono font-semibold text-ink">
                        {tradeSummary.winRate === null
                          ? "—"
                          : formatPercent(tradeSummary.winRate, { decimals: 1 })}
                      </strong>
                    </span>
                  </div>
                ) : null}

                {displayedTrades.length === 0 ? (
                  <div className="flex flex-col items-center px-6 pb-8 pt-5 text-center">
                    <span className="flex size-11 items-center justify-center rounded-2xl border border-line bg-veil text-dim">
                      <BookOpenText
                        className="size-[19px]"
                        strokeWidth={1.7}
                        aria-hidden="true"
                      />
                    </span>
                    <h3 className="mt-3 text-[14.5px] font-semibold tracking-[-0.02em] text-ink">
                      Sin operaciones visibles en esta sesión
                    </h3>
                    <p className="mt-1.5 max-w-[380px] text-[12px] leading-relaxed text-mist">
                      No hay operaciones de {selectedHistorySessionTitle ?? "esta sesión"} con los
                      filtros actuales. Puedes cambiar entre «Solo reales» e «Incluir demo»,
                      ajustar el corte de cuenta o limpiar el filtro de sesión.
                    </p>
                  </div>
                ) : (
                  <ul
                    className="mt-3 px-5 pb-1 sm:px-6"
                    data-history-trade-list
                    aria-label="Operaciones del historial"
                  >
                    {displayedTrades.map((trade) => {
                    const result = Number(trade.resultado_r);
                    const rawSymbol = trade.asset?.simbolo ?? "—";
                    const symbol = formatTradeSessionLabel(rawSymbol, trade.sesion);
                    return (
                      <li
                        key={trade.id}
                        data-system-asset-id={trade.system_asset_id}
                        className="flex items-center justify-between gap-2 border-t border-line py-3 first:border-t-0"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex size-9 shrink-0 items-center justify-center rounded-[11px] border border-line bg-veil font-mono text-[9px] font-semibold text-mint">
                            {symbol.slice(0, 3)}
                          </span>
                          <div className="min-w-0">
                            <p className="flex items-center gap-1.5 truncate font-mono text-[12.5px] font-semibold tracking-[0.005em] text-ink">
                              {symbol}
                              {trade.es_demo ? (
                                <span className="rounded-full border border-sky/20 bg-sky/[0.06] px-1.5 py-0.5 font-sans text-[8px] font-semibold uppercase tracking-[0.08em] text-sky">
                                  Demo
                                </span>
                              ) : null}
                            </p>
                            <p className="mt-0.5 truncate text-[10.5px] text-dim">
                              {formatDateShort(trade.fecha_operativa)}
                              {trade.etiqueta_ejecucion ? ` · ${trade.etiqueta_ejecucion}` : ""}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <div className="text-right">
                            <p
                              className={cn(
                                "font-mono text-[12.5px] font-semibold tabular-nums",
                                result > 0 ? "text-mint" : result < 0 ? "text-coral" : "text-mist",
                              )}
                            >
                              {formatR(result)}
                            </p>
                            <p className="mt-0.5 text-[10px] text-dim">
                              Plan {formatRR(trade.rr_planificado)}
                            </p>
                          </div>
                          <TradeRowActions trade={trade} assetSymbol={symbol} />
                        </div>
                      </li>
                    );
                    })}
                  </ul>
                )}

                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-line bg-veil-soft px-5 py-3 text-[10.5px] text-dim sm:px-6">
                  <span>
                    {selectedHistorySessionTitle
                      ? displayedTrades.length > 0
                        ? `Mostrando todas las ${displayedTrades.length} ${
                            displayedTrades.length === 1 ? "operación" : "operaciones"
                          } de ${selectedHistorySessionTitle}.`
                        : `Sin operaciones visibles para ${selectedHistorySessionTitle} con los filtros actuales.`
                      : selectedTrades.length > latestTrades.length
                        ? `Mostrando las últimas ${latestTrades.length} de ${selectedTrades.length} operaciones.`
                        : showDemo
                          ? "Todas las operaciones visibles de este sistema (reales y demo)."
                          : "Todas las operaciones reales visibles de este sistema."}
                  </span>
                  <Link
                    href="/historial"
                    prefetch={true}
                    className="inline-flex items-center gap-1 font-semibold text-mint transition-colors hover:text-mint"
                  >
                    Ver historial de la cuenta activa
                    <ChevronRight className="size-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </>
              )}
            </div>
          </section>
        </div>
      ) : null}

      {/* Diálogos */}
      {systemModal?.kind === "new-system" ? (
        <CreateSystemDialog onClose={() => setModal(null)} onCreated={handleSystemCreated} />
      ) : null}

      {systemModal?.kind === "add-asset" ? (
        <AddAssetDialog
          system={systemModal.system}
          configuredAssets={systemAssets.filter(
            (configured) => configured.system_id === systemModal.system.id,
          )}
          suggestedOrder={nextOrder(
            systemAssets.filter((configured) => configured.system_id === systemModal.system.id),
          )}
          onClose={() => setModal(null)}
          onAdded={(label) => {
            setModal(null);
            setNotice(`${label} añadido a ${systemModal.system.nombre}.`);
          }}
          onCreateNew={() =>
            setModal({ kind: "new-symbol", systemId: systemModal.system.id })
          }
        />
      ) : null}

      {systemModal?.kind === "new-symbol" ? (
        <NewSymbolDialog
          system={systemModal.system}
          suggestedOrder={nextOrder(
            systemAssets.filter((configured) => configured.system_id === systemModal.system.id),
          )}
          onClose={() => setModal(null)}
          onCreated={(label) => {
            setModal(null);
            setNotice(`${label} creado y añadido a ${systemModal.system.nombre}.`);
          }}
        />
      ) : null}

      {configuredModal && modal?.kind === "edit-asset" ? (
        <EditAssetDialog
          configured={configuredModal.configured}
          system={configuredModal.system}
          usedLabels={systemAssets
            .filter(
              (configured) =>
                configured.id !== configuredModal.configured.id &&
                configured.system_id === configuredModal.configured.system_id &&
                configured.asset_id === configuredModal.configured.asset_id,
            )
            .map((configured) => configured.sesion)}
          onClose={() => setModal(null)}
          onSaved={(symbol) => {
            setModal(null);
            setNotice(`Configuración de ${symbol} actualizada en ${configuredModal.system.nombre}.`);
          }}
        />
      ) : null}

      {configuredModal && modal?.kind === "remove-asset" ? (
        <RemoveAssetDialog
          configured={configuredModal.configured}
          system={configuredModal.system}
          tradeCount={
            trades.filter(
              (trade) => trade.system_asset_id === configuredModal.configured.id,
            ).length
          }
          onClose={() => setModal(null)}
          onRemoved={(symbol) => {
            setModal(null);
            setNotice(`${symbol} se quitó de ${configuredModal.system.nombre}. Sus operaciones históricas siguen en la Bitácora.`);
          }}
        />
      ) : null}
    </div>
  );
}
