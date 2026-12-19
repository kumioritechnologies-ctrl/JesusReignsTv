#!/usr/bin/env bash
# Stop every component started by dev/up.sh, using only our pid files
# (.local/run/*.pid) and Postgres' own postmaster.pid. Never kills by name.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

for name in gateway functions postgrest gotrue mailpit; do
  stop_bg "$name"
done
pg_stop
log "local stack stopped (data kept in $LOCAL_DIR)"
