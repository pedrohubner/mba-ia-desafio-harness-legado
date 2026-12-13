#!/usr/bin/env bash
# Derruba ESTA cópia do Balcão: encerra a API, o worker e o front que o up.sh dela iniciou e
# remove o container do Postgres dela. Outras cópias (outras worktrees) não são tocadas.
# Os dados do banco ficam no volume e os anexos em .balcao/uploads, para a próxima subida.
#
# Uso: ./scripts/down.sh            mantém dados do banco e anexos
#      ./scripts/down.sh --limpar   apaga também o volume do banco, os anexos e os logs
set -euo pipefail
. "$(dirname "$0")/lib/common.sh"

purge=0
case "${1:-}" in
  --limpar) purge=1 ;;
  '') ;;
  *) die "opção desconhecida: $1 (use --limpar ou nada)" ;;
esac

require_node
load_state
info "Derrubando a cópia $SLUG ($ROOT)"
stop_app_processes
save_state

if docker info >/dev/null 2>&1; then
  if [ "$purge" -eq 1 ]; then
    compose down -v --remove-orphans >/dev/null 2>&1 || warn "docker compose down falhou para $COMPOSE_PROJECT"
  else
    compose down --remove-orphans >/dev/null 2>&1 || warn "docker compose down falhou para $COMPOSE_PROJECT"
  fi
  info "Postgres desta cópia removido (projeto Docker $COMPOSE_PROJECT)"
else
  warn "Docker não está respondendo: o container $COMPOSE_PROJECT-db-1 não foi verificado."
fi

if [ "$purge" -eq 1 ]; then
  rm -rf "$UPLOAD_DIR" "$LOG_DIR" "$STATE_FILE"
  info "Volume do banco, anexos e logs apagados"
fi
info "Cópia $SLUG derrubada"
