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

# O tsx watch fica de pé mesmo depois que a API ou o worker caem (espera uma mudança de arquivo
# para tentar de novo), então pid vivo não basta: a API e o front precisam responder, e o
# worker não pode ter um erro no log depois da última mensagem de início.
http_state() { # <pid> <url> <log>
  if ! owned_pid "$1"; then echo "parado"
  elif node "$HELPERS" wait-http "$2" 2; then echo "rodando (pid $1)"
  else echo "não responde (pid $1). Veja $3"
  fi
}
last_line() { grep -n -e "$1" "$2" 2>/dev/null | tail -1 | cut -d: -f1; }
worker_state() {
  local log="$LOG_DIR/worker.log" up down
  owned_pid "$WORKER_PID" || { echo "parado"; return; }
  up=$(last_line 'worker de triagem rodando' "$log")
  down=$(last_line '^Node.js v' "$log")
  if [ -n "$down" ] && [ "${up:-0}" -lt "$down" ]; then echo "caiu (pid $WORKER_PID). Veja $log"; else echo "rodando (pid $WORKER_PID)"; fi
}
db_state=$(compose ps --status running -q db 2>/dev/null | grep -q . && echo rodando || echo parado)
cat <<INFO
Cópia $SLUG ($ROOT)
  Front:   http://localhost:$WEB_PORT   $(http_state "$WEB_PID" "http://localhost:$WEB_PORT/" "$LOG_DIR/web.log")
  API:     http://localhost:$API_PORT   $(http_state "$API_PID" "http://localhost:$API_PORT/api/health" "$LOG_DIR/api.log")
  Worker:  $(worker_state)
  Banco:   postgresql://balcao:balcao@localhost:$DB_PORT/$DB_NAME   $db_state
  Anexos:  $UPLOAD_DIR
  Logs:    $LOG_DIR/
INFO
