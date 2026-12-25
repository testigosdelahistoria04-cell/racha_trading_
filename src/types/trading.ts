export type DrawdownType = "estatico" | "trailing";

/** Cuenta / portafolio de trading. Es una lente sobre la Bitácora Maestra. */
export type Portfolio = {
  id: string;
  nombre: string;
  capital_base: number;
  /** Fracción: 0.01 equivale a 1 %. */
  riesgo_por_operacion: number;
  interes_compuesto: boolean;
  moneda: string;
  max_daily_dd_pct: number | null;
  max_total_dd_pct: number | null;
  tipo_dd_total: DrawdownType;
  /** Las cuentas demo solo leen operaciones demo y nunca mezclan datos reales. */
  es_demo: boolean;
  created_at: string;
};

/** Instrumento del catálogo global de símbolos. */
export type Asset = {
  id: number;
  simbolo: string;
};

/** Sistema operativo (tipo de operativa) propiedad de un usuario. */
export type System = {
  id: string;
  nombre: string;
  /** 0.5 = 1:0.5 · 0.75 = 1:0.75 · 2 = 1:2. */
  rr_objetivo: number;
  activo: boolean;
  created_at: string;
};

/**
 * Activo configurado dentro de un sistema. El desplazamiento de jornada y el
 * orden intradía son propios del par (sistema + activo), no del símbolo global.
 */
export type SystemAsset = {
  id: number;
  system_id: string;
  asset_id: number;
  /** 0 = mismo día calendario · 1 = día siguiente. */
  desplazamiento_dia: number;
  orden_intradia: number;
  asset: Asset;
};

/**
 * Regla de una Cuenta: qué par (sistema R:R + activo) alimenta el portafolio y
 * si está incluido en la simulación en vivo.
 */
export type PortfolioRule = {
  id: number;
  portfolio_id: string;
  system_id: string;
  asset_id: number;
  incluido_en_simulacion: boolean;
  created_at: string;
};

/** Activo embebido en una operación de la Bitácora Maestra. */
export type TradeAsset = Pick<Asset, "id" | "simbolo"> & {
  /** Orden intradía del par en el sistema (hidratado por el workspace). */
  orden_intradia: number;
};

/** Sistema embebido en una operación de la Bitácora Maestra. */
export type TradeSystem = Pick<System, "id" | "nombre" | "rr_objetivo" | "activo">;

/** Operación real de la Bitácora Maestra. Pertenece al usuario, no a una cuenta. */
export type Trade = {
  id: string;
  system_id: string;
  asset_id: number;
  /** Fecha ISO sin hora (YYYY-MM-DD). */
  fecha_operativa: string;
  resultado_r: number;
  rr_planificado: number;
  etiqueta_ejecucion: string | null;
  notas: string | null;
  imagen_url: string | null;
  /** Las operaciones demo están aisladas de todas las cuentas reales. */
  es_demo: boolean;
  created_at: string;
  asset: TradeAsset | null;
  system: TradeSystem | null;
};
