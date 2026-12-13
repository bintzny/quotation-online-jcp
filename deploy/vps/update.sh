#!/bin/sh
# Install or update the system (docs/deploy.md). Run on the VPS as root, outside working hours:
#   cd /opt/quotation/deploy/vps && sh update.sh
# Order: back up (if already running) → fetch code → build image → migrate database → restart.
set -eu
cd "$(dirname "$0")"
[ -f .env ] || { echo "missing .env: cp env.template .env and fill it in"; exit 1; }

if docker compose ps --status running --services 2>/dev/null | grep -qx db; then
  echo "== backup before updating"
  sh ./backup.sh
fi

echo "== fetch code"
git -C ../.. pull --ff-only

echo "== build image (several minutes)"
docker compose build web

echo "== migrate database"
docker compose up -d db
docker compose run --rm migrate

echo "== start / restart"
docker compose up -d --remove-orphans
docker image prune -f >/dev/null

echo "== waiting for the health check"
for i in $(seq 1 30); do
  state=$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q web)" 2>/dev/null || echo starting)
  [ "$state" = "healthy" ] && { echo "web is healthy"; docker compose ps; exit 0; }
  sleep 5
done
echo "web did not become healthy: docker compose logs --tail 100 web"
exit 1
