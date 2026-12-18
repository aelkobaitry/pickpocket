#!/usr/bin/env bash
# Applies every migration to an empty Postgres, then runs the SQL tests.
set -euo pipefail
export LC_ALL=C
: "${DATABASE_URL:?DATABASE_URL must point at an empty Postgres}"
psql_run() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -v REQUIRE_DBLINK="${REQUIRE_DBLINK:-0}" -q "$@"; }

# Supabase creates these roles itself; a plain Postgres needs them for grants and policies.
psql_run -c "do \$\$ begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end \$\$;"

# Supabase grants every new public table, sequence and function to its API roles; copy that so the
# migrations' revokes are what keeps browsers out.
psql_run -c "grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;"

shopt -s nullglob
for file in supabase/migrations/*.sql; do
  echo "migration: $file"
  psql_run -f "$file"
done
for file in supabase/tests/*.sql; do
  echo "test: $file"
  psql_run -f "$file"
done
echo "database checks passed"
