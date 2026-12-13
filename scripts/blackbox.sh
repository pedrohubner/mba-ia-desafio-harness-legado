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
rc=0
(cd "$ROOT/blackbox" && API_URL="$api_url" npm test -- "$@") || rc=$?

# A suíte grava no banco desta cópia. Avisa para ninguém estranhar a listagem depois.
load_state
total=$(docker exec "$(compose ps -q db)" psql -U balcao -d "$DB_NAME" -tAc 'select count(*) from "Ticket"' 2>/dev/null || echo '?')
warn "o banco desta cópia agora tem $total chamados (a seed tem 3). Para voltar só à seed: ./scripts/down.sh --limpar && ./scripts/up.sh"
exit "$rc"
