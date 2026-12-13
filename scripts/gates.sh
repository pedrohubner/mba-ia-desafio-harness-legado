#!/usr/bin/env bash
# Roda todos os gates (G1 a G13) e termina com uma linha por violação: "<ID> <arquivo> <detalhe>".
# Uso: ./scripts/gates.sh [--only G1,G2] [--verbose]    Regras: docs/gates.md
exec node "$(dirname "$0")/gates.mjs" "$@"
