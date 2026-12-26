-- ============================================================================
--  RACHA · GESTOR Y DIARIO DE TRADING
--  Esquema de Supabase (PostgreSQL + Auth + Storage) · Bitácora Maestra
-- ============================================================================
--  Arquitectura:
--    · La BITÁCORA MAESTRA (`trades`) registra cada operación real UNA vez,
--      por usuario, Sistema R:R (`system_id`), Activo (`asset_id`) y Sesión
--      (`system_asset_id`).
--    · Los SISTEMAS (`systems`) son propiedad de cada usuario y definen el
--      R:R objetivo (1:0.5, 1:0.75, 1:1…). Cada sistema configura sus propios
--      activos/sesiones en `system_assets`, con etiqueta de sesión,
--      desplazamiento de jornada y orden. Un símbolo puede repetirse en un
--      mismo sistema si cambia la sesión (p. ej. JP225 Noche y JP225 Día).
--    · Las CUENTAS (`portfolios`) NO guardan operaciones: solo capital, riesgo
--      y reglas. `portfolio_rules` vincula cada cuenta con sesiones concretas
--      (`system_asset_id`) e indica si están incluidas en la simulación.
--    · `es_demo` aísla las operaciones y la cuenta demo de las cuentas reales.
--
--  Cómo usarlo (instalación NUEVA):
--    1. Abre tu proyecto en Supabase → SQL Editor → New query.
--    2. Pega este archivo completo y pulsa «Run».
--    3. Crea tu usuario en Authentication → Users → Add user (Auto Confirm).
--       El trigger le crea los sistemas base, los activos configurados y su
--       «Cuenta Principal» leyendo por defecto el Sistema 1:0.5.
--
--  ¿YA tienes una base de datos con operaciones? NO ejecutes este archivo
--  como si fuera nuevo: usa `supabase/migration_bitacora_maestra.sql` (si
--  vienes del modelo antiguo) y después `supabase/migration_multi_sesion.sql`.
--  Esta última transforma una base de Bitácora Maestra actual sin perder
--  operaciones, cuentas ni reglas.
--
--  Este script es idempotente en una instalación nueva: volver a ejecutarlo no
--  duplica filas ni sobrescribe configuraciones hechas por el usuario.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
--  1. TABLAS
-- ----------------------------------------------------------------------------

-- 1.1 Cuentas / portafolios: solo reglas de capital y riesgo, nunca operaciones.
create table if not exists public.portfolios (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null default auth.uid()
                          references auth.users (id) on delete cascade,
  nombre                text not null
                          check (char_length(btrim(nombre)) between 1 and 80),
  capital_base          numeric(14, 2) not null default 1000
                          check (capital_base > 0),
  riesgo_por_operacion  numeric(6, 5) not null default 0.01
                          check (riesgo_por_operacion > 0 and riesgo_por_operacion <= 1),
  interes_compuesto     boolean not null default true,
  moneda                text not null default 'USD'
                          check (moneda ~ '^[A-Z]{3}$'),
  max_daily_dd_pct      numeric(5, 2)
                          check (max_daily_dd_pct is null or (max_daily_dd_pct > 0 and max_daily_dd_pct <= 100)),
  max_total_dd_pct      numeric(5, 2)
                          check (max_total_dd_pct is null or (max_total_dd_pct > 0 and max_total_dd_pct <= 100)),
  tipo_dd_total         text not null default 'estatico'
                          check (tipo_dd_total in ('estatico', 'trailing')),
  es_demo               boolean not null default false,
  -- Corte operativo opcional: NULL = toda la bitácora; con fecha solo cuentan
  -- las operaciones cuya fecha_operativa sea igual o posterior.
  fecha_inicio          date,
  -- Programa Axi Select: la cuenta base proyecta su PnL a una cuenta de
  -- asignación (capital × multiplicador) y el Profit Share define la parte
  -- retirable. Los campos son inocuos cuando es_axi_select = false.
  es_axi_select         boolean not null default false,
  axi_fase              text,
  axi_multiplicador     numeric(10, 2) not null default 1
                          check (axi_multiplicador > 0),
  axi_profit_share      numeric(5, 4) not null default 1
                          check (axi_profit_share >= 0 and axi_profit_share <= 1),
  -- Cuenta de Fondeo CFD (Prop Firm): configuración de reglas y etapa actual.
  -- Los campos son inocuos cuando es_prop_firm = false.
  es_prop_firm          boolean not null default false,
  -- 0 = directo a fondeada, 1 = una fase de evaluación, 2 = dos fases.
  prop_fases            integer not null default 2
                          check (prop_fases in (0, 1, 2)),
  -- 1 = Fase 1, 2 = Fase 2, 3 = cuenta fondeada.
  prop_fase_actual      integer not null default 1
                          check (prop_fase_actual in (1, 2, 3)),
  prop_objetivo_f1_pct  numeric(6, 2) not null default 8.0,
  prop_objetivo_f2_pct  numeric(6, 2) not null default 5.0,
  prop_dias_minimos     integer not null default 3
                          check (prop_dias_minimos >= 0),
  prop_dd_diario_pct    numeric(6, 2) not null default 5.0,
  prop_dd_total_pct     numeric(6, 2) not null default 10.0,
  prop_dd_tipo          text not null default 'static'
                          check (prop_dd_tipo in ('static', 'trailing')),
  prop_profit_split     numeric(5, 4) not null default 0.80
                          check (prop_profit_split >= 0 and prop_profit_split <= 1),
  prop_frecuencia_pago  text not null default 'biweekly'
                          check (prop_frecuencia_pago in ('biweekly', 'monthly', 'ondemand')),
  prop_fee_monto        numeric(12, 2) not null default 0
                          check (prop_fee_monto >= 0),
  -- Riesgo por operación propio de cada etapa, en puntos porcentuales.
  -- NULL = usar el riesgo_por_operacion general de la cuenta.
  prop_riesgo_evaluacion_pct numeric(6, 3)
                          check (
                            prop_riesgo_evaluacion_pct is null
                            or (prop_riesgo_evaluacion_pct > 0 and prop_riesgo_evaluacion_pct <= 100)
                          ),
  prop_riesgo_fondeada_pct numeric(6, 3)
                          check (
                            prop_riesgo_fondeada_pct is null
                            or (prop_riesgo_fondeada_pct > 0 and prop_riesgo_fondeada_pct <= 100)
                          ),
  -- Inicio opcional de la etapa actual (Fase 1/2/Fondeada) o del ciclo de
  -- retiro vigente. NULL = usar fecha_inicio (COALESCE en el seguimiento).
  prop_fecha_inicio_etapa date,
  created_at            timestamptz not null default now(),
  constraint portfolios_user_nombre_key unique (user_id, nombre)
);

comment on table  public.portfolios is 'Cuentas / portafolios. Solo guardan reglas; las operaciones viven en trades (Bitácora Maestra).';
comment on column public.portfolios.riesgo_por_operacion is 'Fracción del capital arriesgada por operación: 0.01 = 1 %.';
comment on column public.portfolios.es_demo is 'true = cuenta demo. Solo lee operaciones demo (trades.es_demo = true).';
comment on column public.portfolios.fecha_inicio is 'Fecha de inicio operativa (YYYY-MM-DD). Solo cuentan las operaciones con fecha_operativa >= fecha_inicio. NULL = todo el historial.';
comment on column public.portfolios.es_axi_select is 'true = la cuenta pertenece al programa Axi Select y proyecta su PnL a una cuenta de asignación.';
comment on column public.portfolios.axi_fase is 'Fase Axi Select: Seed, Incubation, Acceleration, Pro, Pro 500, Pro M o Personalizada. NULL si no aplica.';
comment on column public.portfolios.axi_multiplicador is 'Multiplicador de asignación Axi Select (25 = 25x). Solo aplica si es_axi_select = true.';
comment on column public.portfolios.axi_profit_share is 'Profit Share como fracción 0–1 (0.50 = 50 %). Solo se aplica sobre ganancias netas positivas.';
comment on column public.portfolios.es_prop_firm is 'true = la cuenta es una Cuenta de Fondeo CFD (Prop Firm) con reglas propias de fases, drawdown, profit split y fee.';
comment on column public.portfolios.prop_fases is 'Fases de evaluación de la cuenta Prop Firm: 0 = directo a fondeada, 1 = una fase, 2 = dos fases.';
comment on column public.portfolios.prop_fase_actual is 'Etapa actual de la cuenta Prop Firm: 1 = Fase 1, 2 = Fase 2, 3 = cuenta fondeada.';
comment on column public.portfolios.prop_objetivo_f1_pct is 'Objetivo de ganancia de la Fase 1 en puntos porcentuales (8.00 = 8 %).';
comment on column public.portfolios.prop_objetivo_f2_pct is 'Objetivo de ganancia de la Fase 2 en puntos porcentuales (5.00 = 5 %).';
comment on column public.portfolios.prop_dias_minimos is 'Días mínimos de trading con operaciones para aprobar una fase.';
comment on column public.portfolios.prop_dd_diario_pct is 'Pérdida máxima diaria en puntos porcentuales, medida sobre el equity al inicio del día.';
comment on column public.portfolios.prop_dd_total_pct is 'Pérdida máxima total en puntos porcentuales (estática o trailing según prop_dd_tipo).';
comment on column public.portfolios.prop_dd_tipo is 'Tipo de drawdown total de la cuenta Prop Firm: static (capital inicial) o trailing (máximo alcanzado).';
comment on column public.portfolios.prop_profit_split is 'Profit Split de la cuenta Prop Firm como fracción 0–1 (0.80 = 80 % para el trader).';
comment on column public.portfolios.prop_frecuencia_pago is 'Frecuencia de payout: biweekly (cada 14 días), monthly (cada 30 días) u ondemand (a demanda).';
comment on column public.portfolios.prop_fee_monto is 'Costo/matrícula pagada del challenge Prop Firm; 0 si no hay fee.';
comment on column public.portfolios.prop_riesgo_evaluacion_pct is 'Riesgo por operación en Fase 1 y Fase 2 (p. ej. 1.500 = 1,5 %). NULL = usar riesgo_por_operacion.';
comment on column public.portfolios.prop_riesgo_fondeada_pct is 'Riesgo por operación desde el primer trade de la cuenta fondeada (p. ej. 0.750 = 0,75 %). NULL = usar riesgo_por_operacion.';
comment on column public.portfolios.prop_fecha_inicio_etapa is 'Inicio opcional de la etapa o ciclo de retiro vigente (YYYY-MM-DD). NULL = usar fecha_inicio. El seguimiento aplica COALESCE(prop_fecha_inicio_etapa, fecha_inicio).';

-- 1.2 Catálogo global de símbolos. El R:R ya no vive aquí: vive en systems.
create table if not exists public.assets (
  id       serial primary key,
  simbolo  text not null unique
             check (simbolo = upper(btrim(simbolo)) and char_length(simbolo) between 1 and 20)
);

comment on table public.assets is 'Catálogo global de símbolos (XAUUSD, JP225, HK50, UK100…). El R:R y la configuración operativa se guardan por sistema.';

-- 1.3 Sistemas operativos (tipos de operativa) de cada usuario.
create table if not exists public.systems (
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

-- 1.4 Activos/sesiones configurados dentro de cada sistema. La etiqueta de
--     sesión, la jornada y el orden son propios de esta fila, no del símbolo
--     global. `id` es la referencia estable de trades y portfolio_rules.
create table if not exists public.system_assets (
  id                  serial primary key,
  system_id           uuid not null references public.systems (id) on delete cascade,
  asset_id            integer not null references public.assets (id) on delete cascade,
  sesion              text not null default 'Única'
                        constraint system_assets_sesion_valida_check
                        check (
                          sesion = btrim(sesion)
                          and char_length(sesion) between 1 and 60
                        ),
  desplazamiento_dia  integer not null default 0
                        check (desplazamiento_dia in (0, 1)),
  orden_intradia      integer not null default 0
                        check (orden_intradia between 0 and 9999),
  created_at          timestamptz not null default now(),
  constraint system_assets_system_asset_sesion_key unique (system_id, asset_id, sesion)
);

comment on table  public.system_assets is 'Activos/sesiones que operan dentro de cada Sistema R:R, con su etiqueta de sesión, desplazamiento de jornada y orden intradía.';
comment on column public.system_assets.sesion is 'Etiqueta visible de la sesión (Única, Noche (Asia), Día (Europa/NY)…). Junto con system_id y asset_id forma la clave única.';
comment on column public.system_assets.desplazamiento_dia is '0 = mismo día calendario; 1 = la operación cuenta para el día siguiente.';

create index if not exists systems_user_id_idx
  on public.systems (user_id);
create index if not exists system_assets_asset_id_idx
  on public.system_assets (asset_id);

-- 1.5 Reglas de cada cuenta: sesiones (system_asset_id) que leen de la
--     Bitácora. system_id y asset_id se conservan denormalizados para lecturas
--     y filtros; la FK a system_assets(id) garantiza que la sesión exista.
--     La FK con ON DELETE CASCADE quita únicamente las reglas de esa sesión.
create table if not exists public.portfolio_rules (
  id                      bigserial primary key,
  portfolio_id            uuid not null references public.portfolios (id) on delete cascade,
  system_id               uuid not null,
  asset_id                integer not null,
  system_asset_id         integer not null,
  incluido_en_simulacion  boolean not null default true,
  created_at              timestamptz not null default now(),
  constraint portfolio_rules_portfolio_system_asset_key unique (portfolio_id, system_asset_id),
  constraint portfolio_rules_system_asset_id_fkey
    foreign key (system_asset_id) references public.system_assets (id) on delete cascade,
  constraint portfolio_rules_system_id_fkey
    foreign key (system_id) references public.systems (id) on delete cascade,
  constraint portfolio_rules_asset_id_fkey
    foreign key (asset_id) references public.assets (id) on delete cascade
);

comment on table  public.portfolio_rules is 'Reglas de cada Cuenta: qué sesión configurada (Sistema R:R + Activo + Sesión) lee de la Bitácora Maestra y si está incluida en la simulación.';
comment on column public.portfolio_rules.system_asset_id is 'Referencia estable a system_assets.id. Permite prender/apagar por separado JP225 Noche y JP225 Día.';
comment on column public.portfolio_rules.incluido_en_simulacion is 'Interruptor de simulación en vivo. false mantiene la regla pero excluye sus trades de KPIs y gráficas.';

create index if not exists portfolio_rules_portfolio_id_idx
  on public.portfolio_rules (portfolio_id);
create index if not exists portfolio_rules_system_asset_idx
  on public.portfolio_rules (system_id, asset_id);
create index if not exists portfolio_rules_system_asset_id_idx
  on public.portfolio_rules (system_asset_id);

-- 1.6 Bitácora Maestra: una operación pertenece al usuario y a una sesión
--     configurada (Sistema R:R + Activo + Sesión). NO está atada a una cuenta
--     ni se duplica por cuenta. La FK RESTRICT impide borrar una sesión con
--     historial: así nunca se pierde ni queda huérfana una operación.
create table if not exists public.trades (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid()
                        references auth.users (id) on delete cascade,
  system_id           uuid not null references public.systems (id) on delete restrict,
  asset_id            integer not null references public.assets (id) on delete restrict,
  system_asset_id     integer not null
                        constraint trades_system_asset_id_fkey
                        references public.system_assets (id) on delete restrict,
  fecha_operativa     date not null,
  -- 0R (Break Even) es un resultado válido: no existe CHECK que lo excluya.
  resultado_r         numeric(12, 4) not null,
  rr_planificado      numeric(8, 3) not null
                        check (rr_planificado > 0),
  etiqueta_ejecucion  text
                        check (etiqueta_ejecucion is null or char_length(etiqueta_ejecucion) <= 80),
  notas               text,
  imagen_url          text
                        check (imagen_url is null or imagen_url ~* '^https?://'),
  es_demo             boolean not null default false,
  created_at          timestamptz not null default now()
);

comment on table  public.trades is 'Bitácora Maestra: operaciones reales (y demo aisladas con es_demo) registradas UNA vez por usuario y sesión configurada (sistema + activo + sesión).';
comment on column public.trades.system_asset_id is 'Sesión configurada que originó la operación. Identidad estable aunque se renombre la etiqueta de sesión.';
comment on column public.trades.resultado_r is 'Resultado en múltiplos de R: positivo = ganancia, negativo = pérdida, 0 = breakeven.';
comment on column public.trades.es_demo is 'true = operación de prueba de la cuenta demo. Las cuentas reales nunca leen filas demo.';

-- Índice de la clave histórica por asset_id. Nombre propio para no colisionar
-- con el índice por system_asset_id.
create index if not exists trades_user_system_asset_fecha_idx
  on public.trades (user_id, system_id, asset_id, fecha_operativa desc);
create index if not exists trades_system_id_idx
  on public.trades (system_id);
create index if not exists trades_asset_id_idx
  on public.trades (asset_id);
create index if not exists trades_system_asset_id_idx
  on public.trades (system_asset_id);
-- Nombre distinto del índice de asset_id: así IF NOT EXISTS no omite esta
-- definición por system_asset_id (sesión configurada).
create index if not exists trades_user_system_asset_id_fecha_idx
  on public.trades (user_id, system_asset_id, fecha_operativa);
create index if not exists trades_fecha_idx
  on public.trades (fecha_operativa desc);

-- ----------------------------------------------------------------------------
--  2. ROW LEVEL SECURITY + PERMISOS
-- ----------------------------------------------------------------------------

alter table public.portfolios      enable row level security;
alter table public.assets          enable row level security;
alter table public.systems         enable row level security;
alter table public.system_assets   enable row level security;
alter table public.portfolio_rules enable row level security;
alter table public.trades          enable row level security;

-- 2.1 portfolios · cada usuario solo ve y gestiona sus propias cuentas.
drop policy if exists "portfolios_select_own" on public.portfolios;
create policy "portfolios_select_own"
  on public.portfolios for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "portfolios_insert_own" on public.portfolios;
create policy "portfolios_insert_own"
  on public.portfolios for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "portfolios_update_own" on public.portfolios;
create policy "portfolios_update_own"
  on public.portfolios for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "portfolios_delete_own" on public.portfolios;
create policy "portfolios_delete_own"
  on public.portfolios for delete to authenticated
  using ((select auth.uid()) = user_id);

-- 2.2 assets · catálogo compartido: lectura, alta y edición autenticadas.
--     Sin política DELETE: las bajas quedan para SQL Editor / service_role.
drop policy if exists "assets_select_authenticated" on public.assets;
create policy "assets_select_authenticated"
  on public.assets for select to authenticated using (true);

drop policy if exists "assets_insert_authenticated" on public.assets;
create policy "assets_insert_authenticated"
  on public.assets for insert to authenticated with check (true);

drop policy if exists "assets_update_authenticated" on public.assets;
create policy "assets_update_authenticated"
  on public.assets for update to authenticated using (true) with check (true);

-- 2.3 systems · solo el propietario.
drop policy if exists "systems_select_own" on public.systems;
create policy "systems_select_own"
  on public.systems for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "systems_insert_own" on public.systems;
create policy "systems_insert_own"
  on public.systems for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "systems_update_own" on public.systems;
create policy "systems_update_own"
  on public.systems for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "systems_delete_own" on public.systems;
create policy "systems_delete_own"
  on public.systems for delete to authenticated
  using ((select auth.uid()) = user_id);

-- 2.4 system_assets · acceso heredado del sistema padre.
drop policy if exists "system_assets_select_own" on public.system_assets;
create policy "system_assets_select_own"
  on public.system_assets for select to authenticated
  using (
    exists (
      select 1 from public.systems s
      where s.id = system_assets.system_id
        and s.user_id = (select auth.uid())
    )
  );

drop policy if exists "system_assets_insert_own" on public.system_assets;
create policy "system_assets_insert_own"
  on public.system_assets for insert to authenticated
  with check (
    exists (
      select 1 from public.systems s
      where s.id = system_assets.system_id
        and s.user_id = (select auth.uid())
    )
  );

drop policy if exists "system_assets_update_own" on public.system_assets;
create policy "system_assets_update_own"
  on public.system_assets for update to authenticated
  using (
    exists (
      select 1 from public.systems s
      where s.id = system_assets.system_id
        and s.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.systems s
      where s.id = system_assets.system_id
        and s.user_id = (select auth.uid())
    )
  );

drop policy if exists "system_assets_delete_own" on public.system_assets;
create policy "system_assets_delete_own"
  on public.system_assets for delete to authenticated
  using (
    exists (
      select 1 from public.systems s
      where s.id = system_assets.system_id
        and s.user_id = (select auth.uid())
    )
  );

-- 2.5 portfolio_rules · la cuenta Y el sistema deben ser del usuario.
drop policy if exists "portfolio_rules_select_own" on public.portfolio_rules;
create policy "portfolio_rules_select_own"
  on public.portfolio_rules for select to authenticated
  using (
    exists (
      select 1 from public.portfolios p
      where p.id = portfolio_rules.portfolio_id
        and p.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.systems s
      where s.id = portfolio_rules.system_id
        and s.user_id = (select auth.uid())
    )
  );

drop policy if exists "portfolio_rules_insert_own" on public.portfolio_rules;
create policy "portfolio_rules_insert_own"
  on public.portfolio_rules for insert to authenticated
  with check (
    exists (
      select 1 from public.portfolios p
      where p.id = portfolio_rules.portfolio_id
        and p.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.systems s
      where s.id = portfolio_rules.system_id
        and s.user_id = (select auth.uid())
    )
  );

drop policy if exists "portfolio_rules_update_own" on public.portfolio_rules;
create policy "portfolio_rules_update_own"
  on public.portfolio_rules for update to authenticated
  using (
    exists (
      select 1 from public.portfolios p
      where p.id = portfolio_rules.portfolio_id
        and p.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.systems s
      where s.id = portfolio_rules.system_id
        and s.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.portfolios p
      where p.id = portfolio_rules.portfolio_id
        and p.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.systems s
      where s.id = portfolio_rules.system_id
        and s.user_id = (select auth.uid())
    )
  );

drop policy if exists "portfolio_rules_delete_own" on public.portfolio_rules;
create policy "portfolio_rules_delete_own"
  on public.portfolio_rules for delete to authenticated
  using (
    exists (
      select 1 from public.portfolios p
      where p.id = portfolio_rules.portfolio_id
        and p.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.systems s
      where s.id = portfolio_rules.system_id
        and s.user_id = (select auth.uid())
    )
  );

-- 2.6 trades · solo el propietario y con un sistema que también le pertenece.
drop policy if exists "trades_select_own" on public.trades;
create policy "trades_select_own"
  on public.trades for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "trades_insert_own" on public.trades;
create policy "trades_insert_own"
  on public.trades for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.systems s
      where s.id = trades.system_id
        and s.user_id = (select auth.uid())
    )
  );

drop policy if exists "trades_update_own" on public.trades;
create policy "trades_update_own"
  on public.trades for update to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.systems s
      where s.id = trades.system_id
        and s.user_id = (select auth.uid())
    )
  );

drop policy if exists "trades_delete_own" on public.trades;
create policy "trades_delete_own"
  on public.trades for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Permisos de tabla (defensa en profundidad junto a RLS).
revoke all on table public.portfolios, public.assets, public.systems,
  public.system_assets, public.portfolio_rules, public.trades from anon;

revoke all on table public.assets from authenticated;
grant select, insert, update on table public.assets to authenticated;

grant select, insert, update, delete on table
  public.portfolios, public.systems, public.system_assets,
  public.portfolio_rules, public.trades
  to authenticated;

grant usage, select on sequence public.assets_id_seq to authenticated;
grant usage, select on sequence public.system_assets_id_seq to authenticated;
grant usage, select on sequence public.portfolio_rules_id_seq to authenticated;

grant all privileges on table
  public.portfolios, public.assets, public.systems, public.system_assets,
  public.portfolio_rules, public.trades
  to service_role;
grant all privileges on sequence
  public.assets_id_seq, public.system_assets_id_seq, public.portfolio_rules_id_seq
  to service_role;

-- 2.7 Limpieza demo a nivel de base de datos: al eliminar una cuenta demo
--     (es_demo = true), sus operaciones es_demo = true se borran en la misma
--     transacción. Nunca toca operaciones reales.
create or replace function public.purge_demo_trades_on_portfolio_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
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

-- ----------------------------------------------------------------------------
--  3. DATOS INICIALES · catálogo base y bootstrap por usuario
-- ----------------------------------------------------------------------------
--  Los 4 símbolos base son globales. Cada usuario recibe DOS sistemas:
--    «Sistema 1:0.5»  → XAUUSD(1,1), JP225(1,2), HK50(1,3), UK100(0,4)
--    «Sistema 1:0.75» → los mismos activos, con su propia configuración.
--  El orden intradía es 1 XAUUSD · 2 JP225 · 3 HK50 · 4 UK100 y el
--  desplazamiento es 1 (día siguiente) salvo UK100 que es 0 (mismo día).
--  Cada semilla nace con sesión «Única»; las sesiones adicionales se añaden
--  desde /bitacora sin duplicar el símbolo global.

insert into public.assets (simbolo)
values ('XAUUSD'), ('JP225'), ('HK50'), ('UK100')
on conflict (simbolo) do nothing;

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
        system_id, asset_id, sesion, desplazamiento_dia, orden_intradia
      )
      select v_system_id, a.id, 'Única', seed.desplazamiento_dia, seed.orden_intradia
      from (
        values
          ('XAUUSD', 1, 1),
          ('JP225',  1, 2),
          ('HK50',   1, 3),
          ('UK100',  0, 4)
      ) as seed(simbolo, desplazamiento_dia, orden_intradia)
      join public.assets a on a.simbolo = seed.simbolo
      on conflict (system_id, asset_id, sesion) do nothing;
    end if;
  end loop;

  -- Solo crea la Cuenta Principal si el usuario aún no tiene ninguna cuenta.
  -- Si ya existe, no toca sus reglas (podría haberlas personalizado).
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
      -- La Cuenta Principal lee por defecto el Sistema 1:0.5 con sus 4 activos.
      insert into public.portfolio_rules (
        portfolio_id, system_id, asset_id, system_asset_id, incluido_en_simulacion
      )
      select v_portfolio_id, s.id, sa.asset_id, sa.id, true
      from public.systems s
      join public.system_assets sa on sa.system_id = s.id
      join public.assets a on a.id = sa.asset_id
      where s.user_id = p_user_id
        and s.rr_objetivo = 0.5
        and a.simbolo in ('XAUUSD', 'JP225', 'HK50', 'UK100')
      on conflict (portfolio_id, system_asset_id) do nothing;
    end if;
  end if;

  return v_portfolio_id;
end;
$$;

comment on function public.bootstrap_default_workspace(uuid) is
  'Crea (si faltan) los sistemas base con sus activos, la Cuenta Principal y sus reglas por defecto. No pisa configuraciones existentes. Uso interno.';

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

-- Bootstrap para los usuarios que ya existían antes de ejecutar este esquema.
-- La función solo crea lo que falta y no modifica reglas existentes.
do $$
declare
  v_user record;
begin
  for v_user in select id from auth.users loop
    perform public.bootstrap_default_workspace(v_user.id);
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
--  4. STORAGE · capturas de operaciones (bucket privado)
-- ----------------------------------------------------------------------------
--  Convención de ruta: {user_id}/{trade_id}/{archivo}. Límite 5 MB.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'trade-images', 'trade-images', false, 5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "racha_trade_images_select_own" on storage.objects;
create policy "racha_trade_images_select_own"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'trade-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "racha_trade_images_insert_own" on storage.objects;
create policy "racha_trade_images_insert_own"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'trade-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "racha_trade_images_update_own" on storage.objects;
create policy "racha_trade_images_update_own"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'trade-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'trade-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "racha_trade_images_delete_own" on storage.objects;
create policy "racha_trade_images_delete_own"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'trade-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

commit;

-- Fuerza a PostgREST a recargar la caché del esquema.
notify pgrst, 'reload schema';

-- ============================================================================
--  VERIFICACIÓN RÁPIDA (opcional, después del commit)
-- ============================================================================
--  select s.nombre, s.rr_objetivo, count(sa.id) as activos
--    from public.systems s
--    left join public.system_assets sa on sa.system_id = s.id
--   group by s.id, s.nombre, s.rr_objetivo
--   order by s.user_id, s.rr_objetivo;
--
--  select p.nombre as cuenta, s.nombre as sistema, a.simbolo, r.incluido_en_simulacion
--    from public.portfolio_rules r
--    join public.portfolios p on p.id = r.portfolio_id
--    join public.systems s on s.id = r.system_id
--    join public.assets a on a.id = r.asset_id
--   where p.nombre = 'Cuenta Principal'
--   order by s.rr_objetivo, a.simbolo;
--
--  select count(*) as operaciones_reales from public.trades where es_demo = false;
-- ============================================================================
