#!/bin/sh
# First-time server setup. Run once, from the deploy/ folder:  ./setup.sh chat.example.com
set -eu
cd "$(dirname "$0")"

DOMAIN="${1:?usage: ./setup.sh your.domain}"
# Used only as a contact address for the browser makers' notification services,
# as they require. Defaults to a plain address on your own domain.
PUSH_EMAIL="${2:-postmaster@$DOMAIN}"
if [ -f synapse/homeserver.yaml ]; then
  echo "synapse/homeserver.yaml already exists - nothing to do." >&2
  exit 1
fi
if [ ! -f ../dist/index.html ]; then
  echo "Build the app first:  (cd .. && npm ci && npm run build)" >&2
  exit 1
fi

printf 'DOMAIN=%s\n' "$DOMAIN" > .env
mkdir -p synapse

docker compose run --rm -e SYNAPSE_SERVER_NAME="$DOMAIN" -e SYNAPSE_REPORT_STATS=no synapse generate
# The generated file is owned by the container's user.
docker compose run --rm --user 0 --entrypoint sh synapse -c 'cat >> /data/homeserver.yaml' < kimbo.yaml
# Keep the server's own log quiet: by default it records every request with its IP address.
docker compose run --rm --user 0 --entrypoint sh synapse -c 'sed -i "s/level: INFO/level: WARNING/" /data/*.log.config'
# Listen on IPv4 only: inside the container that is all that is needed, and it also works where IPv6 is switched off.
docker compose run --rm --user 0 --entrypoint sh synapse -c 'sed -i "s/^  - port: 8008$/  - port: 8008\n    bind_addresses: [\"0.0.0.0\"]/" /data/homeserver.yaml'

# Calls: a relay with a password only this server knows.
TURN_SECRET=$(LC_ALL=C tr -dc 'A-Za-z0-9' < /dev/urandom | head -c 48)
(umask 077; sed "s/@DOMAIN@/$DOMAIN/; s/@SECRET@/$TURN_SECRET/" turnserver.conf.template > turnserver.conf)
chmod 644 turnserver.conf
docker compose run --rm --user 0 --entrypoint sh synapse -c 'cat >> /data/homeserver.yaml' <<TURN

turn_uris: ["turn:$DOMAIN:3478?transport=udp", "turn:$DOMAIN:3478?transport=tcp"]
turn_shared_secret: "$TURN_SECRET"
turn_user_lifetime: 1h
turn_allow_guests: false
TURN

# Notifications while the app is closed: a key pair for this server. The private
# half never leaves the machine, the public half is published next to the app.
mkdir -p push
if [ ! -f push/vapid_private_key.pem ]; then
  (umask 077; openssl ecparam -name prime256v1 -genkey -noout -out push/vapid_private_key.pem)
  chmod 644 push/vapid_private_key.pem
fi
APP_KEY=$(openssl ec -in push/vapid_private_key.pem -pubout -outform DER 2>/dev/null | tail -c 65 | base64 | tr -d '\n' | tr '+/' '-_' | tr -d '=')
# The gateway address is used only by the chat server, from inside the machine.
printf '{"key":"%s","gateway":"http://sygnal:5000/_matrix/push/v1/notify"}\n' "$APP_KEY" > push/push.json
sed "s/@EMAIL@/$PUSH_EMAIL/" sygnal.yaml > sygnal.yaml.tmp && mv sygnal.yaml.tmp sygnal.yaml

docker compose up -d
echo
echo "Server is starting. Next:"
echo "  1. Create your admin account (pick a long password):"
echo "     docker compose exec synapse register_new_matrix_user -c /data/homeserver.yaml -a http://localhost:8008"
echo "  2. Create invitation links:  ./invite.sh"
echo "  3. For calls, open these ports in the firewall: 3478 (UDP and TCP) and 49160-49200 (UDP)."
echo "  4. Notifications while the app is closed are ready. Each person turns them"
echo "     on themselves under Einstellungen > Mitteilungen."
