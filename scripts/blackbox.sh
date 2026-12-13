#!/usr/bin/env bash
# Roda a suíte caixa-preta (blackbox/) contra a API DESTA cópia, que precisa estar no ar.
# Uso: ./scripts/blackbox.sh [argumentos extras do vitest]
set -euo pipefail
. "$(dirname "$0")/lib/common.sh"

require_node
api_url=$("$ROOT/scripts/status.sh" --api-url)
node "$HELPERS" wait-http "$api_url/api/health" 5 || die "a API desta cópia não responde em $api_url. Rode ./scripts/up.sh"
if [ ! -d "$ROOT/blackbox/node_modules" ]; then
  (cd "$ROOT/blackbox" && npm ci --no-audit --no-fund --loglevel=error)
fi
info "Caixa-preta contra $api_url"
cd "$ROOT/blackbox" && API_URL="$api_url" npm test -- "$@"
