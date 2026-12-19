#!/usr/bin/env bash
# Print the latest email sent to an address (via the Mailpit API).
# Usage: dev/mail.sh <email> [--links|--json|--html]
#   (default) subject + text body; --links: just the links in the email, one per line
#   --json: Mailpit's full message JSON; --html: HTML body
# Exit code 1 if no message exists for the address.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
[ $# -ge 1 ] || die "usage: $0 <email> [--links|--json|--html]"
addr="$1" mode="${2:-}"
MP="http://127.0.0.1:$MAILPIT_UI_PORT/api/v1"
q="$(jq -rn --arg a "$addr" '"to:\"" + $a + "\"" | @uri')"
id="$(curl -sf "$MP/search?query=$q&limit=1" | jq -r '.messages[0].ID // empty')"
[ -n "$id" ] || { echo "no email found for $addr" >&2; exit 1; }
msg="$(curl -sf "$MP/message/$id")"
case "$mode" in
  --json) echo "$msg" ;;
  --html) jq -r .HTML <<<"$msg" ;;
  --links)
    # Decode &amp; in HTML hrefs; prefer links from the HTML part
    jq -r '.HTML // ""' <<<"$msg" | grep -oE 'href="[^"]+"' | sed -E 's/^href="//; s/"$//; s/&amp;/\&/g' | awk '!seen[$0]++'
    ;;
  *)
    jq -r '"From:    " + .From.Address, "To:      " + ([.To[].Address] | join(", ")), "Subject: " + .Subject, "Date:    " + .Date, "", .Text' <<<"$msg"
    ;;
esac
