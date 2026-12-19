#!/usr/bin/env bash
# Start the local Supabase-compatible stack (initialising on first run), wait
# until every component is healthy, then print URLs and keys. Safe to re-run.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

[ "$(id -u)" = 0 ] || die "run as root (Postgres is started as the postgres OS user via runuser)"

"$DEV_DIR/fetch-bins.sh" >/dev/null
[ -d "$DEV_DIR/node_modules/pg" ] || (cd "$DEV_DIR" && npm install --no-audit --no-fund --silent)
node "$DEV_DIR/gen-keys.mjs"
load_stack_env

export DENO_DIR="$LOCAL_DIR/deno-cache"
export DENO_NO_UPDATE_CHECK=1
[ -f /root/.ccr/ca-bundle.crt ] && export DENO_CERT=/root/.ccr/ca-bundle.crt
mkdir -p "$DENO_DIR" "$LOCAL_DIR/functions-scratch"

# ---------------------------------------------------------------- Mailpit
start_bg mailpit "$BIN_DIR/mailpit" "$BIN_DIR/mailpit" \
  --smtp "127.0.0.1:$MAILPIT_SMTP_PORT" --listen "127.0.0.1:$MAILPIT_UI_PORT" \
  --smtp-auth-accept-any --smtp-auth-allow-insecure --disable-version-check \
  --database "$LOCAL_DIR/mailpit.db" --max 2000

# --------------------------------------------------------------- Postgres
pg_init_cluster
pg_start
psql_super -d postgres -f "$DEV_DIR/sql/00-roles.sql" >/dev/null
if [ -f "$RUN_DIR/.fresh-cluster" ]; then
  # Fresh cluster: create the database the way `supabase start` does, then apply
  # the app's migrations + seed. (If a migration fails, fix it and run
  # dev/migrate.sh - applied files are recorded - or dev/reset-db.sh.)
  db_bootstrap
  rm -f "$RUN_DIR/.fresh-cluster"
  apply_migrations all
  apply_seed
fi

# ----------------------------------------------------------------- GoTrue
# (GoTrue also runs its own migrations on start, so upgrades are applied.)
mapfile -t GOTRUE_ENVS < <(gotrue_env)
(cd "$LOCAL_DIR" && start_bg gotrue "$BIN_DIR/gotrue" env -i "PATH=$PATH" "${GOTRUE_ENVS[@]}" "$BIN_DIR/gotrue" serve)
# post-auth gap filling is idempotent; re-run in case GoTrue was upgraded
wait_http gotrue "http://127.0.0.1:$GOTRUE_PORT/health" 60
psql_super -d postgres -f "$DEV_DIR/sql/20-post-auth.sql" >/dev/null

# -------------------------------------------------------------- PostgREST
cat >"$LOCAL_DIR/postgrest.conf" <<CONF
db-uri = "postgres://authenticator:$DB_PASSWORD@127.0.0.1:$PG_PORT/postgres"
db-schemas = "public"
db-anon-role = "anon"
db-extra-search-path = "public,extensions"
db-max-rows = 1000
db-pool = 10
db-channel-enabled = true
db-plan-enabled = false
jwt-secret = "$JWT_SECRET"
jwt-secret-is-base64 = false
server-host = "127.0.0.1"
server-port = $POSTGREST_PORT
admin-server-port = $POSTGREST_ADMIN_PORT
openapi-mode = "follow-privileges"
log-level = "error"
CONF
chmod 600 "$LOCAL_DIR/postgrest.conf"
start_bg postgrest "$BIN_DIR/postgrest" "$BIN_DIR/postgrest" "$LOCAL_DIR/postgrest.conf"

# ------------------------------------------------- edge functions (Deno)
start_bg functions "$BIN_DIR/deno" env \
  FUNCTIONS_PORT="$FUNCTIONS_PORT" JWT_SECRET="$JWT_SECRET" \
  SUPABASE_URL="$SUPABASE_URL" SUPABASE_ANON_KEY="$SUPABASE_ANON_KEY" \
  SUPABASE_SERVICE_ROLE_KEY="$SUPABASE_SERVICE_ROLE_KEY" \
  SUPABASE_DB_URL="postgresql://postgres:$DB_PASSWORD@127.0.0.1:$PG_PORT/postgres" \
  "$BIN_DIR/deno" run --allow-all --no-prompt "$DEV_DIR/functions-runtime/router.ts"

# ---------------------------------------------------------------- gateway
start_bg gateway "$(command -v node)" env \
  GATEWAY_PORT="$GATEWAY_PORT" GOTRUE_PORT="$GOTRUE_PORT" POSTGREST_PORT="$POSTGREST_PORT" \
  FUNCTIONS_PORT="$FUNCTIONS_PORT" JWT_SECRET="$JWT_SECRET" SUPABASE_URL="$SUPABASE_URL" \
  SUPABASE_ANON_KEY="$SUPABASE_ANON_KEY" SUPABASE_SERVICE_ROLE_KEY="$SUPABASE_SERVICE_ROLE_KEY" \
  STORAGE_DIR="$STORAGE_DIR" TEMPLATES_DIR="$ROOT_DIR/supabase/templates" \
  STORAGE_DB_URL="postgresql://postgres:$DB_PASSWORD@127.0.0.1:$PG_PORT/postgres" \
  "$(command -v node)" "$DEV_DIR/gateway.mjs"

# ----------------------------------------------------------------- health
wait_http mailpit   "http://127.0.0.1:$MAILPIT_UI_PORT/api/v1/info" 30
wait_http postgrest "http://127.0.0.1:$POSTGREST_ADMIN_PORT/ready" 60
wait_http functions "http://127.0.0.1:$FUNCTIONS_PORT/_health" 60
wait_http gateway   "http://127.0.0.1:$GATEWAY_PORT/health" 30
code="$(curl -s -o /dev/null -w '%{http_code}' -H "apikey: $SUPABASE_ANON_KEY" "http://127.0.0.1:$GATEWAY_PORT/auth/v1/health")"
[ "$code" = 200 ] || die "gateway -> auth health returned $code"
code="$(curl -s -o /dev/null -w '%{http_code}' -H "apikey: $SUPABASE_ANON_KEY" "http://127.0.0.1:$GATEWAY_PORT/rest/v1/")"
[ "$code" = 200 ] || die "gateway -> rest returned $code"

pending="$(pending_migrations)"
[ "$pending" = 0 ] || warn "$pending migration file(s) in supabase/migrations are not applied yet: run dev/migrate.sh (or dev/reset-db.sh)"

cat <<INFO

  Local Supabase stack is up.
  API URL (VITE_SUPABASE_URL) : $SUPABASE_URL
  DB URL                      : postgresql://postgres:$DB_PASSWORD@127.0.0.1:$PG_PORT/postgres
  Mailpit (email inbox)       : http://127.0.0.1:$MAILPIT_UI_PORT
  anon key                    : $SUPABASE_ANON_KEY
  service_role key (server!)  : $SUPABASE_SERVICE_ROLE_KEY
  JWT secret                  : $JWT_SECRET
  Keys file                   : $STACK_ENV   (app keys also written to $ROOT_DIR/.env.local)
  Logs                        : $LOG_DIR/

INFO
