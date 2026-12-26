-- ============================================================================
--  RACHA · PROP FIRM: INICIO DE ETAPA / CICLO DE RETIRO E ÍNDICE DE SESIÓN
-- ============================================================================
--
--  QUÉ HACE
--    1. Añade `public.portfolios.prop_fecha_inicio_etapa date NULL`: fecha
--       opcional de inicio de la etapa actual (Fase 1 → Fase 2 → Fondeada) o
--       del ciclo vigente tras registrar un retiro. El seguimiento en vivo usa
--       COALESCE(prop_fecha_inicio_etapa, fecha_inicio), de modo que el
--       progreso, los días mínimos, el drawdown y el retirable solo cuentan
--       desde ese corte. NULL = conservar la fecha de inicio general.
--    2. Crea el índice `trades_user_system_asset_id_fecha_idx` sobre
--       (user_id, system_asset_id, fecha_operativa). Usa un nombre DISTINTO
--       al índice histórico por asset_id para que IF NOT EXISTS no omita la
--       definición por sesión (`system_asset_id`).
--
--  QUÉ NO HACE
--    · No borra ni reescribe operaciones, cuentas, reglas ni políticas RLS.
--    · No recalcula datos existentes: las cuentas actuales quedan con
--      prop_fecha_inicio_etapa = NULL y siguen usando fecha_inicio.
--
--  ES IDEMPOTENTE
--    ADD COLUMN IF NOT EXISTS, CREATE INDEX IF NOT EXISTS y COMMENT son
--    reejecutables. Puede ejecutarse varias veces sin errores ni cambios
--    adicionales.
--
--  CÓMO EJECUTARLA
--    1. Supabase → SQL Editor → New query.
--    2. Pega TODO este archivo y pulsa «Run».
--    3. Recarga la app: PostgREST recibe NOTIFY para refrescar su schema.
--
--  Para una instalación nueva, `schema_supabase.sql` ya incluye la columna y
--  ambos índices. Si vienes de una base existente, ejecuta también
--  `migration_prop_firm_accounts.sql` si aún no tienes las columnas prop_*.
-- ============================================================================

BEGIN;

ALTER TABLE public.portfolios
  ADD COLUMN IF NOT EXISTS prop_fecha_inicio_etapa date;

COMMENT ON COLUMN public.portfolios.prop_fecha_inicio_etapa IS
  'Inicio opcional de la etapa o ciclo de retiro vigente (YYYY-MM-DD). NULL = usar fecha_inicio. El seguimiento aplica COALESCE(prop_fecha_inicio_etapa, fecha_inicio).';

-- Índice por sesión configurada. El nombre incluye `_id_` para no colisionar
-- con `trades_user_system_asset_fecha_idx` (user_id, system_id, asset_id, ...).
CREATE INDEX IF NOT EXISTS trades_user_system_asset_id_fecha_idx
  ON public.trades (user_id, system_asset_id, fecha_operativa);

NOTIFY pgrst, 'reload schema';

COMMIT;
