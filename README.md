# Balcão

Central de chamados. Clientes abrem chamados, uma IA faz a triagem (categoria e prioridade) em
segundo plano, atendentes assumem, respondem e resolvem, e o admin acompanha as estatísticas.

- `api/`: API em Express + Prisma + Postgres e o worker de triagem (processo separado).
- `web/`: front em React + Vite.
- `blackbox/`: testes caixa-preta da API (o contrato HTTP).
- `scripts/`: subir, derrubar e verificar uma cópia. `kit-gates/`: kit que testa os gates.

Este repositório tem um *harness*: scripts, gates, hook e documentação para que qualquer pessoa
ou agente suba o ambiente, mexa no código e prove que não quebrou nada. Agentes começam pelo
[AGENTS.md](AGENTS.md).

## Como rodar

**Pré-requisitos:** Linux ou macOS (no Windows, WSL), Git, Docker com `docker compose` v2 e
Node.js 22 ou superior. Mais nada: o Postgres roda em container e as dependências são instaladas
pela subida.

```bash
./scripts/up.sh      # sobe esta cópia inteira
./scripts/down.sh    # derruba esta cópia (--limpar apaga também banco e anexos)
./scripts/gates.sh   # roda todos os gates
```

A partir de um clone limpo, `./scripts/up.sh` instala as dependências com `npm ci`, ativa o hook
de pre-commit, sobe um Postgres só desta cópia, aplica as migrations, carrega a seed e inicia a
API, o worker de triagem e o front, cada um numa porta livre. No fim ele informa:

```
Balcão no ar (cópia copia-a-1a2b3c)
  Front:   http://localhost:5173
  API:     http://localhost:4000   (saúde: http://localhost:4000/api/health)
  Banco:   postgresql://balcao:balcao@localhost:5432/balcao_copia_a_1a2b3c
           container do projeto Docker balcao-copia-a-1a2b3c
  Anexos:  /caminho/da/copia-a/.balcao/uploads
  Worker:  pid 12345, triagem com IA fake
  Logs:    /caminho/da/copia-a/.balcao/logs/
  Contas:  admin@balcao.dev / Admin@123, agente@balcao.dev / Agente@123, ...
```

Pode rodar a subida de novo sem derrubar: ela reaproveita as portas, reinicia os processos e não
duplica a seed. Outros comandos úteis:

- `./scripts/status.sh`: endereços e estado dos processos desta cópia.
- `./scripts/blackbox.sh`: suíte caixa-preta contra a API desta cópia.
- `cd api && npm test`: testes unitários (sem banco).
- `./scripts/verificar-linux.sh`: clona o commit atual num Linux limpo (container descartável com
  Docker próprio) e roda lá dentro o fluxo do avaliador inteiro: duas cópias, triagem, anexos,
  caixa-preta nas duas, gates, kit, hook e derrubada. Leva uns 10 minutos (`--sem-kit` pula o kit;
  `--erros` roda depois os cenários de erro).
- `./scripts/verificar-erros.sh`: cenários de erro da subida, da derrubada e do status num clone
  descartável nesta máquina, numa pasta com espaço e acento (sem Node, Docker parado ou sem
  permissão, duas subidas juntas, Ctrl-C no meio, porta tomada, API, worker, seed ou migration
  quebrados, processo que cai depois da subida, `npm ci` sem rede...). Como cada um é tratado: [docs/ambiente.md](docs/ambiente.md).

Para uma segunda cópia ao mesmo tempo, basta outra worktree:

```bash
git worktree add ../copia-b
cd ../copia-b && ./scripts/up.sh   # outras portas, outro banco, outra pasta de anexos
```

A IA roda em modo fake por padrão (`AI_MODE=fake` em `api/.env`), classificando por
palavras-chave, sem chave nenhuma. Para a OpenAI: `AI_MODE=openai` e `OPENAI_API_KEY` em
`api/.env`, e rode o `up.sh` de novo. Detalhes do ambiente e problemas comuns:
[docs/ambiente.md](docs/ambiente.md).

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

## Gates

`./scripts/gates.sh` roda tudo, sem parar na primeira falha, e termina com uma linha
`<ID> <arquivo> <detalhe>` por violação (para dependência sem uso, o detalhe traz o nome da
dependência). Sai com código diferente de zero se qualquer regra falhar. O hook
`.githooks/pre-commit`, ativado pela subida, roda os mesmos gates antes de cada commit, entre
eles os de tipo (G1) e lint (G2).

| ID | Regra | Ferramenta |
|---|---|---|
| G1 | Zero erro de tipo em `api/` e `web/` | `tsc --noEmit` |
| G2 | Lint sem erro nem warning (sem uso, `any` explícito) | ESLint 10 + typescript-eslint, `--no-inline-config --max-warnings 0` |
| G3 | Testes unitários `api/src/**/*.test.ts` passam | Vitest |
| G4 | `api/src/http/` não importa `@prisma/client` nem `repositories/` | dependency-cruiser + ESLint |
| G5 | `process.env` só em `api/src/config/`; `import.meta.env` só em `web/src/config/` | ESLint (AST) + dependency-cruiser + busca de texto |
| G6 | `api/src/services/` não importa `express`, `multer` nem `http/`, nem só tipo | dependency-cruiser + ESLint |
| G7 | `openai` só em `api/src/integrations/` | dependency-cruiser + ESLint |
| G8 | `web/` não importa arquivos de `api/`, nem só tipo | dependency-cruiser + ESLint |
| G9 | Nenhum import circular em `api/src/` e `web/src/` | dependency-cruiser |
| G10 | Nenhum arquivo, export (inclusive tipo) ou dependência sem uso | knip |
| **G11** | Nenhum endereço fixo (host local, portas 4000/5173/5432, `/tmp`) fora de `config/` | busca de texto (`scripts/gates.mjs`) |
| **G12** | Nenhum comentário de supressão (`eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`, tags `@public`/`@beta`/`@alias`/`@internal` do knip) | busca de texto + ESLint `ban-ts-comment` |
| **G13** | `api/src/domain/` não importa nada de fora dele | dependency-cruiser |
| **G14** | `AGENTS.md` com até 60 linhas, todo caminho e comando citado existe, todo link relativo dos `.md` resolve | `scripts/gates.mjs` |

G11 a G14 são regras próprias. A motivação de cada uma está em
[docs/gates.md](docs/gates.md#regras-próprias). Os exemplos de violação estão versionados em
`kit-gates/violacoes/G11-*` a `G14-*`, no formato do kit. Para aplicar cada exemplo,
ver os gates falharem e desfazer automaticamente (com `git status` limpo):

```bash
bash kit-gates/verificar.sh . "./scripts/gates.sh" G11
bash kit-gates/verificar.sh . "./scripts/gates.sh" G12
bash kit-gates/verificar.sh . "./scripts/gates.sh" G13
bash kit-gates/verificar.sh . "./scripts/gates.sh" G14
```

Ou à mão: copie o arquivo `.modelo` para o caminho dele sem a extensão
(ex.: `kit-gates/violacoes/G11-a-api-fixa-no-front/arquivos/web/src/endereco-relatorio.ts.modelo`
→ `web/src/endereco-relatorio.ts`), rode `./scripts/gates.sh` e apague o arquivo.
O kit inteiro (G1 a G14) roda com `bash kit-gates/verificar.sh . "./scripts/gates.sh"`.

## Decisões

**Isolamento das cópias.** O caminho absoluto da cópia gera um identificador. Dele saem o
projeto do Docker Compose (um Postgres por cópia, com container, volume e rede próprios), o nome
do banco e a pasta `.balcao/` com portas, pids, logs e anexos. As portas são as primeiras livres
a partir de 4000 (API), 5173 (front) e 5432 (Postgres); a subida seguinte tenta as mesmas. A
subida grava as chaves da cópia em `api/.env` (`DATABASE_URL`, `PORT`, `CORS_ORIGIN`,
`UPLOAD_DIR`) e `web/.env.local` (`VITE_API_URL`), e também as exporta, porque o Prisma e o
`--env-file` do Node preferem o que já está no shell. O CORS da API, a URL que o front chama e a
pasta de anexos passaram a vir da configuração em vez de endereços fixos. Cada processo roda no
seu grupo e o `down.sh` só encerra pids cuja linha de comando cita a raiz da cópia. Um Postgres
por cópia, em vez de um banco por cópia num Postgres compartilhado, faz o `down.sh` derrubar
"tudo que a subida iniciou" sem afetar a outra cópia. A seed virou idempotente (`upsert` das
contas, chamados de exemplo só se faltarem). Mais em [docs/ambiente.md](docs/ambiente.md).

**Correção das violações que já existiam.** As regras foram escritas primeiro e a refatoração
seguiu a saída dos gates, sem supressão nem exclusão:

- Rotas viraram fábricas que recebem serviços prontos. `api/src/container.ts` é a raiz de
  composição: cria o Prisma, os repositórios, o cliente de IA e os serviços para a API
  (`main.ts`) e o worker. Saúde e estatísticas, que consultavam o Prisma na rota, ganharam
  repositório e serviço próprios (G4).
- Os serviços lançam erros de domínio (`api/src/domain/errors.ts`) e `api/src/http/errors.ts`
  traduz cada um para o mesmo status e corpo de antes. O upload recebe um `UploadedFile` em vez do
  `Request` do Express (G6).
- Toda leitura de ambiente foi para `api/src/config/env.ts` (zod, com os mesmos padrões de antes)
  e `web/src/config/index.ts`. O resto recebe valores por parâmetro (G5).
- A sugestão de resposta, que chamava a OpenAI direto na rota, passou a usar o cliente de IA de
  `api/src/integrations/` (G7). O worker passou a usar o repositório e o `TriageService`.
- O front declara os próprios tipos do contrato em vez de importar de `api/` (G8). O ciclo
  `ticket-service` ↔ `notification-service` foi quebrado (G9).
- Saíram o código morto (`utils/legacy-sla.ts`, SLA sem uso, `lodash`, `axios`, exports sem uso)
  e todos os `any` (G2, G10).
- Contrato preservado: a suíte caixa-preta passa 51/51 contra as duas cópias, como antes.

**Documentação para agentes.** O `CLAUDE.md` antigo mandava rodar `npm run migrate` (não
existe), citava pastas que não existem (`controllers/`, `api/tests/`, `store/`), pedia axios
(que não era usado), `any` em handler e `kill -9` em porta ocupada, e fixava portas. Ele agora só
aponta para o [AGENTS.md](AGENTS.md), um índice com menos de 60 linhas (comandos, contas,
camadas, regras de trabalho). O detalhe fica em `docs/`, e cada comando citado existe e foi
testado. Tudo que é regra de verdade virou gate ou script: o documento explica, o gate garante.

## Registro de incidentes

Erros reais de agentes durante este trabalho e a mudança no harness que impede cada repetição:
[docs/incidentes.md](docs/incidentes.md).
