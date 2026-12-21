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
mkdir -p "$LOG_DIR"
info "Derrubando a cópia $SLUG ($ROOT)"
take_lock "$COPY_LOCK" "a subida desta cópia"
load_state
stop_app_processes
save_state

db_down=0
if docker info >/dev/null 2>&1; then
  volume_flag=''
  [ "$purge" -eq 0 ] || volume_flag=-v
  if compose down $volume_flag --remove-orphans >"$LOG_DIR/compose-down.log" 2>&1; then
    db_down=1
    info "Postgres desta cópia removido (projeto Docker $COMPOSE_PROJECT)"
  else
    warn "docker compose down falhou para $COMPOSE_PROJECT. Veja $LOG_DIR/compose-down.log"
  fi
else
  warn "Docker não está respondendo: o container $COMPOSE_PROJECT-db-1 não foi verificado."
fi

if [ "$purge" -eq 1 ]; then
  rm -rf "$UPLOAD_DIR" "$LOG_DIR" "$STATE_FILE"
  if [ "$db_down" -eq 1 ]; then
    info "Volume do banco, anexos e logs apagados"
  else
    warn "anexos e logs apagados, mas o volume do banco ficou: rode de novo com o Docker no ar"
  fi
fi
info "Cópia $SLUG derrubada"
