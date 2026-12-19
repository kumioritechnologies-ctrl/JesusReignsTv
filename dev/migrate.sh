#!/usr/bin/env bash
# Apply only the supabase/migrations/*.sql files not yet applied (tracked in
# supabase_migrations.schema_migrations, like `supabase migration up`).
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
pg_is_up || die "postgres is not running (dev/up.sh)"
apply_migrations pending
reload_postgrest
