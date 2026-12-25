import type { Portfolio, Trade } from "@/types/trading";

/** Datos mínimos de cuenta que necesita el registro rápido/gestión. */
export type QuickPortfolio = Pick<Portfolio, "id" | "nombre">;

/** Operación editable desde la Bitácora Maestra (sin campos de captura). */
export type EditableTrade = Pick<
  Trade,
  | "id"
  | "system_id"
  | "asset_id"
  | "system_asset_id"
  | "sesion"
  | "asset"
  | "system"
  | "fecha_operativa"
  | "resultado_r"
  | "rr_planificado"
  | "etiqueta_ejecucion"
  | "notas"
  | "es_demo"
>;
