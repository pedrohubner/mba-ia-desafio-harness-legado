#!/usr/bin/env bash
# Cenários de erro do up.sh e do down.sh numa cópia DESCARTÁVEL (quebra arquivos da API de
# propósito e apaga node_modules no fim). Cada cenário imprime [ok] ou [FALHOU].
# Uso: bash scripts/lib/cenarios-de-erro.sh <pasta-de-um-clone-descartável>
# Quem chama: scripts/verificar-erros.sh (clone local) e scripts/verificar-linux.sh --erros.
set -uo pipefail
COPIA=$(cd "${1:?informe a pasta do clone descartável}" && pwd -P)
cd "$COPIA" || exit 1
# shellcheck source=common.sh
. "$COPIA/scripts/lib/common.sh"
TMP=$(mktemp -d "${TMPDIR:-/tmp}/balcao-erros.XXXXXX")
trap 'rm -rf "$TMP"' EXIT
falhas=0

passo() { # <nome> <0 se passou> [detalhe]
  if [ "$2" -eq 0 ]; then echo "[ok]     $1"; else echo "[FALHOU] $1${3:+: $3}"; falhas=$((falhas + 1)); fi
}
roda() { # <arquivo de saída> <comando...>: roda e guarda saída e código em $rc
  local out=$1
  shift
  "$@" >"$out" 2>&1
  rc=$?
}
tem() { grep -q -- "$1" "$2"; }
# Processos (fora este script e os grep) cuja linha de comando cita api/ ou web/ desta cópia.
processos() {
  if [ -r /proc/self/cmdline ]; then
    local f
    for f in /proc/[0-9]*/cmdline; do
      tr '\0' ' ' <"$f" 2>/dev/null | grep -F -e "$COPIA/api/" -e "$COPIA/web/" | grep -v -e '^grep' -e cenarios-de-erro
    done
  else
    ps -axww -o args= | grep -F -e "$COPIA/api/" -e "$COPIA/web/" | grep -v -e '^grep' -e cenarios-de-erro
  fi
  return 0
}
lideres() { started_pids | wc -l | tr -d ' '; }
sem_travas() { [ ! -d "$COPY_LOCK" ] && { [ ! -d "$GLOBAL_LOCK" ] || [ "$(cat "$GLOBAL_LOCK/pid" 2>/dev/null)" != "$1" ]; }; }

# 1. Opções desconhecidas.
roda "$TMP/1" ./scripts/up.sh --xpto
[ "$rc" -ne 0 ] && tem 'não recebe opções' "$TMP/1"
passo '1. up.sh recusa opção desconhecida' $? "rc=$rc"
roda "$TMP/1b" ./scripts/down.sh --xpto
[ "$rc" -ne 0 ] && tem 'opção desconhecida' "$TMP/1b"
passo '1. down.sh recusa opção desconhecida' $? "rc=$rc"

# 2. Sem Node no PATH: PATH só com links para os executáveis de sempre, menos o node.
mkdir -p "$TMP/sem-node"
IFS=: read -r -a dirs <<<"$PATH"
for d in "${dirs[@]}"; do
  for f in "$d"/*; do
    n=${f##*/}
    [ "$n" = node ] || [ -e "$TMP/sem-node/$n" ] || ln -s "$f" "$TMP/sem-node/$n" 2>/dev/null
  done
done
roda "$TMP/2" env PATH="$TMP/sem-node" bash ./scripts/up.sh
[ "$rc" -ne 0 ] && tem 'Node.js não encontrado' "$TMP/2" && ! tem 'command not found' "$TMP/2"
passo '2. up.sh sem Node avisa numa linha só' $? "$(tr '\n' ' ' <"$TMP/2")"

# 3. Docker fora do ar.
roda "$TMP/3" env DOCKER_HOST=unix:///nao/existe ./scripts/up.sh
[ "$rc" -ne 0 ] && tem 'Docker não está respondendo' "$TMP/3"
passo '3. up.sh com Docker fora do ar' $? "rc=$rc"
roda "$TMP/3b" ./scripts/down.sh
[ "$rc" -eq 0 ]
passo '3. down.sh numa cópia que nunca subiu' $? "rc=$rc"
roda "$TMP/3c" env DOCKER_HOST=unix:///nao/existe ./scripts/down.sh --limpar
[ "$rc" -eq 0 ] && tem 'volume do banco ficou' "$TMP/3c"
passo '3. down.sh --limpar com Docker fora não diz que apagou o volume' $? "rc=$rc"

# 4. Subida normal (base dos próximos cenários).
roda "$TMP/4" ./scripts/up.sh
[ "$rc" -eq 0 ] && [ "$(lideres)" -eq 3 ]
passo '4. subida normal' $? "rc=$rc, $(lideres) processos; $(tail -5 "$TMP/4" | tr '\n' ' ')"

# 5. Duas subidas ao mesmo tempo na mesma cópia: a segunda espera a primeira.
./scripts/up.sh >"$TMP/5a" 2>&1 &
p1=$!
./scripts/up.sh >"$TMP/5b" 2>&1 &
p2=$!
wait $p1
r1=$?
wait $p2
r2=$?
load_state
[ "$r1" -eq 0 ] && [ "$r2" -eq 0 ] && [ "$(lideres)" -eq 3 ] && owned_pid "$API_PID" && owned_pid "$WORKER_PID" && owned_pid "$WEB_PID"
passo '5. duas subidas simultâneas na mesma cópia terminam com 3 processos' $? "rc $r1/$r2, $(lideres) processos"

# 6. Ctrl-C logo depois de iniciar a API: o down.sh ainda acha tudo.
set -m
./scripts/up.sh >"$TMP/6" 2>&1 &
up=$!
for _ in $(seq 1 600); do tem 'Subindo API' "$TMP/6" && break; sleep 0.1; done
sleep 0.2
kill -INT -- -"$up" 2>/dev/null
wait "$up"
r=$?
set +m
roda "$TMP/6b" ./scripts/down.sh
sleep 1
resto=$(processos)
[ "$r" -ne 0 ] && [ -z "$resto" ] && sem_travas "$up"
passo '6. Ctrl-C no meio da subida não deixa processo nem trava' $? "rc=$r, resto: $resto"

# 7. Travas abandonadas: global com pid morto, da cópia sem pid. A subida segue.
if [ ! -d "$GLOBAL_LOCK" ]; then
  mkdir -p "$GLOBAL_LOCK" && echo 999999 >"$GLOBAL_LOCK/pid"
fi
mkdir -p "$COPY_LOCK"
roda "$TMP/7" ./scripts/up.sh
[ "$rc" -eq 0 ]
passo '7. subida passa por travas abandonadas' $? "rc=$rc"

# 8. state.env apagado com a cópia no ar: o down.sh encerra os processos pela linha de comando.
rm -f "$STATE_FILE"
roda "$TMP/8" ./scripts/down.sh
sleep 1
resto=$(processos)
[ "$rc" -eq 0 ] && [ -z "$resto" ]
passo '8. down.sh sem state.env encerra os processos da cópia' $? "resto: $resto"

# 9. API que quebra ao iniciar: falha logo, com o erro na tela.
cp api/src/main.ts "$TMP/main.ts"
echo 'throw new Error("API quebrada de proposito")' >>api/src/main.ts
inicio=$(date +%s)
roda "$TMP/9" ./scripts/up.sh
dur=$(($(date +%s) - inicio))
cp "$TMP/main.ts" api/src/main.ts
[ "$rc" -ne 0 ] && [ "$dur" -lt 60 ] && tem 'API quebrada de proposito' "$TMP/9" && tem 'a API não respondeu' "$TMP/9"
passo '9. API quebrada: subida falha em menos de 60 s mostrando o erro' $? "rc=$rc em ${dur}s"
./scripts/down.sh >/dev/null 2>&1

# 10. Worker que cai logo depois de anunciar que está rodando.
cp api/src/jobs/triage-worker.ts "$TMP/worker.ts"
echo 'throw new Error("worker quebrado de proposito")' >>api/src/jobs/triage-worker.ts
roda "$TMP/10" ./scripts/up.sh
cp "$TMP/worker.ts" api/src/jobs/triage-worker.ts
[ "$rc" -ne 0 ] && tem 'o worker não subiu' "$TMP/10" && tem 'worker quebrado de proposito' "$TMP/10"
passo '10. worker que cai depois de iniciar não passa como no ar' $? "rc=$rc"
./scripts/down.sh >/dev/null 2>&1
git diff --quiet -- api/src
passo '10. arquivos quebrados de propósito restaurados' $?

# 11. npm ci sem rede e sem cache: falha com a causa na tela. Por último: apaga node_modules.
rm -f api/node_modules/.balcao-lock
roda "$TMP/11" env npm_config_offline=true npm_config_cache="$TMP/npm-vazio" ./scripts/up.sh
[ "$rc" -ne 0 ] && tem 'npm ci falhou em api/' "$TMP/11" && tem 'npm error' "$TMP/11"
passo '11. npm ci sem rede falha mostrando o erro do npm' $? "rc=$rc"

# Fim: nada desta cópia no ar.
roda "$TMP/fim" ./scripts/down.sh --limpar
containers=$(docker ps -aq --filter "label=com.docker.compose.project=$COMPOSE_PROJECT" 2>/dev/null)
resto=$(processos)
[ "$rc" -eq 0 ] && [ -z "$resto" ] && [ -z "$containers" ]
passo 'fim: down.sh --limpar não deixa processo nem container' $? "processos: $resto containers: $containers"

if [ "$falhas" -eq 0 ]; then
  echo
  echo 'Cenários de erro: todos passaram.'
else
  echo
  echo "Cenários de erro: $falhas falharam."
fi
[ "$falhas" -eq 0 ]
