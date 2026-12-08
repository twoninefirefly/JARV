#!/bin/sh
# First-time server setup. Run once, from the deploy/ folder:  ./setup.sh chat.example.com
set -eu
cd "$(dirname "$0")"

DOMAIN="${1:?usage: ./setup.sh your.domain}"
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

docker compose up -d
echo
echo "Server is starting. Next:"
echo "  1. Create your admin account (pick a long password):"
echo "     docker compose exec synapse register_new_matrix_user -c /data/homeserver.yaml -a http://localhost:8008"
echo "  2. Create invitation links:  ./invite.sh"
echo "  3. For calls, open these ports in the firewall: 3478 (UDP and TCP) and 49160-49200 (UDP)."
