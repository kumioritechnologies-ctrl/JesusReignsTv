#!/usr/bin/env bash
# Health of each component of the local stack. Exit code 0 only if all healthy.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
set +e
bad=0
row() { printf '  %-10s %-8s %s\n' "$1" "$2" "$3"; [ "$2" = up ] || bad=1; }
http_ok() { local c; c="$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$@")"; [ "$c" -ge 200 ] 2>/dev/null && [ "$c" -lt 300 ]; }

echo "Local Supabase stack status:"
if pg_is_up; then row postgres up "127.0.0.1:$PG_PORT (pid $(head -1 "$PGDATA/postmaster.pid" 2>/dev/null))"; else row postgres DOWN "127.0.0.1:$PG_PORT"; fi
for spec in "gotrue:$GOTRUE_PORT:/health" "postgrest:$POSTGREST_ADMIN_PORT:/ready" "functions:$FUNCTIONS_PORT:/_health" \
            "mailpit:$MAILPIT_UI_PORT:/api/v1/info" "gateway:$GATEWAY_PORT:/health"; do
  IFS=: read -r name port path <<<"$spec"
  pid="$(cat "$(pidfile "$name")" 2>/dev/null)"
  if ! is_running "$name"; then row "$name" DOWN "(not running)"; continue; fi
  if http_ok "http://127.0.0.1:$port$path"; then row "$name" up "127.0.0.1:$port (pid $pid)"
  else row "$name" UNHEALTHY "127.0.0.1:$port (pid $pid) - see $LOG_DIR/$name.log"; fi
done
if [ -f "$STACK_ENV" ]; then
  load_stack_env
  for p in auth/v1/health rest/v1/; do
    if http_ok -H "apikey: $SUPABASE_ANON_KEY" "http://127.0.0.1:$GATEWAY_PORT/$p"; then row "via-gw" up "/$p"; else row "via-gw" FAIL "/$p"; fi
  done
  if pg_is_up; then
    n="$(pending_migrations 2>/dev/null)"
    [ "${n:-0}" = 0 ] || echo "  note: $n migration file(s) not applied (dev/migrate.sh)"
  fi
fi
exit $bad
