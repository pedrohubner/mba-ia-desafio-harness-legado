#!/usr/bin/env bash
# Sobe ESTA cópia do Balcão inteira: dependências, hook do Git, Postgres próprio, migrations,
# seed, API, worker de triagem e front, cada um numa porta livre. Pode rodar de novo sem
# derrubar antes: reaproveita as portas, reinicia os processos e não duplica a seed.
#
# Uso: ./scripts/up.sh          Derrubar: ./scripts/down.sh
set -euo pipefail
. "$(dirname "$0")/lib/common.sh"

[ $# -eq 0 ] || die "o up.sh não recebe opções (recebeu: $*)"
require_node
require_docker
mkdir -p "$STATE_DIR" "$LOG_DIR" "$UPLOAD_DIR"

info "Cópia $SLUG em $ROOT"
take_lock "$COPY_LOCK" "outra subida ou derrubada desta cópia"
load_state

# 1. Processos de uma subida anterior desta cópia: reinicia do zero.
stop_app_processes
save_state

# 2. Dependências, só quando o package-lock.json mudou. npm ci respeita o lockfile como está.
install_deps() {
  local pkg=$1 marker="$ROOT/$1/node_modules/.balcao-lock" sum
  sum=$(node "$HELPERS" hash-file "$ROOT/$pkg/package-lock.json")
  if [ -f "$marker" ] && [ "$(cat "$marker")" = "$sum" ]; then
    return 0
  fi
  info "Instalando dependências de $pkg/ (npm ci)"
  if ! (cd "$ROOT/$pkg" && npm ci --no-audit --no-fund --loglevel=error >"$LOG_DIR/npm-$pkg.log" 2>&1); then
    grep -m 5 'npm error' "$LOG_DIR/npm-$pkg.log" >&2 || true
    die "npm ci falhou em $pkg/. Veja $LOG_DIR/npm-$pkg.log"
  fi
  echo "$sum" >"$marker"
}
install_deps api
install_deps web
(cd "$ROOT/api" && ./node_modules/.bin/prisma generate >"$LOG_DIR/prisma-generate.log" 2>&1) ||
  die "prisma generate falhou. Veja $LOG_DIR/prisma-generate.log"

# 3. Hook de pre-commit (gates de tipo, lint e o resto) ativo neste repositório.
# Só grava quando muda: o .git/config é travado pelo Git a cada escrita.
if git -C "$ROOT" rev-parse --is-inside-work-tree >/dev/null 2>&1 &&
  [ "$(git -C "$ROOT" config core.hooksPath || true)" != .githooks ]; then
  git -C "$ROOT" config core.hooksPath .githooks
fi

# Trava global da escolha das portas até os processos estarem de pé, para duas cópias subindo
# ao mesmo tempo não pegarem a mesma porta. Fica depois do npm ci, que pode demorar.
take_lock "$GLOBAL_LOCK" "a subida de outra cópia do Balcão"

# 4. Portas. O banco reaproveita a porta do container desta cópia se ele já estiver de pé.
running_db_port=$(compose port db 5432 2>/dev/null | tail -1 | sed -E 's/.*:([0-9]+)$/\1/' || true)
if [ -n "$running_db_port" ]; then
  DB_PORT=$running_db_port
else
  DB_PORT=$(node "$HELPERS" port-pick "$DB_PORT" 5432 100) || die "sem porta livre para o Postgres"
fi
API_PORT=$(node "$HELPERS" port-pick "$API_PORT" 4000 100 "$DB_PORT") || die "sem porta livre para a API"
WEB_PORT=$(node "$HELPERS" port-pick "$WEB_PORT" 5173 100 "$DB_PORT" "$API_PORT") || die "sem porta livre para o front"
save_state

DATABASE_URL="postgresql://balcao:balcao@localhost:$DB_PORT/$DB_NAME"
API_URL="http://localhost:$API_PORT"
WEB_URL="http://localhost:$WEB_PORT"
# Exportadas porque o Prisma e o --env-file do Node dão preferência ao que já está no ambiente:
# um PORT ou DATABASE_URL esquecido no shell não pode desviar esta cópia.
export DATABASE_URL PORT=$API_PORT CORS_ORIGIN=$WEB_URL UPLOAD_DIR VITE_API_URL=$API_URL

# 5. Configuração desta cópia. O api/.env nasce do .env.example; as chaves abaixo são desta
# cópia e são regravadas a cada subida. As demais (AI_MODE, OPENAI_API_KEY...) ficam como estão.
[ -f "$ROOT/api/.env" ] || cp "$ROOT/api/.env.example" "$ROOT/api/.env"
node "$HELPERS" env-set "$ROOT/api/.env" \
  "DATABASE_URL=$DATABASE_URL" \
  "DATABASE_URL_TEST=postgresql://balcao:balcao@localhost:$DB_PORT/balcao_test" \
  "PORT=$API_PORT" \
  "CORS_ORIGIN=$WEB_URL" \
  "UPLOAD_DIR=$UPLOAD_DIR"
node "$HELPERS" env-set "$ROOT/web/.env.local" "VITE_API_URL=$API_URL"

# 6. Postgres desta cópia, migrations e seed (idempotente).
# step_failed <mensagem> <log>: mostra o fim do log na tela antes de sair.
step_failed() {
  warn "$1"
  grep -v '^[[:space:]]*$' "$2" | tail -n 15 | sed 's/^/  | /' >&2 || true
  die "$1. Log completo: $2"
}
info "Subindo o Postgres ($COMPOSE_PROJECT, porta $DB_PORT)"
BALCAO_DB_PORT=$DB_PORT BALCAO_DB_NAME=$DB_NAME compose up -d --wait >"$LOG_DIR/compose.log" 2>&1 ||
  step_failed "o Postgres não subiu" "$LOG_DIR/compose.log"
info "Aplicando migrations e seed"
if ! (cd "$ROOT/api" && ./node_modules/.bin/prisma migrate deploy >"$LOG_DIR/migrate.log" 2>&1); then
  # Migration que falha no meio fica marcada no banco (P3018), e as próximas subidas param em P3009.
  grep -qE 'P3009|P3018' "$LOG_DIR/migrate.log" &&
    warn "uma migration falhou no meio e ficou marcada no banco desta cópia. Corrija-a e recrie o banco com ./scripts/down.sh --limpar (apaga os dados desta cópia) antes de subir de novo."
  step_failed "as migrations falharam" "$LOG_DIR/migrate.log"
fi
(cd "$ROOT/api" && ./node_modules/.bin/tsx --env-file=.env prisma/seed.ts >"$LOG_DIR/seed.log" 2>&1) ||
  step_failed "a seed falhou" "$LOG_DIR/seed.log"

# 7. API, worker e front, cada um no seu grupo de processos (o down.sh encerra o grupo).
start() {
  local name=$1 cwd=$2 cmd
  shift 2
  cmd=$(node -e 'console.log(JSON.stringify(process.argv.slice(1)))' -- "$@")
  : >"$LOG_DIR/$name.log"
  BALCAO_SPAWN=$cmd node "$HELPERS" spawn "$LOG_DIR/$name.log" "$cwd"
}
# Cada pid vai para o state.env assim que existe, para o down.sh achar mesmo após um Ctrl-C.
info "Subindo API, worker e front"
API_PID=$(start api "$ROOT/api" "$ROOT/api/node_modules/.bin/tsx" watch --env-file=.env "$ROOT/api/src/main.ts") ||
  die "a API não iniciou. Veja $LOG_DIR/api.log"
save_state
WORKER_PID=$(start worker "$ROOT/api" "$ROOT/api/node_modules/.bin/tsx" watch --env-file=.env "$ROOT/api/src/jobs/triage-worker.ts") ||
  die "o worker não iniciou. Veja $LOG_DIR/worker.log"
save_state
WEB_PID=$(start web "$ROOT/web" "$ROOT/web/node_modules/.bin/vite" --port "$WEB_PORT" --strictPort) ||
  die "o front não iniciou. Veja $LOG_DIR/web.log"
save_state

fail_with_log() {
  warn "$1"
  { grep -m 1 -E '[A-Za-z]*Error:' "$LOG_DIR/$2.log" && echo '  (...)' && tail -n 15 "$LOG_DIR/$2.log"; } >&2 ||
    tail -n 20 "$LOG_DIR/$2.log" >&2 || true
  die "subida incompleta. Logs em $LOG_DIR/ (derrube com ./scripts/down.sh)"
}
# Erro não tratado num processo Node termina o log com "Node.js vXX". O tsx watch continua de pé
# esperando mudança de arquivo, então o pid vivo não basta para saber se o processo subiu.
crashed() { grep -q '^Node.js v' "$LOG_DIR/$1.log" 2>/dev/null; }
# wait_ready <nome> <pid> <url>: até 90 s pela URL, desistindo antes se o processo caiu.
wait_ready() {
  for _ in $(seq 1 45); do
    node "$HELPERS" wait-http "$3" 2 && return 0
    if crashed "$1" || ! owned_pid "$2"; then return 1; fi
  done
  return 1
}
wait_ready api "$API_PID" "$API_URL/api/health" || fail_with_log "a API não respondeu em $API_URL/api/health" api
wait_ready web "$WEB_PID" "$WEB_URL/" || fail_with_log "o front não respondeu em $WEB_URL" web
for _ in $(seq 1 180); do # até 90 s, como a API e o front
  if grep -q 'worker de triagem rodando' "$LOG_DIR/worker.log" 2>/dev/null || crashed worker; then break; fi
  sleep 0.5
done
sleep 1 # um erro logo depois da mensagem de início também conta como worker fora do ar
owned_pid "$WORKER_PID" && grep -q 'worker de triagem rodando' "$LOG_DIR/worker.log" && ! crashed worker ||
  fail_with_log "o worker não subiu" worker

cat <<EOF

Balcão no ar (cópia $SLUG)
  Front:   $WEB_URL
  API:     $API_URL   (saúde: $API_URL/api/health)
  Banco:   $DATABASE_URL
           container do projeto Docker $COMPOSE_PROJECT
  Anexos:  $UPLOAD_DIR
  Worker:  pid $WORKER_PID, triagem com IA $(grep -E '^AI_MODE=' "$ROOT/api/.env" | cut -d= -f2 | grep . || echo fake)
  Logs:    $LOG_DIR/
  Contas:  admin@balcao.dev / Admin@123, agente@balcao.dev / Agente@123, cliente@balcao.dev / Cliente@123

  Caixa-preta contra esta cópia: ./scripts/blackbox.sh    Derrubar: ./scripts/down.sh
EOF
