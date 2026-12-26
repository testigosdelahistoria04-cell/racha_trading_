-- ============================================================================
--  RACHA · CUENTAS DE FONDEO CFD (PROP FIRM)
-- ============================================================================
--
--  QUÉ HACE
--    Añade a `public.portfolios` la configuración de una Cuenta de Fondeo CFD:
--    es_prop_firm, fases, etapa actual, objetivos, días mínimos, drawdown
--    diario/total, profit split, frecuencia de pago, fee y riesgo propio de
--    cada etapa (evaluación vs. cuenta fondeada). Las cuentas existentes
--    quedan como no-Prop-Firm (es_prop_firm = false) con los valores por
--    defecto, sin que la UI ni los informes cambien para ellas.
--
--  QUÉ NO HACE
--    · No borra ni modifica operaciones, cuentas, reglas ni políticas RLS.
--    · No recalcula ni reescribe datos existentes.
--
--  ES IDEMPOTENTE
--    Cada columna usa ADD COLUMN IF NOT EXISTS; los COMMENT son reejecutables.
--    Puede ejecutarse varias veces sin errores ni cambios adicionales.
--
--  CÓMO EJECUTARLA
--    1. Supabase → SQL Editor → New query.
--    2. Pega TODO este archivo y pulsa «Run».
--    3. Recarga la app: PostgREST recibe NOTIFY para refrescar su schema.
--
--  Para una instalación nueva, `schema_supabase.sql` ya incluye las columnas.
-- ============================================================================

begin;

ALTER TABLE public.portfolios
  ADD COLUMN IF NOT EXISTS es_prop_firm boolean NOT NULL DEFAULT false;

ALTER TABLE public.portfolios
  ADD COLUMN IF NOT EXISTS prop_fases integer NOT NULL DEFAULT 2
    CHECK (prop_fases IN (0, 1, 2));

ALTER TABLE public.portfolios
  ADD COLUMN IF NOT EXISTS prop_fase_actual integer NOT NULL DEFAULT 1
    CHECK (prop_fase_actual IN (1, 2, 3));

ALTER TABLE public.portfolios
  ADD COLUMN IF NOT EXISTS prop_objetivo_f1_pct numeric(6, 2) NOT NULL DEFAULT 8.0;

ALTER TABLE public.portfolios
  ADD COLUMN IF NOT EXISTS prop_objetivo_f2_pct numeric(6, 2) NOT NULL DEFAULT 5.0;

ALTER TABLE public.portfolios
  ADD COLUMN IF NOT EXISTS prop_dias_minimos integer NOT NULL DEFAULT 3
    CHECK (prop_dias_minimos >= 0);

ALTER TABLE public.portfolios
  ADD COLUMN IF NOT EXISTS prop_dd_diario_pct numeric(6, 2) NOT NULL DEFAULT 5.0;

ALTER TABLE public.portfolios
  ADD COLUMN IF NOT EXISTS prop_dd_total_pct numeric(6, 2) NOT NULL DEFAULT 10.0;

ALTER TABLE public.portfolios
  ADD COLUMN IF NOT EXISTS prop_dd_tipo text NOT NULL DEFAULT 'static'
    CHECK (prop_dd_tipo IN ('static', 'trailing'));

ALTER TABLE public.portfolios
  ADD COLUMN IF NOT EXISTS prop_profit_split numeric(5, 4) NOT NULL DEFAULT 0.80
    CHECK (prop_profit_split >= 0 AND prop_profit_split <= 1);

ALTER TABLE public.portfolios
  ADD COLUMN IF NOT EXISTS prop_frecuencia_pago text NOT NULL DEFAULT 'biweekly'
    CHECK (prop_frecuencia_pago IN ('biweekly', 'monthly', 'ondemand'));

ALTER TABLE public.portfolios
  ADD COLUMN IF NOT EXISTS prop_fee_monto numeric(12, 2) NOT NULL DEFAULT 0
    CHECK (prop_fee_monto >= 0);

-- Riesgo por operación propio de cada etapa, en puntos porcentuales.
-- NULL = usar el riesgo_por_operacion general de la cuenta.
ALTER TABLE public.portfolios
  ADD COLUMN IF NOT EXISTS prop_riesgo_evaluacion_pct numeric(6, 3)
    CHECK (
      prop_riesgo_evaluacion_pct IS NULL
      OR (prop_riesgo_evaluacion_pct > 0 AND prop_riesgo_evaluacion_pct <= 100)
    );

ALTER TABLE public.portfolios
  ADD COLUMN IF NOT EXISTS prop_riesgo_fondeada_pct numeric(6, 3)
    CHECK (
      prop_riesgo_fondeada_pct IS NULL
      OR (prop_riesgo_fondeada_pct > 0 AND prop_riesgo_fondeada_pct <= 100)
    );

comment on column public.portfolios.es_prop_firm is
  'true = la cuenta es una Cuenta de Fondeo CFD (Prop Firm) con reglas propias de fases, drawdown, profit split y fee.';
comment on column public.portfolios.prop_fases is
  'Fases de evaluación de la cuenta Prop Firm: 0 = directo a fondeada, 1 = una fase, 2 = dos fases.';
comment on column public.portfolios.prop_fase_actual is
  'Etapa actual de la cuenta Prop Firm: 1 = Fase 1, 2 = Fase 2, 3 = cuenta fondeada.';
comment on column public.portfolios.prop_objetivo_f1_pct is
  'Objetivo de ganancia de la Fase 1 en puntos porcentuales (8.00 = 8 %).';
comment on column public.portfolios.prop_objetivo_f2_pct is
  'Objetivo de ganancia de la Fase 2 en puntos porcentuales (5.00 = 5 %).';
comment on column public.portfolios.prop_dias_minimos is
  'Días mínimos de trading con operaciones para aprobar una fase.';
comment on column public.portfolios.prop_dd_diario_pct is
  'Pérdida máxima diaria en puntos porcentuales, medida sobre el equity al inicio del día.';
comment on column public.portfolios.prop_dd_total_pct is
  'Pérdida máxima total en puntos porcentuales (estática o trailing según prop_dd_tipo).';
comment on column public.portfolios.prop_dd_tipo is
  'Tipo de drawdown total de la cuenta Prop Firm: static (capital inicial) o trailing (máximo alcanzado).';
comment on column public.portfolios.prop_profit_split is
  'Profit Split de la cuenta Prop Firm como fracción 0–1 (0.80 = 80 % para el trader).';
comment on column public.portfolios.prop_frecuencia_pago is
  'Frecuencia de payout: biweekly (cada 14 días), monthly (cada 30 días) u ondemand (a demanda).';
comment on column public.portfolios.prop_fee_monto is
  'Costo/matrícula pagada del challenge Prop Firm; 0 si no hay fee.';
comment on column public.portfolios.prop_riesgo_evaluacion_pct is
  'Riesgo por operación en Fase 1 y Fase 2 (p. ej. 1.500 = 1,5 %). NULL = usar riesgo_por_operacion.';
comment on column public.portfolios.prop_riesgo_fondeada_pct is
  'Riesgo por operación desde el primer trade de la cuenta fondeada (p. ej. 0.750 = 0,75 %). NULL = usar riesgo_por_operacion.';

notify pgrst, 'reload schema';

commit;
