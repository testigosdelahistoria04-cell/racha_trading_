-- ============================================================================
--  RACHA · MIGRACIÓN SEGURA A MULTI-SESIÓN POR ACTIVO
--  De: system_assets único por (system_id, asset_id)
--  A : una sesión configurable por activo dentro del mismo sistema
--      (p. ej. JP225 · Noche +1d y JP225 · Día 0d)
-- ============================================================================
--
--  QUÉ HACE (sin borrar ninguna operación ni regla de cuenta)
--    1. Añade `sesion` a `system_assets` con default 'Única' y check de texto.
--       Sustituye UNIQUE (system_id, asset_id) por
--       UNIQUE (system_id, asset_id, sesion).
--    2. Añade `system_asset_id` a `trades` y `portfolio_rules`, como vínculo
--       estable con la fila concreta de `system_assets`.
--    3. Migra cada trade y cada regla actuales a su configuración existente;
--       si una configuración fue retirada en el pasado y quedaban trades o
--       reglas huérfanas, vuelve a crear una configuración «Única» (offset 0,
--       orden 0) para ese par. Así ningún trade ni regla queda sin vínculo.
--    4. Muestra las filas que no se puedan mapear y ABORTA la transacción
--       completa si hay alguna. No borra ni deduplica datos.
--    5. Añade FKs y UNIQUE nuevas:
--         system_assets UNIQUE (system_id, asset_id, sesion)
--         portfolio_rules UNIQUE (portfolio_id, system_asset_id)
--         portfolio_rules.system_asset_id -> system_assets(id) ON DELETE CASCADE
--         trades.system_asset_id -> system_assets(id) ON DELETE RESTRICT
--       RESTRICT protege el historial: una sesión con trades no se puede
--       borrar, de modo que nunca quedan operaciones huérfanas.
--    6. Conserva `system_id` y `asset_id` denormalizados en reglas y trades
--       para compatibilidad de consultas; añade FKs individuales en reglas.
--
--  QUÉ NO HACE
--    · No elimina tablas, columnas, trades, reglas ni cuentas.
--    · No modifica `incluido_en_simulacion`, fechas, resultados ni R:R.
--    · No renombra sesiones existentes: las filas actuales pasan a «Única».
--    · No toca Storage, RLS ni triggers de demo (las nuevas columnas quedan
--      cubiertas por los permisos y políticas ya existentes).
--
--  ES IDEMPOTENTE
--    Puede ejecutarse más de una vez sobre esta misma base: las columnas,
--    constraints e índices se crean solo si faltan; los backfills solo tocan
--    vínculos nulos y las configuraciones huérfanas solo se recrean si no
--    existe ninguna para ese (sistema, activo). Un segundo Run no modifica
--    filas ni duplica configuraciones.
--
--  CÓMO EJECUTARLA
--    1. Supabase → Database → Backups (o `pg_dump`) y guarda una copia.
--    2. SQL Editor → New query → pega TODO este archivo → Run.
--    3. Todo corre dentro de BEGIN/COMMIT: ante cualquier error se revierte
--       completo y la base queda exactamente como estaba.
--    4. Después recarga la app (PostgREST recibe NOTIFY para refrescar schema).
--
--  COMPATIBILIDAD
--    Requiere el modelo Bitácora Maestra actual (`schema_supabase.sql` antes
--    de esta evolución, o el resultado de `migration_bitacora_maestra.sql`).
--    Para una instalación nueva usa directamente `schema_supabase.sql`.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
--  0. PRECONDICIONES
-- ----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.system_assets') is null
     or to_regclass('public.portfolio_rules') is null
     or to_regclass('public.trades') is null
     or to_regclass('public.systems') is null
     or to_regclass('public.assets') is null then
    raise exception 'Esta migración requiere el esquema de Bitácora Maestra (systems, system_assets, portfolio_rules, trades y assets). Para una instalación nueva ejecuta schema_supabase.sql.';
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
--  1. system_assets.sesion + normalización previa de datos
-- ----------------------------------------------------------------------------
alter table public.system_assets
  add column if not exists sesion text;

update public.system_assets
   set sesion = 'Única'
 where sesion is null
    or btrim(sesion) = '';

update public.system_assets
   set sesion = btrim(sesion)
 where sesion is distinct from btrim(sesion);

do $$
begin
  if exists (
    select 1
      from public.system_assets
     group by system_id, asset_id, sesion
    having count(*) > 1
  ) then
    raise exception 'Hay system_assets duplicados para la misma sesión (system_id, asset_id, sesion). Migración abortada sin cambios; revisa esas filas antes de reintentar.';
  end if;
end;
$$;

alter table public.system_assets
  alter column sesion set default 'Única',
  alter column sesion set not null;

do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conrelid = 'public.system_assets'::regclass
       and conname = 'system_assets_sesion_valida_check'
  ) then
    alter table public.system_assets
      add constraint system_assets_sesion_valida_check
      check (
        sesion = btrim(sesion)
        and char_length(sesion) between 1 and 60
      );
  end if;
end;
$$;

do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conrelid = 'public.system_assets'::regclass
       and conname = 'system_assets_system_asset_sesion_key'
  ) then
    alter table public.system_assets
      add constraint system_assets_system_asset_sesion_key
      unique (system_id, asset_id, sesion);
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
--  2. Referencias nuevas en trades y portfolio_rules
-- ----------------------------------------------------------------------------
alter table public.portfolio_rules
  add column if not exists system_asset_id integer;

alter table public.trades
  add column if not exists system_asset_id integer;

-- ----------------------------------------------------------------------------
--  3. Recuperar configuraciones huérfanas SIN perder trades ni reglas
--     El modelo anterior permitía retirar un activo del sistema y dejaba sus
--     trades históricos (y, con datos atípicos, reglas) sin configuración.
--     Esas parejas reciben una sesión «Única» mínima; si ya hay cualquier
--     sesión para la pareja no se crea ni se modifica nada.
-- ----------------------------------------------------------------------------
insert into public.system_assets (
  system_id, asset_id, sesion, desplazamiento_dia, orden_intradia
)
select src.system_id, src.asset_id, 'Única', 0, 0
  from (
    select system_id, asset_id from public.trades
    union
    select system_id, asset_id from public.portfolio_rules
  ) as src
 where not exists (
   select 1
     from public.system_assets sa
    where sa.system_id = src.system_id
      and sa.asset_id = src.asset_id
 )
on conflict do nothing;

-- ----------------------------------------------------------------------------
--  4. Backfill de los vínculos estables (solo filas que aún no lo tengan)
-- ----------------------------------------------------------------------------
update public.portfolio_rules r
   set system_asset_id = (
     select sa.id
       from public.system_assets sa
      where sa.system_id = r.system_id
        and sa.asset_id = r.asset_id
      order by case when sa.sesion = 'Única' then 0 else 1 end, sa.id
      limit 1
   )
 where r.system_asset_id is null;

update public.trades t
   set system_asset_id = (
     select sa.id
       from public.system_assets sa
      where sa.system_id = t.system_id
        and sa.asset_id = t.asset_id
      order by case when sa.sesion = 'Única' then 0 else 1 end, sa.id
      limit 1
   )
 where t.system_asset_id is null;

-- ----------------------------------------------------------------------------
--  5. Verificación previa a NOT NULL/FKs: abortar sin tocar nada si falla
-- ----------------------------------------------------------------------------
do $$
declare
  v_rules_missing  integer;
  v_trades_missing integer;
  v_rules_mismatch integer;
  v_trades_mismatch integer;
begin
  select count(*) into v_rules_missing
    from public.portfolio_rules r
    left join public.system_assets sa on sa.id = r.system_asset_id
   where r.system_asset_id is null or sa.id is null;

  select count(*) into v_trades_missing
    from public.trades t
    left join public.system_assets sa on sa.id = t.system_asset_id
   where t.system_asset_id is null or sa.id is null;

  select count(*) into v_rules_mismatch
    from public.portfolio_rules r
    join public.system_assets sa on sa.id = r.system_asset_id
   where r.system_id <> sa.system_id
      or r.asset_id <> sa.asset_id;

  select count(*) into v_trades_mismatch
    from public.trades t
    join public.system_assets sa on sa.id = t.system_asset_id
   where t.system_id <> sa.system_id
      or t.asset_id <> sa.asset_id;

  if v_rules_missing > 0 or v_trades_missing > 0 then
    raise exception 'Migración abortada: % reglas y % trades no pudieron vincularse a una sesión. No se modificó ninguna tabla (rollback).', v_rules_missing, v_trades_missing;
  end if;

  if v_rules_mismatch > 0 or v_trades_mismatch > 0 then
    raise exception 'Migración abortada: % reglas y % trades apuntan a una sesión de otro sistema/activo. Corrige esas filas antes de reintentar. No se modificó ninguna tabla (rollback).', v_rules_mismatch, v_trades_mismatch;
  end if;
end;
$$;

alter table public.portfolio_rules
  alter column system_asset_id set not null;

alter table public.trades
  alter column system_asset_id set not null;

-- ----------------------------------------------------------------------------
--  6. Retirar las restricciones del modelo de un solo activo por sistema
--     (se conservan todas las columnas y datos; solo cambia su integridad)
-- ----------------------------------------------------------------------------
alter table public.portfolio_rules
  drop constraint if exists portfolio_rules_portfolio_pair_key;

alter table public.portfolio_rules
  drop constraint if exists portfolio_rules_system_asset_fkey;

alter table public.system_assets
  drop constraint if exists system_assets_system_asset_key;

-- ----------------------------------------------------------------------------
--  7. Nuevas restricciones (solo si faltan: segunda ejecución => no-op)
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.portfolio_rules'::regclass
       and conname = 'portfolio_rules_portfolio_system_asset_key'
  ) then
    alter table public.portfolio_rules
      add constraint portfolio_rules_portfolio_system_asset_key
      unique (portfolio_id, system_asset_id);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.portfolio_rules'::regclass
       and conname = 'portfolio_rules_system_asset_id_fkey'
  ) then
    alter table public.portfolio_rules
      add constraint portfolio_rules_system_asset_id_fkey
      foreign key (system_asset_id)
      references public.system_assets (id) on delete cascade;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.portfolio_rules'::regclass
       and conname = 'portfolio_rules_system_id_fkey'
  ) then
    alter table public.portfolio_rules
      add constraint portfolio_rules_system_id_fkey
      foreign key (system_id)
      references public.systems (id) on delete cascade;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.portfolio_rules'::regclass
       and conname = 'portfolio_rules_asset_id_fkey'
  ) then
    alter table public.portfolio_rules
      add constraint portfolio_rules_asset_id_fkey
      foreign key (asset_id)
      references public.assets (id) on delete cascade;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.trades'::regclass
       and conname = 'trades_system_asset_id_fkey'
  ) then
    alter table public.trades
      add constraint trades_system_asset_id_fkey
      foreign key (system_asset_id)
      references public.system_assets (id) on delete restrict;
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
--  8. Índices de apoyo para los filtros y conteos por sesión
-- ----------------------------------------------------------------------------
create index if not exists portfolio_rules_system_asset_id_idx
  on public.portfolio_rules (system_asset_id);

create index if not exists trades_system_asset_id_idx
  on public.trades (system_asset_id);

create index if not exists trades_user_system_asset_fecha_idx
  on public.trades (user_id, system_asset_id, fecha_operativa desc);

-- ----------------------------------------------------------------------------
--  9. Documentación viva del esquema
-- ----------------------------------------------------------------------------
comment on table  public.system_assets is 'Activos/sesiones que operan dentro de cada Sistema R:R, con su etiqueta de sesión, desplazamiento de jornada y orden intradía.';
comment on column public.system_assets.sesion is 'Etiqueta visible de la sesión (Única, Noche (Asia), Día (Europa/NY)…). Junto con system_id y asset_id forma la clave única.';

comment on table  public.portfolio_rules is 'Reglas de cada Cuenta: qué sesión configurada (Sistema R:R + Activo + Sesión) lee de la Bitácora Maestra y si está incluida en la simulación.';
comment on column public.portfolio_rules.system_asset_id is 'Referencia estable a system_assets.id. Permite prender/apagar por separado JP225 Noche y JP225 Día.';

comment on table  public.trades is 'Bitácora Maestra: operaciones reales (y demo aisladas con es_demo) registradas UNA vez por usuario y sesión configurada (sistema + activo + sesión).';
comment on column public.trades.system_asset_id is 'Sesión configurada que originó la operación. Identidad estable aunque se renombre la etiqueta de sesión.';

-- ----------------------------------------------------------------------------
--  10. Resumen auditable y recarga de la caché de esquema de PostgREST
-- ----------------------------------------------------------------------------
do $$
declare
  v_trades integer;
  v_rules  integer;
  v_links  integer;
begin
  select count(*) into v_trades from public.trades;
  select count(*) into v_rules  from public.portfolio_rules;
  select count(*) into v_links  from public.system_assets;
  raise notice 'Multi-sesión lista: % system_assets, % reglas de cuenta y % trades conservados.', v_links, v_rules, v_trades;
end;
$$;

notify pgrst, 'reload schema';

commit;
