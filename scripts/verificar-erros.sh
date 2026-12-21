#!/usr/bin/env bash
# Roda os cenários de erro do up.sh, down.sh e status.sh (scripts/lib/cenarios-de-erro.sh) num
# clone descartável do commit pedido, nesta máquina, numa pasta com espaço e acento no nome:
# opção errada, sem Node, Docker fora do ar ou sem permissão, API e worker que caem depois da
# subida, duas subidas juntas, Ctrl-C no meio, travas abandonadas, state.env apagado, porta
# tomada no meio da subida, API, worker, seed e migration quebrados, npm ci sem rede.
# Num Linux limpo: ./scripts/verificar-linux.sh --erros
#
# Uso: ./scripts/verificar-erros.sh [commit]   (padrão: HEAD, só o que está commitado; uns 5 minutos)
set -euo pipefail
. "$(dirname "$0")/lib/common.sh"

REF=${1:-HEAD}
require_node
require_docker
SHA=$(git -C "$ROOT" rev-parse --verify "$REF^{commit}") || die "commit não encontrado: $REF"

WORK=$(mktemp -d "${TMPDIR:-/tmp}/balcao-erros.XXXXXX")
CLONE="$WORK/cópia e"
cleanup() {
  if [ -x "$CLONE/scripts/down.sh" ]; then "$CLONE/scripts/down.sh" --limpar >/dev/null 2>&1 || true; fi
  rm -rf "$WORK"
}
trap cleanup EXIT

git clone -q --no-checkout "$ROOT" "$CLONE"
git -C "$CLONE" checkout -q "$SHA"
info "Cenários de erro no commit ${SHA:0:7}, num clone descartável em $CLONE"
bash "$CLONE/scripts/lib/cenarios-de-erro.sh" "$CLONE"
