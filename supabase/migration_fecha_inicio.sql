-- ============================================================================
--  RACHA · FECHA DE INICIO OPERATIVA POR CUENTA
-- ============================================================================
--
--  QUÉ HACE
--    Añade `fecha_inicio` (date, nullable, default NULL) a `portfolios`.
--    Con una fecha configurada, la cuenta solo considera operaciones cuya
--    `fecha_operativa` sea igual o posterior; los trades anteriores siguen
--    intactos en la Bitácora Maestra para otras cuentas, el comparador o
--    cualquier análisis que no aplique el corte.
--
--  QUÉ NO HACE
--    · No borra ni modifica operaciones, reglas, cuentas ni políticas RLS.
--    · No rellena fechas: todas las cuentas existentes quedan con NULL
--      (todo el historial) hasta que el usuario configure su corte.
--
--  ES IDEMPOTENTE
--    `ADD COLUMN IF NOT EXISTS` permite ejecutarla varias veces sin errores
--    ni cambios adicionales. El COMMENT también es reejecutable.
--
--  CÓMO EJECUTARLA
--    1. Supabase → SQL Editor → New query.
--    2. Pega TODO este archivo y pulsa «Run».
--    3. Recarga la app: PostgREST recibe NOTIFY para refrescar su schema.
--
--  Para una instalación nueva, `schema_supabase.sql` ya incluye la columna.
-- ============================================================================

begin;

ALTER TABLE public.portfolios ADD COLUMN IF NOT EXISTS fecha_inicio date;

comment on column public.portfolios.fecha_inicio is
  'Fecha de inicio operativa (YYYY-MM-DD). Solo cuentan las operaciones con fecha_operativa >= fecha_inicio. NULL = todo el historial.';

notify pgrst, 'reload schema';

commit;
