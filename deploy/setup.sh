#!/usr/bin/env bash
# First installation and every update on the server:  bash deploy/setup.sh pims.example.com
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  domain="${1:-}"
  if ! [[ "$domain" =~ ^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$ ]]; then echo "Use: bash deploy/setup.sh your-domain.com   (without https://)"; exit 1; fi
  umask 077
  printf 'DOMAIN=%s\nSESSION_SECRET=%s\n' "$domain" "$(od -An -tx1 -N32 /dev/urandom | tr -d ' \n')" > .env
fi
if ! command -v docker >/dev/null; then curl -fsSL https://get.docker.com | sh; fi

docker compose build
if docker compose ps --status running --services | grep -qx app; then
  echo "Backup before the update..."
  docker compose exec -T app npm run backup
fi
docker compose up -d --wait mongo
docker compose run --rm -T app npm run migrate
docker compose up -d --remove-orphans

echo
echo "The app is at https://$(sed -n 's/^DOMAIN=//p' .env)"
echo "First time only, make the administrator:"
echo '  docker compose exec app node server/dist/createAdmin.js admin "Office Admin"'
