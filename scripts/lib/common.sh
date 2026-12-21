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
  local err
  if ! err=$(docker info 2>&1 >/dev/null); then
    err=$(printf '%s\n' "$err" | grep -m 1 -iE 'denied|failed|cannot|error' || true)
    case "$err" in
      *[Pp]ermission\ denied*)
        die "sem permissão para usar o Docker: $err
  No Linux, ponha seu usuário no grupo docker (sudo usermod -aG docker \$USER), abra uma sessão nova e rode de novo." ;;
      *) die "O Docker não está respondendo. Abra o Docker Desktop (ou inicie o serviço) e rode de novo.${err:+
  $err}" ;;
    esac
  fi
  docker compose version >/dev/null 2>&1 || die "O plugin 'docker compose' (v2) não está instalado."
}

copy_slug() {
  local base hash=''
  base=$(basename "$ROOT" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9]+/-/g; s/^-+//; s/-+$//' | cut -c1-20)
  # Sem Node o slug sai incompleto, mas todo script que usa o slug chama require_node antes.
  if command -v node >/dev/null 2>&1; then hash=$(node "$HELPERS" hash "$ROOT"); fi
  printf '%s-%s' "${base:-copia}" "$hash"
}

SLUG=$(copy_slug)
COMPOSE_PROJECT="balcao-$SLUG"
DB_NAME="balcao_$(printf '%s' "$SLUG" | tr '-' '_')"

# Travas. A da cópia serializa up.sh e down.sh desta cópia (dois ao mesmo tempo disputavam o
# npm ci, o .git/config e os pids). A global serializa a escolha de portas entre cópias.
COPY_LOCK="$STATE_DIR/lock"
GLOBAL_LOCK="${TMPDIR:-/tmp}/balcao-up.lock"

# take_lock <pasta> <quem segura>: trava por mkdir, atômico em qualquer sistema. Espera até
# 5 minutos. Trava de processo morto, ou sem pid registrado depois de 5 s, é abandonada e removida.
take_lock() {
  local lock=$1 who=$2 holder unregistered=0 told=0
  mkdir -p "$(dirname "$lock")"
  trap release_locks EXIT
  for _ in $(seq 1 600); do
    if mkdir "$lock" 2>/dev/null; then
      echo $$ >"$lock/pid"
      return 0
    fi
    holder=$(cat "$lock/pid" 2>/dev/null || true)
    if [ -n "$holder" ] && ! kill -0 "$holder" 2>/dev/null; then
      rm -rf "$lock"
      continue
    fi
    if [ -z "$holder" ]; then
      unregistered=$((unregistered + 1))
      if [ "$unregistered" -ge 10 ]; then
        rm -rf "$lock"
        unregistered=0
        continue
      fi
    elif [ "$told" -eq 0 ]; then
      info "Esperando $who terminar (pid $holder)"
      told=1
    fi
    sleep 0.5
  done
  die "$who segue em andamento há 5 minutos ($lock). Se não houver nenhuma, apague essa pasta e rode de novo."
}

# Solta só as travas deste processo (roda no EXIT, inclusive em Ctrl-C).
release_locks() {
  local lock
  for lock in "$COPY_LOCK" "$GLOBAL_LOCK"; do
    if [ "$(cat "$lock/pid" 2>/dev/null)" = "$$" ]; then rm -rf "$lock"; fi
  done
  return 0
}

compose() {
  docker compose -p "$COMPOSE_PROJECT" -f "$COMPOSE_FILE" "$@"
}

load_state() {
  API_PORT='' WEB_PORT='' DB_PORT='' API_PID='' WORKER_PID='' WEB_PID=''
  # Lido linha a linha em vez de executado com ".": o UPLOAD_DIR leva o caminho da cópia, que
  # pode ter espaço. Só as portas e os pids vêm do arquivo; o resto sai do caminho da cópia.
  local key value
  [ -f "$STATE_FILE" ] || return 0
  while IFS='=' read -r key value; do
    case "$value" in '' | *[!0-9]*) continue ;; esac
    case "$key" in
      DB_PORT | API_PORT | WEB_PORT | API_PID | WORKER_PID | WEB_PID) printf -v "$key" '%s' "$value" ;;
    esac
  done <"$STATE_FILE"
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

# Só considera "nosso" um pid vivo cuja linha de comando cita api/ ou web/ desta cópia: protege
# contra pid reaproveitado pelo sistema e contra encerrar processos de outra cópia (inclusive de
# uma worktree criada dentro desta pasta).
owned_pid() {
  local pid=$1
  [ -n "$pid" ] || return 1
  kill -0 "$pid" 2>/dev/null || return 1
  process_cmdline "$pid" | grep -qF -e "$ROOT/api/" -e "$ROOT/web/"
}

# "pid linha-de-comando" de cada processo que o up.sh desta cópia iniciou (API, worker e front),
# achados pela linha de comando. Pega também os que ficaram fora do state.env: Ctrl-C entre
# iniciar um processo e gravar o pid, ou .balcao/ apagada com a cópia no ar.
started_pids() {
  local pid args
  list_processes | while read -r pid args; do
    case "$args" in
      *"$ROOT/api/node_modules/.bin/tsx watch --env-file=.env $ROOT/api/src/"* | *"$ROOT/web/node_modules/.bin/vite --port "*) echo "$pid" ;;
    esac
  done
}

# Um processo por linha, "pid linha-de-comando", só dos que citam esta cópia. No Linux vem de /proc
# (ver process_cmdline); o grep filtra antes, para não abrir um processo por pid da máquina.
list_processes() {
  local file pid
  if [ -r /proc/self/cmdline ]; then
    grep -lF -e "$ROOT/api/node_modules/.bin/tsx" -e "$ROOT/web/node_modules/.bin/vite" /proc/[0-9]*/cmdline 2>/dev/null |
      while read -r file; do
        pid=${file#/proc/}
        pid=${pid%/cmdline}
        # O processo pode sumir entre o grep e a leitura; as chaves calam também o erro do "<".
        printf '%s %s\n' "$pid" "$({ tr '\0' ' ' <"$file"; } 2>/dev/null)"
      done || true
  else
    LC_ALL=en_US.UTF-8 ps -axww -o pid=,args= 2>/dev/null | grep -F "$ROOT/" || true
  fi
}

# Linha de comando de um pid. No Linux vem de /proc (o ps do busybox, em imagens mínimas, não
# aceita -p nem o campo command); no macOS, do ps com o campo args, que procps e BSD aceitam.
# No macOS o ps troca letras acentuadas por sequências como "M-CM-3" quando o locale não é UTF-8
# (o padrão num shell não interativo), e uma cópia numa pasta "cópia" não se reconheceria.
process_cmdline() {
  if [ -r "/proc/$1/cmdline" ]; then
    { tr '\0' ' ' <"/proc/$1/cmdline"; } 2>/dev/null
  else
    LC_ALL=en_US.UTF-8 ps -o args= -p "$1" 2>/dev/null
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
  local pid
  stop_pid "$WEB_PID" "front"
  stop_pid "$WORKER_PID" "worker"
  stop_pid "$API_PID" "API"
  for pid in $(started_pids); do stop_pid "$pid" "processo desta cópia fora do state.env"; done
  API_PID='' WORKER_PID='' WEB_PID=''
}
