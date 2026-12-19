#!/usr/bin/env bash
# =============================================================================
# supabase/tests/run.sh — apply the migrations to a throwaway Postgres 16 cluster
# and run the RLS / behaviour test-suite.
#
#   supabase/tests/run.sh            # init (if needed), start, test, stop
#   KEEP_RUNNING=1 supabase/tests/run.sh   # leave the cluster up afterwards
#
# Env overrides:
#   PG_BIN   (default /usr/lib/postgresql/16/bin)
#   PG_DATA  (default /tmp/claude-0/s/230877423746/scratchpad/pgtest/data — any writable dir)
#   PG_PORT  (default 54329; NEVER 54322, that is the dev stack)
#
# What it does:
#   1. creates two databases:
#        jrtv_test       — bootstrap (with a minimal storage schema stub), all
#                          migrations, seed.sql twice (idempotency), then tests
#        jrtv_nostorage  — bootstrap WITHOUT storage; proves the storage
#                          migration skips cleanly when storage is absent
#   2. runs every supabase/tests/sql/*.sql file in order (each file is one
#      transaction-scoped suite; failures RAISE EXCEPTION and stop that file)
#   3. prints a PASS/FAIL summary; exit code 0 only if everything passed
# =============================================================================
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
PG_BIN="${PG_BIN:-/usr/lib/postgresql/16/bin}"
PG_DATA="${PG_DATA:-/tmp/claude-0/s/230877423746/scratchpad/pgtest/data}"
PG_PORT="${PG_PORT:-54329}"
PG_SOCK="$(dirname "$PG_DATA")/sock"
LOG_DIR="$(dirname "$PG_DATA")/logs"

if [[ "$PG_PORT" == "54322" ]]; then
  echo "Refusing to use port 54322 (reserved for the dev stack)." >&2
  exit 2
fi

# The postgres OS user must be able to traverse (x only, not read) every ancestor
# of the data/socket dir. Re-checked before every call because temp-dir cleaners
# may reset permissions on the scratch area while the suite runs.
ensure_traverse() {
  [[ "$(id -u)" == "0" ]] || return 0
  local d; d="$(dirname "$PG_DATA")"
  while [[ "$d" != "/" ]]; do
    runuser -u postgres -- test -x "$d" 2>/dev/null || chmod o+x "$d"
    d="$(dirname "$d")"
  done
}

# Postgres refuses to run as root: run server commands as the postgres OS user.
as_pg() {
  if [[ "$(id -u)" == "0" ]]; then
    ensure_traverse
    runuser -u postgres -- "$@"
  else
    "$@"
  fi
}

PSQL=(psql -X -q -v ON_ERROR_STOP=1 -h "$PG_SOCK" -p "$PG_PORT" -U postgres)

start_cluster() {
  mkdir -p "$PG_DATA" "$PG_SOCK" "$LOG_DIR"
  if [[ "$(id -u)" == "0" ]]; then
    chown -R postgres:postgres "$(dirname "$PG_DATA")"
  fi
  if [[ ! -f "$PG_DATA/PG_VERSION" ]]; then
    as_pg "$PG_BIN/initdb" -D "$PG_DATA" -U postgres --auth=trust -E UTF8 --locale=C.UTF-8 >"$LOG_DIR/initdb.log" 2>&1 \
      || { cat "$LOG_DIR/initdb.log"; exit 1; }
  fi
  if ! as_pg "$PG_BIN/pg_ctl" -D "$PG_DATA" status >/dev/null 2>&1; then
    as_pg "$PG_BIN/pg_ctl" -D "$PG_DATA" -l "$LOG_DIR/postgres.log" -w \
      -o "-p $PG_PORT -k $PG_SOCK -c listen_addresses='' -c fsync=off" start >/dev/null \
      || { tail -50 "$LOG_DIR/postgres.log"; exit 1; }
  fi
}

stop_cluster() {
  as_pg "$PG_BIN/pg_ctl" -D "$PG_DATA" -m fast stop >/dev/null 2>&1 || true
}

if [[ "${KEEP_RUNNING:-0}" != "1" ]]; then
  trap stop_cluster EXIT
fi

start_cluster

run_sql_file() { # db file [extra psql args...]
  local db="$1" file="$2"; shift 2
  as_pg "${PSQL[@]}" -d "$db" "$@" -f "$file"
}

setup_db() { # db with_storage
  local db="$1" with_storage="$2"
  as_pg "${PSQL[@]}" -d postgres -c "drop database if exists $db with (force)" -c "create database $db" >/dev/null || exit 1
  run_sql_file "$db" "$HERE/bootstrap.sql" -v with_storage="$with_storage" >/dev/null || { echo "bootstrap failed ($db)"; exit 1; }
  for m in "$ROOT"/supabase/migrations/*.sql; do
    if ! run_sql_file "$db" "$m" >"$LOG_DIR/migrate.log" 2>&1; then
      echo "MIGRATION FAILED ($db): $(basename "$m")"; cat "$LOG_DIR/migrate.log"; exit 1
    fi
  done
}

declare -a RESULTS=()
FAILED=0

echo "== jrtv_nostorage: migrations without a storage schema"
setup_db jrtv_nostorage 0
if as_pg "${PSQL[@]}" -d jrtv_nostorage -tAc "select to_regnamespace('storage') is null" | grep -q t; then
  RESULTS+=("PASS  migrations apply with no storage schema (storage migration skipped)")
else
  RESULTS+=("FAIL  storage schema unexpectedly present"); FAILED=1
fi

echo "== jrtv_test: migrations + storage stub"
setup_db jrtv_test 1
RESULTS+=("PASS  all $(ls "$ROOT"/supabase/migrations/*.sql | wc -l) migrations applied (with storage stub)")

for pass in 1 2; do
  if run_sql_file jrtv_test "$ROOT/supabase/seed.sql" >"$LOG_DIR/seed.log" 2>&1; then
    RESULTS+=("PASS  seed.sql run #$pass")
  else
    RESULTS+=("FAIL  seed.sql run #$pass"); cat "$LOG_DIR/seed.log"; FAILED=1
  fi
done

# Test harness helpers + fixture users (committed; each suite runs in its own transaction).
run_sql_file jrtv_test "$HERE/sql/_helpers.sql" >/dev/null 2>&1 || { echo "helpers failed"; run_sql_file jrtv_test "$HERE/sql/_helpers.sql"; exit 1; }

TOTAL_ASSERTS=0
for t in "$HERE"/sql/[0-9]*.sql; do
  name="$(basename "$t")"
  out="$LOG_DIR/${name%.sql}.out"
  if run_sql_file jrtv_test "$t" -o /dev/null >"$out" 2>&1; then
    n=$(grep -c "ok - " "$out" || true)
    TOTAL_ASSERTS=$((TOTAL_ASSERTS + n))
    RESULTS+=("PASS  $name ($n assertions)")
  else
    n=$(grep -c "ok - " "$out" || true)
    TOTAL_ASSERTS=$((TOTAL_ASSERTS + n))
    RESULTS+=("FAIL  $name (after $n passing assertions)")
    FAILED=1
    echo "---- $name output (tail) ----"; tail -25 "$out"; echo "-----------------------------"
  fi
done

# types.ts must match the live schema
if command -v python3 >/dev/null; then
  if python3 "$HERE/gen_types.py" --check --port "$PG_PORT" --host "$PG_SOCK" --db jrtv_test >"$LOG_DIR/types.log" 2>&1; then
    RESULTS+=("PASS  src/integrations/supabase/types.ts matches the migrated schema")
  else
    RESULTS+=("FAIL  src/integrations/supabase/types.ts is out of date (run: KEEP_RUNNING=1 supabase/tests/run.sh; python3 supabase/tests/gen_types.py --write)")
    tail -20 "$LOG_DIR/types.log"
    FAILED=1
  fi
fi

echo
echo "================ TEST SUMMARY ================"
printf '%s\n' "${RESULTS[@]}"
echo "----------------------------------------------"
echo "assertions passed: $TOTAL_ASSERTS"
if [[ $FAILED -eq 0 ]]; then
  echo "RESULT: ALL PASSED"
else
  echo "RESULT: FAILURES (logs in $LOG_DIR)"
fi
exit $FAILED
