#!/bin/sh
# Kimbo auf dem eigenen Computer testen, ohne Server und ohne Domain.
# Braucht nur Docker Desktop (muss gestartet sein).
#
#   ./test-lokal.sh          starten und Link fürs Handy anzeigen
#   ./test-lokal.sh link     neuen Einladungslink anzeigen
#   ./test-lokal.sh stop     anhalten (Konten und Chats bleiben erhalten)
#   ./test-lokal.sh reset    anhalten und alle Testdaten löschen
set -eu
cd "$(dirname "$0")"

DC="docker compose -f docker-compose.test.yml"
DATA=test-data
HS=http://127.0.0.1:8009

docker info >/dev/null 2>&1 || { echo "Docker läuft nicht. Bitte Docker Desktop öffnen und kurz warten." >&2; exit 1; }

tunnel_url() {
  $DC logs cloudflared 2>/dev/null | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' | tail -n 1
}

invite() {
  URL=$(tunnel_url)
  [ -n "$URL" ] || { echo "Der Tunnel läuft nicht. Erst ./test-lokal.sh starten." >&2; exit 1; }
  KIMBO_ADMIN=admin KIMBO_PASS=$(cat "$DATA/admin-passwort") KIMBO_HOMESERVER=$HS KIMBO_SITE=$URL \
    ./invite.sh 5 1 | sed -n 's/^  \(https:.*\)/\1/p'
}

case "${1:-start}" in
  stop)
    $DC down
    echo "Angehalten. Mit ./test-lokal.sh geht es weiter."
    exit 0 ;;
  reset)
    $DC down
    # The server's files belong to the container's user, so let a container remove them.
    [ -d "$DATA" ] && docker run --rm -v "$PWD/$DATA:/d" caddy:2 sh -c 'rm -rf /d/* /d/.[!.]*' && rmdir "$DATA"
    echo "Alle Testdaten gelöscht."
    exit 0 ;;
  link)
    echo "Einladungslink (5 Anmeldungen, 1 Tag gültig):"
    invite
    exit 0 ;;
  start) ;;
  *) echo "Unbekannter Befehl: $1" >&2; exit 1 ;;
esac

echo "1/4  App bauen …"
if command -v npm >/dev/null 2>&1; then
  (cd .. && npm ci --silent && npm run build --silent >/dev/null)
else
  docker run --rm -v "$PWD/..:/app" -w /app node:22 sh -c 'npm ci --silent && npm run build --silent >/dev/null'
fi

if [ ! -f "$DATA/synapse/homeserver.yaml" ]; then
  echo "2/4  Server zum ersten Mal einrichten …"
  mkdir -p "$DATA/synapse"
  # The name is only used inside this test server; it talks to no other server.
  $DC run --rm -e SYNAPSE_SERVER_NAME=kimbo.test -e SYNAPSE_REPORT_STATS=no synapse generate >/dev/null
  $DC run --rm --user 0 --entrypoint sh synapse -c 'cat >> /data/homeserver.yaml' < kimbo.yaml
  $DC run --rm --user 0 --entrypoint sh synapse -c 'sed -i "s/level: INFO/level: WARNING/" /data/*.log.config'
  # Listen on IPv4 only: inside the container that is all that is needed, and it also works where IPv6 is switched off.
  $DC run --rm --user 0 --entrypoint sh synapse -c 'sed -i "s/^  - port: 8008$/  - port: 8008\n    bind_addresses: [\"0.0.0.0\"]/" /data/homeserver.yaml'
  NEW=1
else
  echo "2/4  Server ist schon eingerichtet."
  NEW=0
fi

echo "3/4  Server und Tunnel starten …"
# A fresh tunnel each time: an old one would still show its dead address in the log.
$DC rm -sf cloudflared >/dev/null 2>&1 || true
$DC up -d
i=0
until curl -fsS "$HS/_matrix/client/versions" >/dev/null 2>&1; do
  i=$((i + 1)); [ $i -lt 60 ] || { echo "Der Server startet nicht. Details: $DC logs synapse" >&2; exit 1; }
  sleep 2
done
if [ "$NEW" = 1 ]; then
  (umask 077; LC_ALL=C tr -dc 'A-Za-z0-9' < /dev/urandom | head -c 32 > "$DATA/admin-passwort")
  $DC exec -T synapse register_new_matrix_user -c /data/homeserver.yaml -u admin -p "$(cat "$DATA/admin-passwort")" -a http://localhost:8008 >/dev/null
fi
i=0
until [ -n "$(tunnel_url)" ]; do
  i=$((i + 1)); [ $i -lt 30 ] || { echo "Der Tunnel kommt nicht zustande. Details: $DC logs cloudflared" >&2; exit 1; }
  sleep 2
done
URL=$(tunnel_url)
# The address exists a moment before it answers.
i=0
until curl -fsS -o /dev/null "$URL/" 2>/dev/null; do
  i=$((i + 1)); [ $i -lt 20 ] || break
  sleep 2
done

echo "4/4  Einladung erzeugen …"
LINK=$(invite)
cat <<TXT

Fertig. Diesen Link auf dem Handy öffnen (iPhone: Safari, Android: Chrome):

  $LINK

Er gilt für 5 Anmeldungen und 1 Tag. Schick ihn dir z. B. per AirDrop oder Notizen.
Danach: Teilen-Symbol -> "Zum Home-Bildschirm".

Auf diesem Computer selbst: http://localhost:8080

Die Adresse gilt, bis du den Computer ausschaltest oder ./test-lokal.sh stop
aufrufst. Beim nächsten Start gibt es eine neue Adresse: Konten und Chats
bleiben, aber die App muss auf dem Handy neu hinzugefügt und neu angemeldet
werden (Wiederherstellungsschlüssel bereithalten).
TXT
