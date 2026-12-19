#!/usr/bin/env bash
# Download the pinned native binaries (PostgREST, GoTrue, Mailpit, Deno) into
# .local/bin. Idempotent: a binary whose version marker matches is skipped.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

DL_DIR="$LOCAL_DIR/downloads"
mkdir -p "$DL_DIR"

CURL=(curl -fsSL --retry 3 --retry-delay 2)
[ -f /root/.ccr/ca-bundle.crt ] && CURL+=(--cacert /root/.ccr/ca-bundle.crt)

have_version() { [ -x "$BIN_DIR/$1" ] && [ "$(cat "$BIN_DIR/.$1.version" 2>/dev/null)" = "$2" ]; }
mark_version() { echo "$2" >"$BIN_DIR/.$1.version"; }

# Each archive is unpacked into its own fresh directory, then only the
# expected file(s) are copied into .local/bin.
fresh_dir() { rm -rf "$DL_DIR/$1"; mkdir -p "$DL_DIR/$1"; echo "$DL_DIR/$1"; }

# --- PostgREST ------------------------------------------------------------
if ! have_version postgrest "$POSTGREST_VERSION"; then
  log "downloading PostgREST $POSTGREST_VERSION"
  d="$(fresh_dir postgrest)"
  base="https://github.com/PostgREST/postgrest/releases/download/$POSTGREST_VERSION"
  # Asset naming changed over time: try both.
  "${CURL[@]}" -o "$d/pgrst.tar.xz" "$base/postgrest-$POSTGREST_VERSION-linux-static-x86-64.tar.xz" \
    || "${CURL[@]}" -o "$d/pgrst.tar.xz" "$base/postgrest-$POSTGREST_VERSION-linux-static-x64.tar.xz"
  tar -xJf "$d/pgrst.tar.xz" -C "$d"
  install -m 0755 "$d/postgrest" "$BIN_DIR/postgrest"
  mark_version postgrest "$POSTGREST_VERSION"
fi

# --- GoTrue (supabase/auth) ----------------------------------------------
if ! have_version gotrue "$GOTRUE_VERSION" || [ ! -d "$AUTH_MIGRATIONS_DIR" ]; then
  log "downloading GoTrue (supabase/auth) $GOTRUE_VERSION"
  d="$(fresh_dir gotrue)"
  "${CURL[@]}" -o "$d/auth.tar.gz" \
    "https://github.com/supabase/auth/releases/download/$GOTRUE_VERSION/auth-$GOTRUE_VERSION-x86.tar.gz"
  tar -xzf "$d/auth.tar.gz" -C "$d"
  exe="$(find "$d" -maxdepth 2 -type f \( -name auth -o -name gotrue \) | head -1)"
  mig="$(find "$d" -maxdepth 2 -type d -name migrations | head -1)"
  [ -n "$exe" ] && [ -n "$mig" ] || die "unexpected GoTrue archive layout: $(ls -R "$d" | head -20)"
  install -m 0755 "$exe" "$BIN_DIR/gotrue"
  rm -rf "$AUTH_MIGRATIONS_DIR"; mkdir -p "$(dirname "$AUTH_MIGRATIONS_DIR")"
  cp -r "$mig" "$AUTH_MIGRATIONS_DIR"
  mark_version gotrue "$GOTRUE_VERSION"
fi

# --- Mailpit --------------------------------------------------------------
if ! have_version mailpit "$MAILPIT_VERSION"; then
  log "downloading Mailpit $MAILPIT_VERSION"
  d="$(fresh_dir mailpit)"
  "${CURL[@]}" -o "$d/mailpit.tar.gz" \
    "https://github.com/axllent/mailpit/releases/download/$MAILPIT_VERSION/mailpit-linux-amd64.tar.gz"
  tar -xzf "$d/mailpit.tar.gz" -C "$d"
  install -m 0755 "$d/mailpit" "$BIN_DIR/mailpit"
  mark_version mailpit "$MAILPIT_VERSION"
fi

# --- Deno -----------------------------------------------------------------
if ! have_version deno "$DENO_VERSION"; then
  log "downloading Deno $DENO_VERSION"
  d="$(fresh_dir deno)"
  "${CURL[@]}" -o "$d/deno.zip" \
    "https://github.com/denoland/deno/releases/download/$DENO_VERSION/deno-x86_64-unknown-linux-gnu.zip"
  unzip -q -o "$d/deno.zip" -d "$d"
  install -m 0755 "$d/deno" "$BIN_DIR/deno"
  mark_version deno "$DENO_VERSION"
fi

rm -rf "$DL_DIR"
log "binaries present in $BIN_DIR:"
for b in postgrest gotrue mailpit deno; do printf '  %-10s %s\n' "$b" "$(cat "$BIN_DIR/.$b.version")"; done
