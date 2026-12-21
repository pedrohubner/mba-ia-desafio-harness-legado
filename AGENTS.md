# AGENTS.md: Balcão

Central de chamados: API Express + Prisma + Postgres em `api/`, worker de triagem em
`api/src/jobs/triage-worker.ts` (processo separado) e front React + Vite em `web/`.
Este arquivo é o índice; o detalhe está nos links do fim.

## Comandos (da raiz da sua cópia ou worktree)

- `./scripts/up.sh`: sobe esta cópia inteira (deps, hook, Postgres próprio, migrations, seed,
  API, worker, front) e imprime front, API, banco e pasta de anexos. Pode rodar de novo a
  qualquer momento: reinicia tudo e não duplica a seed.
- `./scripts/status.sh`: endereços e processos desta cópia (`--api-url` imprime só a URL da API).
- `./scripts/down.sh`: derruba só esta cópia (`--limpar` apaga também banco e anexos).
- `./scripts/gates.sh`: roda todos os gates e termina com uma linha `<ID> <arquivo> <detalhe>`
  por violação. `./scripts/gates.sh --only G1,G2` roda só as regras listadas.
- `./scripts/blackbox.sh`: suíte caixa-preta contra a API desta cópia (o contrato HTTP). Ela grava
  chamados no banco da cópia; `./scripts/down.sh --limpar && ./scripts/up.sh` volta só à seed.
- `cd api && npm test`: só os testes unitários (não precisam de banco).

Cada cópia tem as suas portas, o seu banco e a sua pasta de anexos (estado em `.balcao/`).
Não fixe porta nem URL, e não edite à mão as chaves que o `up.sh` regrava em `api/.env` e `web/.env.local`.

## Contas da seed

- admin: `admin@balcao.dev` / `Admin@123`
- atendente: `agente@balcao.dev` / `Agente@123`
- cliente: `cliente@balcao.dev` / `Cliente@123`

## Camadas (os gates barram)

- `api/src/http/`: rotas e middlewares; chamam serviços. Nada de `@prisma/client` nem `repositories/` (G4).
- `api/src/services/`: regras de negócio; lançam os erros de `api/src/domain/errors.ts`. Nada de
  `express`, `multer` ou `http/`, nem `import type` (G6).
- `api/src/repositories/`: o único lugar que usa o Prisma.
- `api/src/integrations/`: o único lugar que importa `openai` (G7).
- `api/src/domain/`: tipos e erros puros; não importa nada de fora dele (G13).
- `api/src/config/` é o único lugar com `process.env`, e `web/src/config/` o único com `import.meta.env` (G5).
- `api/src/container.ts` liga config, repositórios e serviços para `main.ts` e o worker.
- `web/` não importa nada de `api/`, nem tipo (G8). Sem ciclos (G9), sem código morto (G10),
  sem endereço fixo fora de `config/` (G11), sem comentário de supressão (G12).
- Este arquivo e os `.md` não citam caminho, comando ou link que não existe (G14).

## Regras de trabalho

- Antes de dizer que terminou: `./scripts/gates.sh` passando e, se mexeu na API, `./scripts/blackbox.sh`.
- O hook de pre-commit roda os gates. Não use `--no-verify`.
- Mexeu em `scripts/`, `docker-compose.yml` ou `.githooks/`? Rode `./scripts/verificar-linux.sh --erros` (fluxo do avaliador e cenários de erro num Linux limpo).
- Corrija a violação. Não use supressões (`eslint-disable`, `@ts-ignore`, `@public` do knip...) nem tire arquivo da verificação.
- Rotas, corpos, status e códigos de erro da API não mudam. Erro é sempre `{"error", "message"}`.
- A IA fica em `AI_MODE=fake`. Um título com `[falha-ia]` força a falha da triagem.
- Dependências: o `up.sh` instala com `npm ci`. Use `npm install <pacote>` só para adicionar uma.

## Onde está o detalhe

- `docs/ambiente.md`: como as cópias são isoladas, arquivos de estado, logs, problemas comuns.
- `docs/gates.md`: cada regra, a ferramenta, como corrigir, as regras próprias e os exemplos de violação.
- `docs/incidentes.md`: erros de agentes e a mudança no harness que impede a repetição.
- `kit-gates/README.md`: como testar os gates plantando violações.
