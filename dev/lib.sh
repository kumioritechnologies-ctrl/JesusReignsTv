# shellcheck shell=bash
# Shared settings and helpers for the local Supabase-compatible stack.
# Sourced by the other dev/*.sh scripts; not meant to be run directly.

set -euo pipefail

DEV_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$DEV_DIR/.." && pwd)"
LOCAL_DIR="$ROOT_DIR/.local"
BIN_DIR="$LOCAL_DIR/bin"
RUN_DIR="$LOCAL_DIR/run"        # pid files
LOG_DIR="$LOCAL_DIR/logs"
PGDATA="$LOCAL_DIR/pgdata"
STORAGE_DIR="$LOCAL_DIR/storage"
AUTH_MIGRATIONS_DIR="$LOCAL_DIR/auth/migrations"
PG_BIN="/usr/lib/postgresql/16/bin"
STACK_ENV="$DEV_DIR/.env.local-stack"

# ---- ports -------------------------------------------------------------
GATEWAY_PORT=54321     # the only URL the app talks to (Kong equivalent)
PG_PORT=54322          # Postgres
MAILPIT_UI_PORT=54324  # Mailpit web UI + REST API
MAILPIT_SMTP_PORT=54325
GOTRUE_PORT=54331      # internal: GoTrue (auth)
POSTGREST_PORT=54332   # internal: PostgREST
FUNCTIONS_PORT=54333   # internal: Deno edge-function router
POSTGREST_ADMIN_PORT=54334

# The same dev password the Supabase CLI uses for every DB role locally.
DB_PASSWORD="postgres"
DB_URL="postgresql://postgres:${DB_PASSWORD}@127.0.0.1:${PG_PORT}/postgres"

# shellcheck disable=SC1091
source "$DEV_DIR/versions.env"

mkdir -p "$BIN_DIR" "$RUN_DIR" "$LOG_DIR" "$STORAGE_DIR"

log()  { printf '\033[1;34m[dev]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[dev] WARN:\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m[dev] ERROR:\033[0m %s\n' "$*" >&2; exit 1; }

# Run a command as the postgres OS user (Postgres refuses to run as root).
as_pg() { runuser -u postgres -- "$@"; }

# psql as the superuser over TCP. Extra args are passed through.
psql_super() {
  PGPASSWORD="$DB_PASSWORD" PGOPTIONS="-c client_min_messages=warning" psql -X -q -h 127.0.0.1 -p "$PG_PORT" -U postgres -v ON_ERROR_STOP=1 "$@"
}

load_stack_env() {
  [ -f "$STACK_ENV" ] || die "$STACK_ENV missing; run dev/up.sh first"
  set -a
  # shellcheck disable=SC1090
  source "$STACK_ENV"
  set +a
}

# ---- process bookkeeping (pid files only, never by name) ---------------
pidfile() { echo "$RUN_DIR/$1.pid"; }

# is_running NAME -> true if the pid in the pid file is alive and its
# executable is the one we expect (guards against pid reuse).
is_running() {
  local name="$1" pf pid
  pf="$(pidfile "$name")"
  [ -f "$pf" ] || return 1
  pid="$(cat "$pf" 2>/dev/null || true)"
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null || return 1
  local want
  want="$(cat "$pf.exe" 2>/dev/null || true)"
  if [ -n "$want" ]; then
    local have
    have="$(readlink "/proc/$pid/exe" 2>/dev/null || true)"
    [ "$have" = "$want" ] || return 1
  fi
  return 0
}

# start_bg NAME EXE CMD... : run CMD in the background (new session), stdout/err
# to .local/logs/NAME.log, remember its pid + EXE (the binary the process ends
# up exec-ing, used to guard against pid reuse).
start_bg() {
  local name="$1" exe="$2"; shift 2
  if is_running "$name"; then
    log "$name already running (pid $(cat "$(pidfile "$name")"))"
    return 0
  fi
  local logf="$LOG_DIR/$name.log"
  echo "---- $(date -Is) starting $name" >>"$logf"
  setsid "$@" >>"$logf" 2>&1 < /dev/null &
  local pid=$!
  echo "$pid" >"$(pidfile "$name")"
  readlink -f "$exe" >"$(pidfile "$name").exe"
  log "started $name (pid $pid, log $logf)"
}

stop_bg() {
  local name="$1" pf pid
  pf="$(pidfile "$name")"
  if ! is_running "$name"; then
    rm -f "$pf" "$pf.exe"
    return 0
  fi
  pid="$(cat "$pf")"
  kill -TERM "$pid" 2>/dev/null || true
  for _ in $(seq 1 50); do
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.1
  done
  if kill -0 "$pid" 2>/dev/null; then
    warn "$name (pid $pid) did not exit on TERM; sending KILL"
    kill -KILL "$pid" 2>/dev/null || true
  fi
  rm -f "$pf" "$pf.exe"
  log "stopped $name"
}

# wait_http NAME URL [TIMEOUT_SECONDS] : wait for any HTTP response < 500
wait_http() {
  local name="$1" url="$2" timeout="${3:-60}" code
  for _ in $(seq 1 $((timeout * 4))); do
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$url" || true)"
    if [ -n "$code" ] && [ "$code" != "000" ] && [ "$code" -lt 500 ]; then
      return 0
    fi
    sleep 0.25
  done
  die "$name did not become healthy at $url within ${timeout}s (see $LOG_DIR/$name.log)"
}

pg_is_up() { "$PG_BIN/pg_isready" -q -h 127.0.0.1 -p "$PG_PORT" >/dev/null 2>&1; }

# ======================================================================
# Postgres
# ======================================================================
pg_init_cluster() {
  [ -f "$PGDATA/PG_VERSION" ] && return 0
  log "initialising Postgres cluster in $PGDATA"
  mkdir -p "$PGDATA"
  chown -R postgres:postgres "$PGDATA"
  chmod 700 "$PGDATA"
  local pwfile
  pwfile="$(mktemp)"; echo "$DB_PASSWORD" >"$pwfile"; chown postgres "$pwfile"
  as_pg "$PG_BIN/initdb" -D "$PGDATA" -U postgres --pwfile="$pwfile" \
    --auth-local=trust --auth-host=scram-sha-256 -E UTF8 --locale=C.UTF-8 >"$LOG_DIR/initdb.log" 2>&1 \
    || { rm -f "$pwfile"; die "initdb failed, see $LOG_DIR/initdb.log"; }
  rm -f "$pwfile"
  cat >>"$PGDATA/postgresql.conf" <<CONF

# ---- jrtv local stack (dev/lib.sh) ----
listen_addresses = '127.0.0.1'
port = $PG_PORT
unix_socket_directories = '$PGDATA'
max_connections = 200
shared_preload_libraries = 'pg_stat_statements'
log_min_messages = warning
log_min_error_statement = error
timezone = 'UTC'
CONF
  # Only loopback TCP with password; local socket (inside pgdata) is trust.
  cat >"$PGDATA/pg_hba.conf" <<HBA
local all all trust
host  all all 127.0.0.1/32 scram-sha-256
host  all all ::1/128      scram-sha-256
HBA
  chown postgres:postgres "$PGDATA/postgresql.conf" "$PGDATA/pg_hba.conf"
  touch "$RUN_DIR/.fresh-cluster"
}

pg_start() {
  if pg_is_up; then log "postgres already running on $PG_PORT"; return 0; fi
  # Stale pid file from an unclean shutdown is handled by pg_ctl itself.
  chown -R postgres:postgres "$PGDATA"
  touch "$LOG_DIR/postgres.log"; chown postgres "$LOG_DIR/postgres.log"
  as_pg "$PG_BIN/pg_ctl" -D "$PGDATA" -l "$LOG_DIR/postgres.log" -w -t 60 start >/dev/null \
    || die "postgres failed to start, see $LOG_DIR/postgres.log"
  log "postgres started on 127.0.0.1:$PG_PORT"
}

pg_stop() {
  [ -f "$PGDATA/postmaster.pid" ] || return 0
  as_pg "$PG_BIN/pg_ctl" -D "$PGDATA" -m fast -w -t 60 stop >/dev/null 2>&1 || true
  log "stopped postgres"
}

# ======================================================================
# GoTrue
# ======================================================================
# Prints the GoTrue environment as KEY=VALUE lines (for `env`).
gotrue_env() {
  local tpl_base="http://127.0.0.1:$GATEWAY_PORT/__local/templates"
  cat <<ENV
API_EXTERNAL_URL=http://127.0.0.1:$GATEWAY_PORT
GOTRUE_API_HOST=127.0.0.1
GOTRUE_API_PORT=$GOTRUE_PORT
PORT=$GOTRUE_PORT
GOTRUE_DB_DRIVER=postgres
GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin:$DB_PASSWORD@127.0.0.1:$PG_PORT/postgres?sslmode=disable
DATABASE_URL=postgres://supabase_auth_admin:$DB_PASSWORD@127.0.0.1:$PG_PORT/postgres?sslmode=disable
GOTRUE_DB_NAMESPACE=auth
GOTRUE_DB_MIGRATIONS_PATH=$AUTH_MIGRATIONS_DIR
GOTRUE_SITE_URL=http://127.0.0.1:5173
GOTRUE_URI_ALLOW_LIST=http://127.0.0.1:5173/**,http://localhost:5173/**,http://127.0.0.1:4173/**,http://localhost:4173/**
GOTRUE_DISABLE_SIGNUP=false
GOTRUE_JWT_SECRET=$JWT_SECRET
GOTRUE_JWT_EXP=3600
GOTRUE_JWT_AUD=authenticated
GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated
GOTRUE_JWT_ADMIN_ROLES=service_role
GOTRUE_JWT_ISSUER=http://127.0.0.1:$GATEWAY_PORT/auth/v1
GOTRUE_EXTERNAL_EMAIL_ENABLED=true
GOTRUE_EXTERNAL_PHONE_ENABLED=false
GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED=false
GOTRUE_MAILER_AUTOCONFIRM=false
GOTRUE_MAILER_SECURE_EMAIL_CHANGE_ENABLED=true
GOTRUE_MAILER_OTP_EXP=3600
GOTRUE_MAILER_URLPATHS_INVITE=/auth/v1/verify
GOTRUE_MAILER_URLPATHS_CONFIRMATION=/auth/v1/verify
GOTRUE_MAILER_URLPATHS_RECOVERY=/auth/v1/verify
GOTRUE_MAILER_URLPATHS_EMAIL_CHANGE=/auth/v1/verify
GOTRUE_SMTP_HOST=127.0.0.1
GOTRUE_SMTP_PORT=$MAILPIT_SMTP_PORT
GOTRUE_SMTP_USER=local
GOTRUE_SMTP_PASS=local
GOTRUE_SMTP_ADMIN_EMAIL=no-reply@jesusreigns.local
GOTRUE_SMTP_SENDER_NAME=Jesus Reigns TV (local)
GOTRUE_SMTP_MAX_FREQUENCY=1s
GOTRUE_RATE_LIMIT_EMAIL_SENT=10000
GOTRUE_RATE_LIMIT_SMS_SENT=10000
GOTRUE_RATE_LIMIT_VERIFY=10000
GOTRUE_RATE_LIMIT_TOKEN_REFRESH=10000
GOTRUE_RATE_LIMIT_SSO=10000
GOTRUE_RATE_LIMIT_OTP=10000
GOTRUE_RATE_LIMIT_ANONYMOUS_USERS=10000
GOTRUE_PASSWORD_MIN_LENGTH=6
GOTRUE_SECURITY_REFRESH_TOKEN_ROTATION_ENABLED=true
GOTRUE_SECURITY_REFRESH_TOKEN_REUSE_INTERVAL=10
GOTRUE_LOG_LEVEL=info
ENV
  # Optional branded templates: supabase/templates/<type>.html is served by the
  # gateway and handed to GoTrue as a template URL (same as a hosted project's
  # custom email templates).
  local t
  for t in invite confirmation recovery magic_link email_change; do
    if [ -f "$ROOT_DIR/supabase/templates/$t.html" ]; then
      echo "GOTRUE_MAILER_TEMPLATES_$(echo "$t" | tr '[:lower:]' '[:upper:]')=$tpl_base/$t.html"
    fi
  done
}

gotrue_migrate() {
  log "running GoTrue migrations"
  local -a envs
  mapfile -t envs < <(gotrue_env)
  if ! (cd "$LOCAL_DIR" && env -i "PATH=$PATH" "${envs[@]}" "$BIN_DIR/gotrue" migrate) >>"$LOG_DIR/gotrue-migrate.log" 2>&1; then
    tail -20 "$LOG_DIR/gotrue-migrate.log" >&2
    die "GoTrue migrations failed (see $LOG_DIR/gotrue-migrate.log)"
  fi
}

# ======================================================================
# Database bootstrap (fresh database -> "new Supabase project" state)
# ======================================================================
db_bootstrap() {
  log "bootstrapping database (roles, schemas, auth, storage)"
  psql_super -d postgres -f "$DEV_DIR/sql/00-roles.sql" >/dev/null
  psql_super -d postgres -f "$DEV_DIR/sql/10-db-init.sql" >/dev/null
  gotrue_migrate
  psql_super -d postgres -f "$DEV_DIR/sql/20-post-auth.sql" >/dev/null
  psql_super -d postgres -f "$DEV_DIR/sql/30-storage.sql" >/dev/null
}

# Apply supabase/migrations/*.sql. Mode "all" applies every file (fresh DB);
# "pending" only files not yet recorded in supabase_migrations.schema_migrations.
apply_migrations() {
  local mode="${1:-all}" dir="$ROOT_DIR/supabase/migrations" f base version applied=0
  [ -d "$dir" ] || { log "no supabase/migrations directory; skipping"; return 0; }
  shopt -s nullglob
  local files=("$dir"/*.sql)
  shopt -u nullglob
  [ ${#files[@]} -gt 0 ] || { log "no migration files"; return 0; }
  for f in $(printf '%s\n' "${files[@]}" | LC_ALL=C sort); do
    base="$(basename "$f" .sql)"
    version="${base%%_*}"
    if [ "$mode" = pending ] && [ -n "$(psql_super -d postgres -tAc "select 1 from supabase_migrations.schema_migrations where version = '$version'")" ]; then
      continue
    fi
    log "applying migration $(basename "$f")"
    if ! psql_super -d postgres --single-transaction -f "$f" >>"$LOG_DIR/migrations.log" 2>"$LOG_DIR/migration-error.log"; then
      cat "$LOG_DIR/migration-error.log" >&2
      die "migration $(basename "$f") failed (error above, also in $LOG_DIR/migration-error.log)"
    fi
    psql_super -d postgres -c "insert into supabase_migrations.schema_migrations (version, name) values ('$version', '${base#*_}') on conflict (version) do nothing" >/dev/null
    applied=$((applied + 1))
  done
  log "$applied migration(s) applied"
}

pending_migrations() {
  local dir="$ROOT_DIR/supabase/migrations" f version n=0
  [ -d "$dir" ] || { echo 0; return; }
  for f in "$dir"/*.sql; do
    [ -e "$f" ] || continue
    version="$(basename "$f" .sql)"; version="${version%%_*}"
    [ -n "$(psql_super -d postgres -tAc "select 1 from supabase_migrations.schema_migrations where version = '$version'")" ] || n=$((n + 1))
  done
  echo "$n"
}

apply_seed() {
  local f="$ROOT_DIR/supabase/seed.sql"
  [ -f "$f" ] || { log "no supabase/seed.sql; skipping seed"; return 0; }
  log "applying supabase/seed.sql"
  if ! psql_super -d postgres --single-transaction -f "$f" >>"$LOG_DIR/migrations.log" 2>"$LOG_DIR/migration-error.log"; then
    cat "$LOG_DIR/migration-error.log" >&2
    die "seed.sql failed (error above)"
  fi
}

reload_postgrest() {
  psql_super -d postgres -c "notify pgrst, 'reload schema'; notify pgrst, 'reload config'" >/dev/null || true
}
