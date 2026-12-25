import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const schema = readFileSync(new URL("../schema_supabase.sql", import.meta.url), "utf8");
const migration = readFileSync(
  new URL("../supabase/migration_multi_sesion.sql", import.meta.url),
  "utf8",
);

function collapse(sql) {
  return sql.replace(/\s+/g, " ");
}

test("SQL: el esquema nuevo define sesión, claves y referencias estables", () => {
  const normalized = collapse(schema);
  assert.match(
    normalized,
    /system_assets[\s\S]*?sesion text not null default 'Única'[\s\S]*?constraint system_assets_system_asset_sesion_key unique \(system_id, asset_id, sesion\)/i,
  );
  assert.match(
    normalized,
    /portfolio_rules_portfolio_system_asset_key unique \(portfolio_id, system_asset_id\)/i,
  );
  assert.match(
    normalized,
    /portfolio_rules_system_asset_id_fkey foreign key \(system_asset_id\) references public\.system_assets \(id\) on delete cascade/i,
  );
  assert.match(
    normalized,
    /system_asset_id integer not null constraint trades_system_asset_id_fkey references public\.system_assets \(id\) on delete restrict/i,
  );
  assert.match(normalized, /on conflict \(system_id, asset_id, sesion\) do nothing/i);
  assert.match(normalized, /on conflict \(portfolio_id, system_asset_id\) do nothing/i);
});

test("SQL: migración transaccional, no destructiva y con backfill de ambos vínculos", () => {
  const normalized = collapse(migration);
  assert.match(migration, /^begin;$/m);
  assert.match(migration, /notify pgrst, 'reload schema';\s*commit;\s*$/i);
  assert.doesNotMatch(migration, /\b(drop\s+table|truncate|delete\s+from)\b/i);
  assert.match(normalized, /add column if not exists sesion text/i);
  assert.match(normalized, /add column if not exists system_asset_id integer/i);
  assert.match(normalized, /update public\.portfolio_rules r[\s\S]*?where r\.system_asset_id is null/i);
  assert.match(normalized, /update public\.trades t[\s\S]*?where t\.system_asset_id is null/i);
  assert.match(normalized, /insert into public\.system_assets[\s\S]*?where not exists \([\s\S]*?from public\.system_assets sa/i);
  assert.match(
    normalized,
    /add constraint system_assets_system_asset_sesion_key unique \(system_id, asset_id, sesion\)/i,
  );
  assert.match(
    normalized,
    /add constraint portfolio_rules_system_asset_id_fkey foreign key \(system_asset_id\) references public\.system_assets \(id\) on delete cascade/i,
  );
  assert.match(
    normalized,
    /add constraint trades_system_asset_id_fkey foreign key \(system_asset_id\) references public\.system_assets \(id\) on delete restrict/i,
  );
});

test("SQL: la migración es reejecutable y aborta ante vínculos imposibles", () => {
  const normalized = collapse(migration);
  // Cada DDL nuevo está condicionado o usa IF NOT EXISTS / IF EXISTS.
  assert.match(normalized, /add column if not exists/i);
  assert.match(normalized, /drop constraint if exists portfolio_rules_portfolio_pair_key/i);
  assert.match(normalized, /if not exists \( select 1 from pg_constraint/i);
  assert.match(normalized, /create index if not exists portfolio_rules_system_asset_id_idx/i);
  assert.match(normalized, /create index if not exists trades_system_asset_id_idx/i);
  // No convierte en NOT NULL ni crea FKs sin validar antes.
  const validationAt = normalized.indexOf("v_rules_missing");
  const notNullAt = normalized.indexOf("alter column system_asset_id set not null");
  const foreignKeyAt = normalized.indexOf("add constraint trades_system_asset_id_fkey");
  assert.ok(validationAt >= 0 && notNullAt > validationAt && foreignKeyAt > validationAt);
  assert.match(normalized, /raise exception 'Migración abortada/i);
  // Las restricciones del modelo de un solo activo se retiran explícitamente.
  assert.match(normalized, /drop constraint if exists portfolio_rules_system_asset_fkey/i);
  assert.match(normalized, /drop constraint if exists system_assets_system_asset_key/i);
});
