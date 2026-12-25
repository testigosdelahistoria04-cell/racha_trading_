-- ============================================================================
--  RACHA · PARCHE DE LIMPIEZA DEMO (opcional, recomendado)
-- ============================================================================
--  QUÉ HACE
--    · Crea un trigger en portfolios: al eliminar una cuenta demo
--      (es_demo = true), borra en la MISMA transacción todas las operaciones
--      es_demo = true del mismo usuario. Nunca toca operaciones reales.
--    · Reafirma la policy DELETE de trades para que el cliente autenticado
--      pueda limpiar sus propios datos demo.
--
--  La app ya limpia y verifica las operaciones demo desde WorkspaceProvider.
--  Este parche es una red de seguridad extra a nivel de base de datos: aunque
--  alguien borre la cuenta demo desde SQL, sus operaciones demo se van con ella.
--
--  CÓMO EJECUTARLO (bases ya migradas)
--    SQL Editor → New query → pega TODO este archivo → Run.
--    Es idempotente: puedes ejecutarlo varias veces sin efecto adicional.
-- ============================================================================

begin;

create or replace function public.purge_demo_trades_on_portfolio_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- AFTER DELETE: la cuenta demo ya no existe; sus trades demo tampoco deben
  -- quedar. Se filtra por dueño y por es_demo para no tocar nada real.
  if old.es_demo then
    delete from public.trades
     where user_id = old.user_id
       and es_demo = true;
  end if;
  return old;
end;
$$;

comment on function public.purge_demo_trades_on_portfolio_delete() is
  'Al borrar una cuenta demo, elimina las operaciones demo (es_demo = true) de su dueño en la misma transacción.';

revoke all on function public.purge_demo_trades_on_portfolio_delete() from public, anon, authenticated;

drop trigger if exists on_demo_portfolio_deleted on public.portfolios;
create trigger on_demo_portfolio_deleted
  after delete on public.portfolios
  for each row
  when (old.es_demo)
  execute function public.purge_demo_trades_on_portfolio_delete();

-- Reafirma la policy DELETE de trades (por si una instalación antigua la perdió).
drop policy if exists "trades_delete_own" on public.trades;
create policy "trades_delete_own"
  on public.trades for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, delete on table public.trades to authenticated;

commit;

notify pgrst, 'reload schema';

-- ============================================================================
--  VERIFICACIÓN OPCIONAL (solo lectura)
-- ============================================================================
--  · El trigger debe existir:
--      select tgname, tgrelid::regclass as tabla
--        from pg_trigger
--       where tgname = 'on_demo_portfolio_deleted';
--
--  · No deben quedar operaciones demo huérfanas:
--      select count(*) as trades_demo from public.trades where es_demo = true;
-- ============================================================================
