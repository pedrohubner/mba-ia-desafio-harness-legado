# Funções e variáveis comuns de scripts/up.sh, down.sh, status.sh e blackbox.sh.
# Cada cópia (clone ou worktree) é identificada pelo caminho absoluto da sua raiz: dele saem o
# nome do projeto no Docker, o nome do banco e a pasta .balcao/ com portas, pids, logs e anexos.

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)
HELPERS="$ROOT/scripts/lib/helpers.mjs"
STATE_DIR="$ROOT/.balcao"
STATE_FILE="$STATE_DIR/state.env"
LOG_DIR="$STATE_DIR/logs"
UPLOAD_DIR="$STATE_DIR/uploads"
COMPOSE_FILE="$ROOT/docker-compose.yml"

info() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33maviso:\033[0m %s\n' "$*" >&2; }
die() {
  printf '\033[1;31merro:\033[0m %s\n' "$*" >&2
  exit 1
}

require_node() {
  command -v node >/dev/null 2>&1 || die "Node.js não encontrado. Instale o Node.js 22 (LTS) ou superior."
  local major
  major=$(node -p 'process.versions.node.split(".")[0]')
  [ "$major" -ge 22 ] || die "Node.js $major encontrado; o Balcão precisa do 22 ou superior."
}

require_docker() {
  command -v docker >/dev/null 2>&1 || die "Docker não encontrado."
  docker info >/dev/null 2>&1 || die "O Docker não está respondendo. Abra o Docker Desktop (ou inicie o serviço) e rode de novo."
  docker compose version >/dev/null 2>&1 || die "O plugin 'docker compose' (v2) não está instalado."
}

copy_slug() {
  local base hash
  base=$(basename "$ROOT" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9]+/-/g; s/^-+//; s/-+$//' | cut -c1-20)
  hash=$(node "$HELPERS" hash "$ROOT")
  printf '%s-%s' "${base:-copia}" "$hash"
}

SLUG=$(copy_slug)
COMPOSE_PROJECT="balcao-$SLUG"
DB_NAME="balcao_$(printf '%s' "$SLUG" | tr '-' '_')"

compose() {
  docker compose -p "$COMPOSE_PROJECT" -f "$COMPOSE_FILE" "$@"
}

load_state() {
  API_PORT='' WEB_PORT='' DB_PORT='' API_PID='' WORKER_PID='' WEB_PID=''
  # shellcheck disable=SC1090
  [ -f "$STATE_FILE" ] && . "$STATE_FILE"
  return 0
}

save_state() {
  mkdir -p "$STATE_DIR"
  cat >"$STATE_FILE" <<STATE
# Gerado por scripts/up.sh. Estado desta cópia do Balcão; não edite à mão.
SLUG=$SLUG
COMPOSE_PROJECT=$COMPOSE_PROJECT
DB_NAME=$DB_NAME
DB_PORT=$DB_PORT
API_PORT=$API_PORT
WEB_PORT=$WEB_PORT
UPLOAD_DIR=$UPLOAD_DIR
API_PID=$API_PID
WORKER_PID=$WORKER_PID
WEB_PID=$WEB_PID
STATE
}

# Só considera "nosso" um pid vivo cuja linha de comando cita a raiz desta cópia: protege contra
# pid reaproveitado pelo sistema e contra encerrar processos de outra cópia.
owned_pid() {
  local pid=$1
  [ -n "$pid" ] || return 1
  kill -0 "$pid" 2>/dev/null || return 1
  process_cmdline "$pid" | grep -qF "$ROOT/"
}

# Linha de comando de um pid. No Linux vem de /proc (o ps do busybox, em imagens mínimas, não
# aceita -p nem o campo command); no macOS, do ps com o campo args, que procps e BSD aceitam.
process_cmdline() {
  if [ -r "/proc/$1/cmdline" ]; then
    tr '\0' ' ' <"/proc/$1/cmdline"
  else
    ps -o args= -p "$1" 2>/dev/null
  fi
}

stop_pid() {
  local pid=$1 name=$2 i
  owned_pid "$pid" || return 0
  kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
  for i in $(seq 1 50); do
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.1
  done
  if kill -0 "$pid" 2>/dev/null; then
    kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
  fi
  info "$name encerrado (pid $pid)"
}

stop_app_processes() {
  stop_pid "$WEB_PID" "front"
  stop_pid "$WORKER_PID" "worker"
  stop_pid "$API_PID" "API"
  API_PID='' WORKER_PID='' WEB_PID=''
}
