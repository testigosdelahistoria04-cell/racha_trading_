-- ============================================================================
--  RACHA · MIGRACIÓN SEGURA A LA BITÁCORA MAESTRA
--  De: trades atadas a portfolio_id (+ portfolio_assets)
--  A : systems + system_assets + portfolio_rules + trades por (system, asset)
-- ============================================================================
--
--  QUÉ HACE
--    1. Añade `es_demo` a portfolios y trades (false por defecto).
--    2. Crea `systems`, `system_assets` y `portfolio_rules` con RLS y permisos.
--    3. Crea los sistemas base 1:0.5 y 1:0.75 con sus 4 activos para cada
--       usuario existente, y deja «Cuenta Principal» leyendo 1:0.5 por defecto.
--    4. Conserva TODAS las operaciones de `trades`: les asigna su `system_id`
--       a partir del R:R del activo antiguo y del dueño del portafolio.
--       Si aparece un R:R adicional (p. ej. 1:2), crea su sistema automáticamente.
--    5. Convierte cada vínculo antiguo `portfolio_assets` en una regla
--       `portfolio_rules`, respetando `activo_en_simulacion` como
--       `incluido_en_simulacion`.
--    6. Añade `system_id NOT NULL` + FK a `trades` y elimina la dependencia
--       `trades.portfolio_id`. NO borra operaciones, portfolios ni assets.
--       La tabla antigua `portfolio_assets` se conserva como LEGACY (sin uso).
--
--  QUÉ NO HACE
--    · No borra ninguna tabla ni ninguna operación.
--    · No duplica operaciones por cuenta: cada trade histórico sigue siendo
--      una única fila y pasa a alimentar todas las cuentas cuyas reglas
--      coincidan con su par (sistema + activo).
--    · No modifica las cuentas demo: aún no existían con este esquema.
--
--  CÓMO EJECUTARLA
--    1. En Supabase: Database → Backups (o `pg_dump`) y guarda una copia.
--    2. SQL Editor → New query → pega TODO este archivo → Run.
--    3. Todo corre en una transacción: si cualquier paso falla, se revierte
--       completo y tu base queda exactamente como estaba.
--    4. Ejecútala UNA sola vez. Para una instalación nueva usa
--       `schema_supabase.sql`.
--    5. Si además quieres sesiones por activo (Noche/Día), ejecuta después
--       `supabase/migration_multi_sesion.sql`; esta base ya es compatible.
--
--  NOTA SOBRE AMBIGÜEDAD HISTÓRICA
--    El esquema anterior guardaba el R:R en `assets`. Si dentro de un mismo
--    usuario existían dos sistemas con el mismo R:R, la migración asigna el
--    histórico al primero por R:R (único por usuario en el nuevo modelo).
--    El historial nunca se pierde: queda en la Bitácora del sistema con ese R:R.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
--  0. COMPROBACIONES PREVIAS (si falta algo, aborta sin tocar nada)
-- ----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.trades') is null
     or to_regclass('public.portfolios') is null
     or to_regclass('public.assets') is null
     or to_regclass('public.portfolio_assets') is null then
    raise exception 'Esta migración requiere el esquema anterior de Racha (trades, portfolios, assets y portfolio_assets). Para una instalación nueva ejecuta schema_supabase.sql.';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'trades' and column_name = 'portfolio_id'
  ) then
    raise exception 'La tabla trades ya no tiene portfolio_id: esta base parece estar ya migrada. No reejecutes la migración.';
  end if;

  if to_regclass('public.systems') is not null
     or to_regclass('public.system_assets') is not null
     or to_regclass('public.portfolio_rules') is not null then
    raise exception 'Ya existen tablas del modelo Bitácora Maestra. Si la migración anterior falló, revisa el estado antes de reintentar; no mezcles modelos.';
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
--  1. COLUMNAS NUEVAS EN TABLAS EXISTENTES
-- ----------------------------------------------------------------------------
alter table public.portfolios
  add column if not exists es_demo boolean not null default false;

alter table public.trades
  add column if not exists es_demo boolean not null default false;

-- El R:R operativo ya no se guarda en el catálogo global. Las columnas
-- antiguas se conservan (sin perder datos) pero dejan de ser obligatorias,
-- para que la app pueda crear símbolos nuevos solo con `simbolo`.
alter table public.assets alter column rr_objetivo drop not null;

-- ----------------------------------------------------------------------------
--  2. NUEVAS TABLAS
-- ----------------------------------------------------------------------------
create table public.systems (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid()
                 references auth.users (id) on delete cascade,
  nombre       text not null
                 check (char_length(btrim(nombre)) between 1 and 80),
  rr_objetivo  numeric(8, 3) not null
                 check (rr_objetivo > 0),
  activo       boolean not null default true,
  created_at   timestamptz not null default now(),
  constraint systems_user_nombre_key unique (user_id, nombre),
  constraint systems_user_rr_key unique (user_id, rr_objetivo)
);

comment on table  public.systems is 'Sistemas operativos R:R de cada usuario. Un sistema activo alimenta las cuentas que lo incluyan.';
comment on column public.systems.rr_objetivo is 'Objetivo en múltiplos de R: 0.5 = 1:0.5, 0.75 = 1:0.75, 1 = 1:1.';
comment on column public.systems.activo is 'false = sistema pausado: no alimenta cuentas ni admite nuevas operaciones hasta reactivarse.';

create table public.system_assets (
  id                  serial primary key,
  system_id           uuid not null references public.systems (id) on delete cascade,
  asset_id            integer not null references public.assets (id) on delete cascade,
  desplazamiento_dia  integer not null default 0
                        check (desplazamiento_dia in (0, 1)),
  orden_intradia      integer not null default 0
                        check (orden_intradia between 0 and 9999),
  created_at          timestamptz not null default now(),
  constraint system_assets_system_asset_key unique (system_id, asset_id)
);

comment on table  public.system_assets is 'Activos configurados dentro de cada Sistema R:R, con su desplazamiento de jornada y orden intradía.';
comment on column public.system_assets.desplazamiento_dia is '0 = mismo día calendario; 1 = la operación cuenta para el día siguiente.';

create table public.portfolio_rules (
  id                      bigserial primary key,
  portfolio_id            uuid not null references public.portfolios (id) on delete cascade,
  system_id               uuid not null,
  asset_id                integer not null,
  incluido_en_simulacion  boolean not null default true,
  created_at              timestamptz not null default now(),
  constraint portfolio_rules_portfolio_pair_key unique (portfolio_id, system_id, asset_id),
  constraint portfolio_rules_system_asset_fkey
    foreign key (system_id, asset_id)
    references public.system_assets (system_id, asset_id) on delete cascade
);

comment on table  public.portfolio_rules is 'Reglas de cada Cuenta: par (Sistema R:R + Activo) que lee de la Bitácora Maestra y si está incluido en la simulación.';
comment on column public.portfolio_rules.incluido_en_simulacion is 'Interruptor de simulación en vivo. false mantiene la regla pero excluye sus trades de KPIs y gráficas.';

create index systems_user_id_idx on public.systems (user_id);
create index system_assets_asset_id_idx on public.system_assets (asset_id);
create index portfolio_rules_portfolio_id_idx on public.portfolio_rules (portfolio_id);
create index portfolio_rules_system_asset_idx on public.portfolio_rules (system_id, asset_id);

-- Columna que une cada trade histórico con su sistema. Se rellena antes de
-- hacerla NOT NULL; si quedara algún hueco, la transacción aborta sin perder nada.
alter table public.trades
  add column system_id uuid;

-- ----------------------------------------------------------------------------
--  3. FUNCIONES DE BOOTSTRAP (sistemas base + Cuenta Principal)
-- ----------------------------------------------------------------------------

create or replace function public.bootstrap_default_workspace(p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_default record;
  v_system_id uuid;
  v_portfolio_id uuid;
begin
  if p_user_id is null then
    raise exception 'p_user_id no puede ser nulo';
  end if;

  -- Crea cada sistema base si falta y, solo si acaba de nacer, le siembra
  -- sus 4 activos. Si el usuario ya lo tenía, no se re-añade ni se sobrescribe
  -- nada: así se respetan los activos que haya personalizado.
  for v_default in
    select *
    from (
      values
        ('Sistema 1:0.5'::text, 0.5::numeric(8, 3)),
        ('Sistema 1:0.75'::text, 0.75::numeric(8, 3))
    ) as defaults(nombre, rr)
  loop
    v_system_id := null;

    insert into public.systems (user_id, nombre, rr_objetivo, activo)
    values (p_user_id, v_default.nombre, v_default.rr, true)
    on conflict do nothing
    returning id into v_system_id;

    if v_system_id is not null then
      insert into public.system_assets (
        system_id, asset_id, desplazamiento_dia, orden_intradia
      )
      select v_system_id, a.id, seed.desplazamiento_dia, seed.orden_intradia
      from (
        values
          ('XAUUSD', 1, 1),
          ('JP225',  1, 2),
          ('HK50',   1, 3),
          ('UK100',  0, 4)
      ) as seed(simbolo, desplazamiento_dia, orden_intradia)
      join public.assets a on a.simbolo = seed.simbolo
      on conflict (system_id, asset_id) do nothing;
    end if;
  end loop;

  -- Solo crea la Cuenta Principal si el usuario no tiene ninguna cuenta.
  select p.id into v_portfolio_id
  from public.portfolios p
  where p.user_id = p_user_id
  order by p.created_at asc, p.id asc
  limit 1;

  if v_portfolio_id is null then
    insert into public.portfolios (
      user_id, nombre, capital_base, riesgo_por_operacion,
      interes_compuesto, moneda, max_daily_dd_pct, max_total_dd_pct,
      tipo_dd_total, es_demo
    )
    values (
      p_user_id, 'Cuenta Principal', 1000, 0.01,
      true, 'USD', null, null, 'estatico', false
    )
    on conflict (user_id, nombre) do nothing
    returning id into v_portfolio_id;

    if v_portfolio_id is not null then
      insert into public.portfolio_rules (
        portfolio_id, system_id, asset_id, incluido_en_simulacion
      )
      select v_portfolio_id, s.id, a.id, true
      from public.systems s
      join public.system_assets sa on sa.system_id = s.id
      join public.assets a on a.id = sa.asset_id
      where s.user_id = p_user_id
        and s.rr_objetivo = 0.5
        and a.simbolo in ('XAUUSD', 'JP225', 'HK50', 'UK100')
      on conflict (portfolio_id, system_id, asset_id) do nothing;
    end if;
  end if;

  return v_portfolio_id;
end;
$$;

revoke all on function public.bootstrap_default_workspace(uuid) from public, anon, authenticated;
grant execute on function public.bootstrap_default_workspace(uuid) to service_role;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.bootstrap_default_workspace(new.id);
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- Crea los sistemas base y sus activos para los usuarios ya existentes.
do $$
declare
  v_user record;
begin
  for v_user in select id from auth.users loop
    perform public.bootstrap_default_workspace(v_user.id);
  end loop;
end;
$$;

-- Asegura los 4 símbolos base en el catálogo (sin tocar los existentes).
insert into public.assets (simbolo)
values ('XAUUSD'), ('JP225'), ('HK50'), ('UK100')
on conflict (simbolo) do nothing;

-- Los activos base que falten en los sistemas base recién creados (por si el
-- catálogo se sembró después de crear los sistemas en una base atípica).
insert into public.system_assets (system_id, asset_id, desplazamiento_dia, orden_intradia)
select s.id, a.id, seed.desplazamiento_dia, seed.orden_intradia
from public.systems s
join public.assets a on a.simbolo in ('XAUUSD', 'JP225', 'HK50', 'UK100')
join (
  values
    ('XAUUSD', 1, 1),
    ('JP225',  1, 2),
    ('HK50',   1, 3),
    ('UK100',  0, 4)
) as seed(simbolo, desplazamiento_dia, orden_intradia) on seed.simbolo = a.simbolo
where s.rr_objetivo in (0.5, 0.75)
  and not exists (
    select 1 from public.system_assets existing where existing.system_id = s.id
  )
on conflict (system_id, asset_id) do nothing;

-- ----------------------------------------------------------------------------
--  4. SISTEMAS ADICIONALES PRESENTES EN EL HISTÓRICO
--     (p. ej. si el usuario tenía activos con R:R 1:2)
-- ----------------------------------------------------------------------------
do $$
declare
  v_pair record;
begin
  for v_pair in
    select distinct p.user_id, a.rr_objetivo
    from public.portfolio_assets pa
    join public.portfolios p on p.id = pa.portfolio_id
    join public.assets a on a.id = pa.asset_id
    union
    select distinct p.user_id, a.rr_objetivo
    from public.trades t
    join public.portfolios p on p.id = t.portfolio_id
    join public.assets a on a.id = t.asset_id
  loop
    insert into public.systems (user_id, nombre, rr_objetivo, activo)
    values (
      v_pair.user_id,
      'Sistema 1:' || trim_scale(v_pair.rr_objetivo)::text,
      v_pair.rr_objetivo,
      true
    )
    on conflict (user_id, rr_objetivo) do nothing;
  end loop;
end;
$$;

-- Configura los activos de todos los sistemas que aparezcan en los datos
-- antiguos, usando el desplazamiento y orden que tenían en `assets`.
insert into public.system_assets (system_id, asset_id, desplazamiento_dia, orden_intradia)
select s.id, pair.asset_id, a.desplazamiento_dia, a.orden_intradia
from (
  select p.user_id, pa.asset_id
  from public.portfolio_assets pa
  join public.portfolios p on p.id = pa.portfolio_id
  union
  select p.user_id, t.asset_id
  from public.trades t
  join public.portfolios p on p.id = t.portfolio_id
) as pair
join public.assets a on a.id = pair.asset_id
join public.systems s
  on s.user_id = pair.user_id
 and s.rr_objetivo = a.rr_objetivo
on conflict (system_id, asset_id) do nothing;

-- ----------------------------------------------------------------------------
--  5. COPIAR EL HISTORIAL A LA BITÁCORA MAESTRA (sin perder ninguna fila)
-- ----------------------------------------------------------------------------
--   Cada trade antiguo pertenecía a un portafolio y a un activo. El dueño del
--   portafolio y el R:R del activo identifican el sistema destino.
update public.trades t
set system_id = s.id
from public.portfolios p, public.assets a, public.systems s
where t.portfolio_id = p.id
  and t.asset_id = a.id
  and s.user_id = p.user_id
  and s.rr_objetivo = a.rr_objetivo
  and t.system_id is null;

-- Si alguna operación no pudo mapearse, abortamos: NO se borra la columna
-- portfolio_id ni se pierde nada.
do $$
declare
  v_missing integer;
  v_total integer;
begin
  select count(*) into v_missing from public.trades where system_id is null;
  select count(*) into v_total from public.trades;

  if v_missing > 0 then
    raise exception 'Migración abortada: % de % operaciones no pudieron asignarse a un sistema. No se modificó ninguna tabla (rollback).', v_missing, v_total;
  end if;

  raise notice 'Bitácora Maestra: % operaciones históricas asignadas a su sistema.', v_total;
end;
$$;

alter table public.trades
  alter column system_id set not null;

alter table public.trades
  add constraint trades_system_id_fkey
  foreign key (system_id) references public.systems (id) on delete restrict;

comment on table  public.trades is 'Bitácora Maestra: operaciones reales (y demo aisladas con es_demo) registradas UNA vez por usuario, sistema y activo.';
comment on column public.trades.resultado_r is 'Resultado en múltiplos de R: positivo = ganancia, negativo = pérdida, 0 = breakeven.';
comment on column public.trades.es_demo is 'true = operación de prueba de la cuenta demo. Las cuentas reales nunca leen filas demo.';
comment on column public.portfolios.es_demo is 'true = cuenta demo. Solo lee operaciones demo (trades.es_demo = true).';

-- ----------------------------------------------------------------------------
--  6. CONVERTIR VÍNCULOS ANTIGUOS EN REGLAS DE CUENTA
-- ----------------------------------------------------------------------------
--   `portfolio_assets.activo_en_simulacion` → `incluido_en_simulacion`.
--   El R:R del activo determina el sistema del par.
insert into public.portfolio_rules (
  portfolio_id, system_id, asset_id, incluido_en_simulacion
)
select pa.portfolio_id, s.id, pa.asset_id, pa.activo_en_simulacion
from public.portfolio_assets pa
join public.portfolios p on p.id = pa.portfolio_id
join public.assets a on a.id = pa.asset_id
join public.systems s
  on s.user_id = p.user_id
 and s.rr_objetivo = a.rr_objetivo
on conflict (portfolio_id, system_id, asset_id) do nothing;

-- Regla pedida expresamente: «Cuenta Principal» debe leer por defecto el
-- Sistema 1:0.5 con sus 4 activos base. Si ya tenía una regla pausada, se
-- respeta su interruptor (`do nothing`); solo se añaden las que falten.
insert into public.portfolio_rules (
  portfolio_id, system_id, asset_id, incluido_en_simulacion
)
select p.id, s.id, a.id, true
from public.portfolios p
join public.systems s
  on s.user_id = p.user_id
 and s.rr_objetivo = 0.5
join public.assets a on a.simbolo in ('XAUUSD', 'JP225', 'HK50', 'UK100')
where p.nombre = 'Cuenta Principal'
on conflict (portfolio_id, system_id, asset_id) do nothing;

-- ----------------------------------------------------------------------------
--  7. RLS + PERMISOS DE LAS NUEVAS TABLAS
-- ----------------------------------------------------------------------------
alter table public.systems         enable row level security;
alter table public.system_assets   enable row level security;
alter table public.portfolio_rules enable row level security;

drop policy if exists "systems_select_own" on public.systems;
create policy "systems_select_own" on public.systems for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "systems_insert_own" on public.systems;
create policy "systems_insert_own" on public.systems for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists "systems_update_own" on public.systems;
create policy "systems_update_own" on public.systems for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "systems_delete_own" on public.systems;
create policy "systems_delete_own" on public.systems for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "system_assets_select_own" on public.system_assets;
create policy "system_assets_select_own" on public.system_assets for select to authenticated
  using (exists (
    select 1 from public.systems s
    where s.id = system_assets.system_id and s.user_id = (select auth.uid())
  ));
drop policy if exists "system_assets_insert_own" on public.system_assets;
create policy "system_assets_insert_own" on public.system_assets for insert to authenticated
  with check (exists (
    select 1 from public.systems s
    where s.id = system_assets.system_id and s.user_id = (select auth.uid())
  ));
drop policy if exists "system_assets_update_own" on public.system_assets;
create policy "system_assets_update_own" on public.system_assets for update to authenticated
  using (exists (
    select 1 from public.systems s
    where s.id = system_assets.system_id and s.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.systems s
    where s.id = system_assets.system_id and s.user_id = (select auth.uid())
  ));
drop policy if exists "system_assets_delete_own" on public.system_assets;
create policy "system_assets_delete_own" on public.system_assets for delete to authenticated
  using (exists (
    select 1 from public.systems s
    where s.id = system_assets.system_id and s.user_id = (select auth.uid())
  ));

drop policy if exists "portfolio_rules_select_own" on public.portfolio_rules;
create policy "portfolio_rules_select_own" on public.portfolio_rules for select to authenticated
  using (
    exists (select 1 from public.portfolios p where p.id = portfolio_rules.portfolio_id and p.user_id = (select auth.uid()))
    and exists (select 1 from public.systems s where s.id = portfolio_rules.system_id and s.user_id = (select auth.uid()))
  );
drop policy if exists "portfolio_rules_insert_own" on public.portfolio_rules;
create policy "portfolio_rules_insert_own" on public.portfolio_rules for insert to authenticated
  with check (
    exists (select 1 from public.portfolios p where p.id = portfolio_rules.portfolio_id and p.user_id = (select auth.uid()))
    and exists (select 1 from public.systems s where s.id = portfolio_rules.system_id and s.user_id = (select auth.uid()))
  );
drop policy if exists "portfolio_rules_update_own" on public.portfolio_rules;
create policy "portfolio_rules_update_own" on public.portfolio_rules for update to authenticated
  using (
    exists (select 1 from public.portfolios p where p.id = portfolio_rules.portfolio_id and p.user_id = (select auth.uid()))
    and exists (select 1 from public.systems s where s.id = portfolio_rules.system_id and s.user_id = (select auth.uid()))
  )
  with check (
    exists (select 1 from public.portfolios p where p.id = portfolio_rules.portfolio_id and p.user_id = (select auth.uid()))
    and exists (select 1 from public.systems s where s.id = portfolio_rules.system_id and s.user_id = (select auth.uid()))
  );
drop policy if exists "portfolio_rules_delete_own" on public.portfolio_rules;
create policy "portfolio_rules_delete_own" on public.portfolio_rules for delete to authenticated
  using (
    exists (select 1 from public.portfolios p where p.id = portfolio_rules.portfolio_id and p.user_id = (select auth.uid()))
    and exists (select 1 from public.systems s where s.id = portfolio_rules.system_id and s.user_id = (select auth.uid()))
  );

revoke all on table public.systems, public.system_assets, public.portfolio_rules from anon;
grant select, insert, update, delete on table
  public.systems, public.system_assets, public.portfolio_rules
  to authenticated;
grant usage, select on sequence public.system_assets_id_seq to authenticated;
grant usage, select on sequence public.portfolio_rules_id_seq to authenticated;

grant all privileges on table
  public.systems, public.system_assets, public.portfolio_rules
  to service_role;
grant all privileges on sequence
  public.system_assets_id_seq, public.portfolio_rules_id_seq
  to service_role;

-- ----------------------------------------------------------------------------
--  8. POLÍTICAS DE trades SIN portfolio_id
--     Primero se quitan las antiguas (dependen de la columna), después se
--     elimina la columna y por último se crean las políticas del nuevo modelo.
-- ----------------------------------------------------------------------------
drop policy if exists "trades_select_own" on public.trades;
drop policy if exists "trades_insert_own" on public.trades;
drop policy if exists "trades_update_own" on public.trades;
drop policy if exists "trades_delete_own" on public.trades;

drop index if exists public.trades_portfolio_fecha_idx;
alter table public.trades drop column if exists portfolio_id;

comment on table public.trades is 'Bitácora Maestra: operaciones reales (y demo aisladas con es_demo) registradas UNA vez por usuario, sistema y activo.';

create policy "trades_select_own"
  on public.trades for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "trades_insert_own"
  on public.trades for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.systems s
      where s.id = trades.system_id and s.user_id = (select auth.uid())
    )
  );

create policy "trades_update_own"
  on public.trades for update to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.systems s
      where s.id = trades.system_id and s.user_id = (select auth.uid())
    )
  );

create policy "trades_delete_own"
  on public.trades for delete to authenticated
  using ((select auth.uid()) = user_id);

create index if not exists trades_user_system_asset_fecha_idx
  on public.trades (user_id, system_id, asset_id, fecha_operativa desc);
create index if not exists trades_system_id_idx on public.trades (system_id);
create index if not exists trades_fecha_idx on public.trades (fecha_operativa desc);

-- La tabla antigua queda como evidencia/histórico de la migración, sin uso en
-- la app. No se borra para cumplir «sin perder mis tablas».
comment on table public.portfolio_assets is 'LEGACY: vínculos cuenta↔activo del esquema anterior. Sustituida por portfolio_rules. La app ya no la lee ni escribe.';

-- La función antigua ya no se usa: el trigger apunta a bootstrap_default_workspace.
drop function if exists public.bootstrap_default_portfolio(uuid);

commit;

notify pgrst, 'reload schema';

-- ============================================================================
--  VERIFICACIÓN POST-MIGRACIÓN (ejecuta después del commit; solo lectura)
-- ============================================================================
--  · No debe quedar ninguna operación sin sistema:
--      select count(*) as trades_sin_sistema from public.trades where system_id is null;
--
--  · El total de trades debe ser igual al que tenías antes de migrar:
--      select count(*) as total_trades from public.trades;
--
--  · Deben existir los dos sistemas base y 4 activos en cada uno:
--      select s.nombre, s.rr_objetivo, count(sa.id) as activos
--        from public.systems s
--        left join public.system_assets sa on sa.system_id = s.id
--       group by s.id, s.nombre, s.rr_objetivo
--       order by s.rr_objetivo;
--
--  · «Cuenta Principal» debe leer el Sistema 1:0.5 por defecto:
--      select p.nombre as cuenta, s.nombre as sistema, a.simbolo,
--             r.incluido_en_simulacion
--        from public.portfolio_rules r
--        join public.portfolios p on p.id = r.portfolio_id
--        join public.systems s on s.id = r.system_id
--        join public.assets a on a.id = r.asset_id
--       where p.nombre = 'Cuenta Principal'
--       order by s.rr_objetivo, a.simbolo;
--
--  · La tabla antigua sigue existiendo (legacy):
--      select to_regclass('public.portfolio_assets') as tabla_legacy;
-- ============================================================================
