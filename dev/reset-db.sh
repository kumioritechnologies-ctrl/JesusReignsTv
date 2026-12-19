#!/usr/bin/env bash
# Drop and recreate the `postgres` database (like `supabase db reset`):
#   fresh DB -> Supabase baseline (schemas, extensions, grants) -> GoTrue
#   migrations -> auth gap-filling -> storage schema -> supabase/migrations/*.sql
#   (filename order) -> supabase/seed.sql -> NOTIFY PostgREST.
# Users, sessions, storage objects (and files) are all wiped. Roles and keys stay.
#
# Usage: dev/reset-db.sh [--baseline]
#   --baseline  stop after the Supabase baseline (no app migrations, no seed);
#               useful to test the platform itself or bisect a broken migration.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
baseline=0
[ "${1:-}" = "--baseline" ] && baseline=1
load_stack_env
pg_is_up || die "postgres is not running (dev/up.sh)"

log "dropping and recreating database 'postgres'"
psql_super -d template1 <<'SQL' >/dev/null
select pg_terminate_backend(pid) from pg_stat_activity where datname = 'postgres' and pid <> pg_backend_pid();
drop database if exists postgres with (force);
create database postgres owner postgres;
SQL
rm -rf "${STORAGE_DIR:?}"/*

db_bootstrap
if [ "$baseline" = 0 ]; then
  apply_migrations all
  apply_seed
else
  log "--baseline: skipping supabase/migrations and seed.sql"
fi
reload_postgrest
# PostgREST's pool was cut by the drop; wait until it has reconnected.
if is_running postgrest; then wait_http postgrest "http://127.0.0.1:$POSTGREST_ADMIN_PORT/ready" 60; fi
log "database reset complete"
