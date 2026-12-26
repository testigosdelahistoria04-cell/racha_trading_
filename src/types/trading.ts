export type DrawdownType = "estatico" | "trailing";

/** Etiqueta por defecto para un activo que solo se opera en un horario. */
export const DEFAULT_SESSION_LABEL = "Única";
export const MAX_SESSION_LABEL_LENGTH = 60;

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
  /**
   * Corte operativo opcional (fecha ISO YYYY-MM-DD). Cuando está definido,
   * la cuenta solo considera operaciones con `fecha_operativa >= fecha_inicio`;
   * los trades históricos anteriores se conservan en la Bitácora pero quedan
   * inhabilitados para esta cuenta. `null` = todo el historial.
   */
  fecha_inicio: string | null;
  /** Cuenta perteneciente al programa de fondeo Axi Select. */
  es_axi_select: boolean;
  /**
   * Fase del programa (Seed, Incubation, Acceleration, Pro, Pro 500, Pro M o
   * Personalizada). null cuando la cuenta no pertenece a Axi Select.
   */
  axi_fase: string | null;
  /** Multiplicador de asignación: 25 = 25x. */
  axi_multiplicador: number;
  /** Fracción del Profit Share: 0.5 = 50 %. */
  axi_profit_share: number;
  /** Cuenta de Fondeo CFD (Prop Firm). Los campos prop_* son inocuos si es false. */
  es_prop_firm: boolean;
  /** 0 = directo a fondeada · 1 = una fase · 2 = dos fases. */
  prop_fases: 0 | 1 | 2;
  /** 1 = Fase 1 · 2 = Fase 2 · 3 = cuenta fondeada. */
  prop_fase_actual: 1 | 2 | 3;
  prop_objetivo_f1_pct: number;
  prop_objetivo_f2_pct: number;
  prop_dias_minimos: number;
  prop_dd_diario_pct: number;
  prop_dd_total_pct: number;
  prop_dd_tipo: "static" | "trailing";
  /** Fracción 0–1: 0.80 = 80 % para el trader. */
  prop_profit_split: number;
  prop_frecuencia_pago: "biweekly" | "monthly" | "ondemand";
  prop_fee_monto: number;
  /** Riesgo por operación en Fase 1 y Fase 2 (puntos porcentuales). null = riesgo general. */
  prop_riesgo_evaluacion_pct: number | null;
  /** Riesgo por operación desde el primer trade fondeado (puntos porcentuales). null = riesgo general. */
  prop_riesgo_fondeada_pct: number | null;
  /**
   * Inicio opcional de la etapa actual (Fase 1/2/Fondeada) o del ciclo vigente
   * tras un retiro, en formato YYYY-MM-DD. null = usar `fecha_inicio`.
   */
  prop_fecha_inicio_etapa: string | null;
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
 * Configuración de un activo dentro de un sistema. La sesión es la identidad
 * operativa: un mismo símbolo puede aparecer varias veces con distinto nombre,
 * desplazamiento de jornada y orden. Su `id` es la referencia estable que usan
 * las operaciones y las reglas de cuenta.
 */
export type SystemAsset = {
  id: number;
  system_id: string;
  asset_id: number;
  /** Etiqueta visible de la sesión, p. ej. «Noche (Asia)». */
  sesion: string;
  /** 0 = mismo día calendario · 1 = día siguiente. */
  desplazamiento_dia: number;
  orden_intradia: number;
  asset: Asset;
};

/**
 * Regla de una Cuenta: qué configuración de sesión alimenta el portafolio y
 * si está incluido en la simulación en vivo. `system_asset_id` distingue dos
 * sesiones del mismo activo y sistema.
 */
export type PortfolioRule = {
  id: number;
  portfolio_id: string;
  system_id: string;
  asset_id: number;
  system_asset_id: number;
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
  /** Vínculo estable con la sesión configurada que originó la operación. */
  system_asset_id: number;
  /** Etiqueta de sesión hidratada desde `system_assets` para mostrar y analizar. */
  sesion: string;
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
