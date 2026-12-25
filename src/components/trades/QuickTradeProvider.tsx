"use client";

import { Check, LoaderCircle, Trash2, TriangleAlert, X } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useModalDialog } from "@/components/ui/useModalDialog";
import { cn, formatDateShort, formatR, formatRR } from "@/lib/format";
import { formatTradeSessionLabel } from "@/lib/portfolio/session";
import { TradeFormDialog } from "./TradeFormDialog";
import type { EditableTrade } from "./types";

type QuickTradeContextValue = {
  /** Abre el alta directa en la Bitácora; opcionalmente enfocada en un sistema. */
  openNewTrade: (systemId?: string | null) => void;
  openEditTrade: (trade: EditableTrade) => void;
  openDeleteTrade: (trade: EditableTrade) => void;
};

const QuickTradeContext = createContext<QuickTradeContextValue | null>(null);

export function useQuickTrade(): QuickTradeContextValue {
  const context = useContext(QuickTradeContext);
  if (!context) {
    throw new Error("useQuickTrade debe usarse dentro de QuickTradeProvider.");
  }
  return context;
}

type FormDialogState =
  | { mode: "create"; systemId: string | null }
  | { mode: "edit"; trade: EditableTrade }
  | null;

/**
 * Estado global del registro rápido: un único formulario táctil y un único
 * diálogo de confirmación para toda la app. Las mutaciones son optimistas en
 * WorkspaceProvider: la interfaz se actualiza al instante y la revalidación
 * canónica ocurre en segundo plano.
 */
export function QuickTradeProvider({ children }: { children: ReactNode }) {
  const { systems, assets } = useWorkspace();
  const [formDialog, setFormDialog] = useState<FormDialogState>(null);
  const [deleteTarget, setDeleteTarget] = useState<EditableTrade | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const openNewTrade = useCallback((systemId?: string | null) => {
    setDeleteTarget(null);
    setFormDialog({
      mode: "create",
      systemId: systemId ?? null,
    });
  }, []);

  const openEditTrade = useCallback((trade: EditableTrade) => {
    setDeleteTarget(null);
    setFormDialog({ mode: "edit", trade });
  }, []);

  const openDeleteTrade = useCallback((trade: EditableTrade) => {
    setFormDialog(null);
    setDeleteTarget(trade);
  }, []);

  const contextValue = useMemo<QuickTradeContextValue>(
    () => ({ openNewTrade, openEditTrade, openDeleteTrade }),
    [openNewTrade, openEditTrade, openDeleteTrade],
  );

  function handleSaved(message: string) {
    setFormDialog(null);
    setToast(message);
  }

  function handleDeleted(message: string) {
    setDeleteTarget(null);
    setToast(message);
  }

  const deleteSymbol = deleteTarget
    ? formatTradeSessionLabel(
        deleteTarget.asset?.simbolo ??
          assets.find((asset) => asset.id === deleteTarget.asset_id)?.simbolo ??
          "Activo",
        deleteTarget.sesion,
      )
    : "";
  const deleteSystem = deleteTarget
    ? systems.find((system) => system.id === deleteTarget.system_id) ??
      deleteTarget.system ??
      null
    : null;

  return (
    <QuickTradeContext.Provider value={contextValue}>
      {children}

      {formDialog ? (
        <TradeFormDialog
          key={formDialog.mode === "edit" ? `edit-${formDialog.trade.id}` : "create"}
          mode={formDialog.mode}
          initialSystemId={formDialog.mode === "create" ? formDialog.systemId : undefined}
          trade={formDialog.mode === "edit" ? formDialog.trade : undefined}
          onClose={() => setFormDialog(null)}
          onSaved={handleSaved}
        />
      ) : null}

      {deleteTarget ? (
        <DeleteTradeDialog
          trade={deleteTarget}
          assetSymbol={deleteSymbol}
          systemName={deleteSystem?.nombre ?? "Sistema"}
          systemRR={deleteSystem?.rr_objetivo ?? null}
          onClose={() => setDeleteTarget(null)}
          onDeleted={handleDeleted}
        />
      ) : null}

      {toast ? (
        <div
          role="status"
          aria-live="polite"
          style={{ top: "max(1rem, env(safe-area-inset-top))" }}
          className="rise fixed left-1/2 z-[95] flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-2.5 rounded-2xl border border-mint/25 bg-raised/95 px-4 py-3 text-[12.5px] font-semibold text-mint shadow-pop backdrop-blur-xl"
        >
          <Check className="size-4 shrink-0" strokeWidth={2.2} aria-hidden="true" />
          <span className="truncate">{toast}</span>
        </div>
      ) : null}
    </QuickTradeContext.Provider>
  );
}

/* ========================================================================== */
/*  Confirmación de borrado                                                   */
/* ========================================================================== */

function DeleteTradeDialog({
  trade,
  assetSymbol,
  systemName,
  systemRR,
  onClose,
  onDeleted,
}: {
  trade: EditableTrade;
  assetSymbol: string;
  systemName: string;
  systemRR: number | null;
  onClose: () => void;
  onDeleted: (message: string) => void;
}) {
  const { deleteTrade } = useWorkspace();
  const dialogRef = useModalDialog(true);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const result = Number(trade.resultado_r);

  async function handleDelete() {
    if (isDeleting) return;
    setError(null);
    setIsDeleting(true);

    try {
      const result = await deleteTrade(trade.id);
      if (result.error) {
        setError(result.error.message);
        return;
      }

      onDeleted("Operación eliminada.");
    } catch (caught) {
      console.error("[racha] Error inesperado eliminando operación:", caught);
      setError("No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="delete-trade-title"
      className="asset-dialog m-auto max-h-none w-[calc(100%-2rem)] max-w-[440px] overflow-hidden rounded-[24px] border border-coral/20 bg-surface p-0 text-ink shadow-dialog"
      onClose={() => {
        if (!isDeleting) onClose();
      }}
      onCancel={(event) => {
        if (isDeleting) event.preventDefault();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !isDeleting) onClose();
      }}
    >
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-coral/20 bg-coral/[0.08] text-coral">
            <Trash2 className="size-[19px]" strokeWidth={1.8} aria-hidden="true" />
          </span>
          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            aria-label="Cerrar confirmación de borrado"
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-dim transition-colors hover:bg-veil-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:opacity-40"
          >
            <X className="size-[18px]" strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>

        <p className="eyebrow mt-4 text-coral">Eliminar operación</p>
        <h2
          id="delete-trade-title"
          className="mt-2 text-[22px] font-semibold leading-tight tracking-[-0.04em] text-ink"
        >
          ¿Quieres borrar este registro?
        </h2>
        <p className="mt-2 text-[12.5px] leading-[1.75] text-mist">
          Se eliminará de la Bitácora Maestra. Todas las cuentas que lean este par
          (activo + sistema R:R) dejarán de verla y sus métricas se recalcularán.
          Esta acción no se puede deshacer.
        </p>

        <div className="surface-inset mt-4 flex items-center justify-between gap-4 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate font-mono text-[13px] font-semibold text-ink">
              {assetSymbol}
              <span className="ml-2 font-sans text-[11px] font-medium text-dim">
                {formatDateShort(trade.fecha_operativa)}
              </span>
            </p>
            <p className="mt-1 truncate text-[10.5px] text-dim">
              {systemName}
              {systemRR !== null ? ` · ${formatRR(systemRR)}` : ""} · plan{" "}
              {formatRR(trade.rr_planificado)}
            </p>
          </div>
          <p
            className={cn(
              "shrink-0 font-mono text-[15px] font-semibold tabular-nums",
              result > 0 ? "text-mint" : result < 0 ? "text-coral" : "text-mist",
            )}
          >
            {formatR(result)}
          </p>
        </div>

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
          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            className="btn-ghost w-full cursor-pointer px-5 sm:w-auto"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={isDeleting}
            className="inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[14px] border border-coral/30 bg-coral/[0.12] px-5 text-[13.5px] font-bold text-coral transition-colors duration-150 hover:border-coral/45 hover:bg-coral/[0.17] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral disabled:cursor-wait disabled:opacity-55 sm:w-auto"
          >
            {isDeleting ? (
              <>
                <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                Eliminando…
              </>
            ) : (
              <>
                <Trash2 className="size-4" strokeWidth={1.9} aria-hidden="true" />
                Eliminar operación
              </>
            )}
          </button>
        </div>
      </div>
    </dialog>
  );
}
