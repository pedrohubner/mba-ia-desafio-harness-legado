#!/usr/bin/env bash
# Roda o fluxo do avaliador (scripts/lib/fluxo-avaliador.mjs) num Linux limpo: um container
# descartável com Docker próprio (docker:dind), Git, bash e Node, sem nada da sua máquina além
# de um clone do commit pedido. Pega o que só quebra no Linux, como argumento de linha de
# comando acima de 128 KiB ou ferramenta que o macOS tem e o Linux não.
#
# Uso: ./scripts/verificar-linux.sh [commit] [--sem-kit] [--erros] [--manter]   (padrão: HEAD)
#      --sem-kit pula o kit-gates (uns 3 minutos a menos). --erros roda depois os cenários de erro
#      (scripts/lib/cenarios-de-erro.sh). O container é removido no fim, a não ser com --manter
#      (para investigar uma falha lá dentro).
set -euo pipefail
. "$(dirname "$0")/lib/common.sh"

REF=HEAD
FLAGS=''
KEEP=0
ERROS=0
for arg in "$@"; do
  case "$arg" in
    --sem-kit) FLAGS='--sem-kit' ;;
    --erros) ERROS=1 ;;
    --manter) KEEP=1 ;;
    -*) die "opção desconhecida: $arg" ;;
    *) REF=$arg ;;
  esac
done
require_docker
SHA=$(git -C "$ROOT" rev-parse --verify "$REF^{commit}") || die "commit não encontrado: $REF"

NAME="balcao-linux-$$"
WORK=$(mktemp -d "${TMPDIR:-/tmp}/balcao-linux.XXXXXX")
cleanup() {
  if [ "$KEEP" -eq 1 ]; then
    info "Container mantido: docker exec -it $NAME bash   (remova com docker rm -f $NAME)"
  else
    docker rm -f "$NAME" >/dev/null 2>&1 || true
  fi
  rm -rf "$WORK"
}
trap cleanup EXIT

# O clone sai de um bundle do commit pedido: é o que está no Git, sem .env, node_modules nem .balcao/.
git -C "$ROOT" branch -f balcao-verificar-linux "$SHA" >/dev/null
git -C "$ROOT" bundle create -q "$WORK/repo.bundle" balcao-verificar-linux
git -C "$ROOT" branch -D balcao-verificar-linux >/dev/null

info "Subindo um Linux limpo ($NAME) para o commit ${SHA:0:7}"
docker run -d --privileged --name "$NAME" -e DOCKER_TLS_CERTDIR= docker:dind >/dev/null
for _ in $(seq 1 60); do
  docker exec "$NAME" docker info >/dev/null 2>&1 && break
  sleep 1
done
docker exec "$NAME" docker info >/dev/null 2>&1 || die "o Docker dentro do container não subiu"
docker exec "$NAME" apk add --no-cache -q bash git nodejs npm openssl >/dev/null ||
  die "não consegui instalar bash, git e node no container"
docker cp "$WORK/repo.bundle" "$NAME:/root/repo.bundle"
docker exec "$NAME" sh -c 'git config --global user.email balcao@example.invalid && git config --global user.name balcao &&
  git clone -q -b balcao-verificar-linux /root/repo.bundle /root/copias/copia-a'
info "Linux: $(docker exec "$NAME" sh -c '. /etc/os-release; echo "$PRETTY_NAME, Node $(node -v), $(docker compose version)"')"

rc=0
docker exec "$NAME" node /root/copias/copia-a/scripts/lib/fluxo-avaliador.mjs /root/copias/copia-a $FLAGS || rc=1
if [ "$ERROS" -eq 1 ]; then
  info "Cenários de erro no mesmo Linux"
  # Noutro clone, numa pasta com espaço e acento no nome.
  docker exec "$NAME" git clone -q /root/copias/copia-a "/root/copias/cópia e"
  docker exec "$NAME" bash "/root/copias/cópia e/scripts/lib/cenarios-de-erro.sh" "/root/copias/cópia e" || rc=1
fi
exit "$rc"
