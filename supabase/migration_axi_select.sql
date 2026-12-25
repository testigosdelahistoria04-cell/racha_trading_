-- ============================================================================
--  RACHA · AXI SELECT
-- ============================================================================
--
--  QUÉ HACE
--    Añade a `public.portfolios` la configuración opcional del programa Axi
--    Select: es_axi_select, axi_fase, axi_multiplicador y axi_profit_share.
--    Las cuentas existentes quedan como no-Axi (es_axi_select = false) con
--    multiplicador 1 y Profit Share 1; la UI y los informes no cambian hasta
--    que el usuario active el programa en una cuenta.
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
  ADD COLUMN IF NOT EXISTS es_axi_select boolean NOT NULL DEFAULT false;

ALTER TABLE public.portfolios
  ADD COLUMN IF NOT EXISTS axi_fase text;

ALTER TABLE public.portfolios
  ADD COLUMN IF NOT EXISTS axi_multiplicador numeric(10, 2) NOT NULL DEFAULT 1
    CHECK (axi_multiplicador > 0);

ALTER TABLE public.portfolios
  ADD COLUMN IF NOT EXISTS axi_profit_share numeric(5, 4) NOT NULL DEFAULT 1
    CHECK (axi_profit_share >= 0 AND axi_profit_share <= 1);

comment on column public.portfolios.es_axi_select is
  'true = la cuenta pertenece al programa Axi Select y proyecta su PnL a una cuenta de asignación.';
comment on column public.portfolios.axi_fase is
  'Fase Axi Select: Seed, Incubation, Acceleration, Pro, Pro 500, Pro M o Personalizada. NULL si no aplica.';
comment on column public.portfolios.axi_multiplicador is
  'Multiplicador de asignación Axi Select (25 = 25x). Solo aplica si es_axi_select = true.';
comment on column public.portfolios.axi_profit_share is
  'Profit Share como fracción 0–1 (0.50 = 50 %). Solo se aplica sobre ganancias netas positivas.';

notify pgrst, 'reload schema';

commit;
