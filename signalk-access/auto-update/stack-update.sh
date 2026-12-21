#!/bin/bash
# Nightly self-update of the Docker stack on the Freebox VM (briand-docker).
# Images use floating tags (traefik:v3, authelia/authelia:4, nginx:stable-alpine-slim,
# eclipse-mosquitto:2.1-alpine): pulling and recreating brings every patch and minor release.
# SignalK stays pinned on purpose (plugins and signalk-tides run patched local versions).
# Installed as /usr/local/sbin/stack-update, run by stack-update.timer as the stack owner.
set -euo pipefail
STACK=${STACK:-/home/matthieu/signalk-briand}
cd "$STACK"

echo "pull images"
docker compose pull --quiet --ignore-buildable
echo "rebuild local images on fresh base images"
docker compose build --pull --quiet
echo "recreate changed containers"
docker compose up -d --remove-orphans --quiet-pull
docker image prune -f >/dev/null

# Health check: Traefik must answer and the auth gate must work (LAN request, no session → 302).
sleep 20
code=$(curl -s -o /dev/null -w '%{http_code}' --resolve family.leslaborie.org:443:127.0.0.1 \
  https://family.leslaborie.org/portail/ || true)
echo "portal without session: HTTP $code (expected 302)"
docker compose ps --format '{{.Name}} {{.Image}} {{.Status}}'
[ "$code" = "302" ]
