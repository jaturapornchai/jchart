#!/usr/bin/env bash
# Deploy JChart from this PC to the target Linux server (/opt/jchart) via Docker Compose.
# Never overwrites .env on the server. Reads JCHART_DEPLOY_HOST and JCHART_DEPLOY_DIR from .env.local.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -f .env.local ]]; then
  while IFS='=' read -r k v; do
    case "$k" in
      JCHART_DEPLOY_HOST|JCHART_DEPLOY_DIR)
        v="${v%$'\r'}"
        [[ -z "${!k:-}" ]] && export "$k=$v"
        ;;
    esac
  done < .env.local
fi

HOST="${JCHART_DEPLOY_HOST:?Set JCHART_DEPLOY_HOST in .env.local}"
DIR="${JCHART_DEPLOY_DIR:-/opt/jchart}"

tar czf - \
  --exclude=./.git \
  --exclude=./.next \
  --exclude=./node_modules \
  --exclude='./.env*' \
  --exclude=./assets \
  --exclude=./tests \
  . | ssh -o BatchMode=yes "$HOST" "mkdir -p '$DIR' && tar xzf - -C '$DIR' && cd '$DIR' && docker compose up -d --build && docker compose ps --format '{{.Name}} {{.Status}}'"
