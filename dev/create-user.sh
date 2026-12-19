#!/usr/bin/env bash
# Create (or update) an already-confirmed user via the GoTrue admin API and,
# optionally, give it a role in public.user_roles (role must be a valid
# public.app_role value, e.g. admin).
# Usage: dev/create-user.sh <email> <password> [role]
# Prints the user id on stdout.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
[ $# -ge 2 ] || die "usage: $0 <email> <password> [role]"
email="$1" password="$2" role="${3:-}"
load_stack_env
API="http://127.0.0.1:$GATEWAY_PORT/auth/v1"
H=(-H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -H "Content-Type: application/json")

body="$(jq -n --arg e "$email" --arg p "$password" '{email:$e, password:$p, email_confirm:true}')"
resp="$(curl -s -w '\n%{http_code}' "${H[@]}" -X POST "$API/admin/users" -d "$body")"
code="${resp##*$'\n'}"; resp="${resp%$'\n'*}"
if [ "$code" = 200 ] || [ "$code" = 201 ]; then
  id="$(jq -r .id <<<"$resp")"
  log "created confirmed user $email ($id)" >&2
else
  id="$(psql_super -d postgres -tAc "select id from auth.users where lower(email) = lower('${email//\'/\'\'}')")"
  [ -n "$id" ] || die "GoTrue admin API returned $code: $resp"
  body="$(jq -n --arg p "$password" '{password:$p, email_confirm:true}')"
  code="$(curl -s -o /dev/null -w '%{http_code}' "${H[@]}" -X PUT "$API/admin/users/$id" -d "$body")"
  [ "$code" = 200 ] || die "updating existing user $email failed ($code)"
  log "user $email already existed ($id); password reset and email confirmed" >&2
fi

if [ -n "$role" ]; then
  psql_super -d postgres -v uid="$id" -v role="$role" >/dev/null <<'SQL' || die "could not insert role (does public.user_roles / app_role exist and is '$role' a valid app_role?)"
insert into public.user_roles (user_id, role)
select :'uid'::uuid, :'role'::public.app_role
where not exists (select 1 from public.user_roles where user_id = :'uid'::uuid and role = :'role'::public.app_role);
SQL
  log "granted role '$role' to $email" >&2
fi
echo "$id"
