#!/bin/sh
# Create one invitation link. Run on the server:  ./invite.sh [uses] [days-valid]
# Each link works for `uses` sign-ups (default 1) and expires after `days-valid` days (default 7).
set -eu
cd "$(dirname "$0")"

USES="${1:-1}"
DAYS="${2:-7}"
HS="${KIMBO_HOMESERVER:-http://127.0.0.1:8008}"
[ -f .env ] && . ./.env
SITE="${KIMBO_SITE:-https://${DOMAIN:-localhost}}"

# The test script passes the account in; otherwise ask.
ADMIN="${KIMBO_ADMIN:-}"
PASS="${KIMBO_PASS:-}"
if [ -z "$ADMIN" ]; then
  printf 'Admin user: '
  read -r ADMIN
  printf 'Password: '
  stty -echo 2>/dev/null || true
  read -r PASS
  stty echo 2>/dev/null || true
  echo
fi

field() { sed -n "s/.*\"$1\":\"\([^\"]*\)\".*/\1/p"; }
json() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }

LOGIN=$(curl -fsS -X POST "$HS/_matrix/client/v3/login" -H 'Content-Type: application/json' \
  -d "{\"type\":\"m.login.password\",\"identifier\":{\"type\":\"m.id.user\",\"user\":\"$(json "$ADMIN")\"},\"password\":\"$(json "$PASS")\"}") \
  || { echo "Login failed." >&2; exit 1; }
TOKEN=$(printf '%s' "$LOGIN" | field access_token)

EXPIRY=$(( ($(date +%s) + DAYS * 86400) * 1000 ))
RESULT=$(curl -fsS -X POST "$HS/_synapse/admin/v1/registration_tokens/new" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d "{\"uses_allowed\":$USES,\"expiry_time\":$EXPIRY,\"length\":20}") \
  || { echo "Could not create an invitation. Is this account an admin?" >&2; }
curl -fsS -X POST "$HS/_matrix/client/v3/logout" -H "Authorization: Bearer $TOKEN" >/dev/null || true

CODE=$(printf '%s' "${RESULT:-}" | field token)
[ -n "$CODE" ] || exit 1
echo
echo "Invitation ($USES sign-up(s), valid $DAYS days):"
echo "  $SITE/?einladung=$CODE"
