#!/usr/bin/env bash
# Mostra os endereços e o estado dos processos DESTA cópia do Balcão.
# Uso: ./scripts/status.sh           resumo legível
#      ./scripts/status.sh --api-url só a URL da API (para scripts: API_URL=$(./scripts/status.sh --api-url))
set -euo pipefail
. "$(dirname "$0")/lib/common.sh"

require_node
load_state
[ -n "$API_PORT" ] || die "esta cópia ainda não subiu. Rode ./scripts/up.sh"
if [ "${1:-}" = "--api-url" ]; then
  echo "http://localhost:$API_PORT"
  exit 0
fi

state() { owned_pid "$1" && echo "rodando (pid $1)" || echo "parado"; }
db_state=$(compose ps --status running -q db 2>/dev/null | grep -q . && echo rodando || echo parado)
cat <<INFO
Cópia $SLUG ($ROOT)
  Front:   http://localhost:$WEB_PORT   $(state "$WEB_PID")
  API:     http://localhost:$API_PORT   $(state "$API_PID")
  Worker:  $(state "$WORKER_PID")
  Banco:   postgresql://balcao:balcao@localhost:$DB_PORT/$DB_NAME   $db_state
  Anexos:  $UPLOAD_DIR
  Logs:    $LOG_DIR/
INFO
