# Gates

`./scripts/gates.sh` (o mesmo que `node scripts/gates.mjs`) roda **todas** as verificações, quatro
de cada vez e sem parar na primeira falha. Termina com uma linha por violação:

```
G4 api/src/http/routes/stats.ts  importa src/repositories/prisma.ts
G10 api/package.json  left-pad (dependencies sem uso)
```

Formato: `<ID> <arquivo> <detalhe>`. Sai com código 1 se houver qualquer violação, inclusive
quando uma ferramenta nem consegue rodar (ex.: dependências não instaladas). Opções:
`--only G1,G2` roda só as verificações dessas regras, e `--verbose` mostra as violações também
embaixo de cada verificação. O hook `.githooks/pre-commit` roda o comando inteiro antes de cada commit.

## Regras e ferramentas

| ID | Regra | Ferramenta |
|---|---|---|
| G1 | Zero erro de tipo em `api/` e `web/` | `tsc --noEmit` em cada pacote (`api/tsconfig.json` inclui `src`, `prisma` e `test`) |
| G2 | Lint sem erro e sem warning em `api/` e `web/`: variável e import sem uso, `any` explícito | ESLint 10 + typescript-eslint, `--no-inline-config --max-warnings 0` (`*/eslint.config.*`) |
| G3 | Testes unitários `api/src/**/*.test.ts` rodam e passam | Vitest (reporter JSON; cada suíte que falha vira uma linha) |
| G4 | `api/src/http/` não importa `@prisma/client` nem `api/src/repositories/` | dependency-cruiser (`api/.dependency-cruiser.json`) + `no-restricted-imports` no ESLint |
| G5 | `process.env` só em `api/src/config/`; `import.meta.env` só em `web/src/config/` | ESLint `no-restricted-syntax` (AST) + dependency-cruiser (módulo `process`) + busca de texto |
| G6 | `api/src/services/` não importa `express`, `multer` nem `api/src/http/`, inclusive só tipo | dependency-cruiser + ESLint |
| G7 | `openai` só em `api/src/integrations/` | dependency-cruiser + ESLint |
| G8 | Nada em `web/` importa arquivos de `api/`, inclusive só tipo | dependency-cruiser (`web/.dependency-cruiser.json`) + ESLint |
| G9 | Nenhum import circular em `api/src/` nem `web/src/` (contando imports só de tipo) | dependency-cruiser (`circular: true`) |
| G10 | Nenhum arquivo, export (inclusive tipo) ou dependência declarada sem uso em `api/` e `web/` | knip (`*/knip.json`) |
| G11 | Nenhum endereço fixo (host local, portas 4000/5173/5432, `/tmp`) em `api/src/` e `web/src/` fora de `config/` | busca de texto em `scripts/gates.mjs` |
| G12 | Nenhum comentário de supressão em `api/` e `web/` | busca de texto + `@typescript-eslint/ban-ts-comment` |
| G13 | `api/src/domain/` não importa nada de fora de `api/src/domain/` | dependency-cruiser |
| G14 | `AGENTS.md` com no máximo 60 linhas, todo caminho e comando citado nele existe, todo link relativo de `AGENTS.md`, `CLAUDE.md`, `README.md` e `docs/*.md` resolve | `scripts/gates.mjs` (lê os .md, confere o disco e os `package.json`) |

A única exceção em todas as configurações é a que define a regra (`config/` na G5 e na G11).
Nenhuma configuração tem `ignore`/`exclude` de arquivos de `api/src/` ou `web/src/`.

### O que foi preciso descobrir

- **Imports só de tipo (G6, G8, G9).** Por padrão, o dependency-cruiser analisa o JavaScript que o
  TypeScript emitiria, e nele os `import type` somem. Com `"tsPreCompilationDeps": true` ele lê o
  código antes da compilação e enxerga `import type`, `export type ... from` e tipos escritos
  como `import('express').Request`. O `no-restricted-imports` do ESLint também barra
  `import type` (só a versão do typescript-eslint tem a opção `allowTypeImports`, que não usamos).
- **Formas diferentes do mesmo erro.** `require()`, `import()` dinâmico, `export ... from` e
  arquivos `.js`/`.mjs` são vistos pelo dependency-cruiser, que resolve o caminho de verdade (não
  importa se o import é `../repositories/x` ou `../../src/repositories/../repositories/x`). Na G5,
  o AST pega `process.env`, `process['env']`, `const { env } = process`, `globalThis.process.env`,
  `import { env } from 'node:process'`, `import.meta['env']` e `const { env } = import.meta`.
- **Supressões.** `--no-inline-config` faz o ESLint ignorar `eslint-disable` e `/* eslint ... */`.
  O knip deixa de relatar exports marcados com `@public`, `@beta` e `@alias` (e `@internal` em modo
  produção): é uma supressão silenciosa da G10, por isso a G12 também barra essas tags.
- **Cada gate restrito às pastas da regra.** Nenhuma ferramenta lê `kit-gates/` nem `node_modules/`.

## Como corrigir as violações mais comuns

| Violação | Correção |
|---|---|
| G4: a rota precisa de dados | Crie ou use um método de serviço; o serviço usa a interface do repositório. Ligue as peças em `api/src/container.ts`. |
| G5: preciso de uma variável de ambiente | Declare em `api/src/config/env.ts` (schema zod + campo em `Config`) e receba por parâmetro/construtor. No front, exporte de `web/src/config/index.ts`. |
| G6: o serviço precisa devolver 4xx | Lance um erro de `api/src/domain/errors.ts`. O status de cada erro está em `api/src/http/errors.ts`. |
| G6: o serviço precisa do arquivo enviado | A rota converte `req.file` em `UploadedFile` (tipo do serviço) antes de chamar. |
| G7: preciso da IA | Use `createAiClient` (em `api/src/integrations/ai-client.ts`) via as portas `TicketClassifier`/`ReplySuggester`. |
| G8: o front precisa de um tipo da API | Declare o tipo do contrato HTTP em `web/src/api/`. |
| G9: ciclo | Mova a função compartilhada para quem é usado (ou para `domain/`) em vez de importar de volta. |
| G10: export sem uso | Tire o `export` (ou o código). Dependência sem uso: `npm uninstall <pacote>` no pacote certo. |

## Regras próprias

### G11: nada de endereço fixo fora de `config/`

**Motivação.** O Balcão achava que era a única cópia no mundo: a API liberava CORS só para
`http://localhost:5173`, o front tinha `http://localhost:4000` repetido em três arquivos, os
anexos iam para `/tmp/balcao/uploads` e o `main.ts` anunciava `localhost`. Com duas worktrees,
cada endereço fixo virou conflito (o front da cópia B falava com a API da A, e os anexos das
duas cópias se misturavam). Endereço é configuração: só pode existir em `api/src/config/` e
`web/src/config/`, que recebem os valores da cópia pelo `up.sh`.

A busca é por texto e de propósito larga: os números 4000, 5173 e 5432 acusam mesmo fora de uma
URL. Se um deles for regra de negócio (um limite de tamanho, por exemplo), dê nome à constante
com outro valor ou derive o número; não tire o arquivo da verificação.

**Exemplos de violação:** `kit-gates/violacoes/G11-a-api-fixa-no-front` (URL da API no front) e
`kit-gates/violacoes/G11-b-pasta-fixa-no-servico` (pasta em `/tmp` num serviço).

### G12: nenhuma supressão

**Motivação.** O jeito mais barato de um agente "passar" num gate é calar a ferramenta:
`// eslint-disable-next-line`, `// @ts-ignore`, `@ts-expect-error`, `@ts-nocheck` ou, menos
óbvio, um `/** @public */` que faz o knip ignorar um export morto. O enunciado proíbe esconder
violações. Esta regra transforma a proibição em gate, em vez de depender de alguém rodar um
`git grep` no fim.

**Exemplos de violação:** `kit-gates/violacoes/G12-a-supressao-de-lint` (`eslint-disable` num
serviço) e `kit-gates/violacoes/G12-b-tag-que-cala-o-knip` (`@public` num export sem uso).

### G13: domínio puro

**Motivação.** O front importava tipos de `api/src/domain/` e os serviços dependiam de
`api/src/http/errors.ts` para lançar erro. A refatoração moveu os tipos e os erros de negócio
para `api/src/domain/`, que todas as camadas usam. Se o domínio importar um serviço, um
repositório ou um pacote, ele arrasta a camada junto e reabre os ciclos. Por isso `domain/` só
importa `domain/`.

**Exemplo de violação:** `kit-gates/violacoes/G13-dominio-importa-servico` (tipo de domínio
apontando para `TicketService`).

### G14: a documentação para agentes não mente

**Motivação.** O `CLAUDE.md` herdado mandava rodar `npm run migrate`, que não existe, e citava
pastas que não existem. Este harness repetiu o erro: o `AGENTS.md` e o README passaram a citar
`docs/incidentes.md` antes de o arquivo existir, e o commit passou (ver
[incidentes](incidentes.md)). Documento não é verificado por compilador, então virou gate: o
`AGENTS.md` tem no máximo 60 linhas; todo trecho entre crases que começa por uma pasta do
repositório ou termina em `.md` precisa existir (ou ser gerado pelo `up.sh`, isto é, ignorado pelo
git); todo `./scripts/...` precisa existir e ser executável; todo `npm test` ou `npm run x` precisa
de `cd pasta &&` e do script no `package.json` dessa pasta; todo link relativo nos `.md` da raiz e
de `docs/` precisa resolver.

**Exemplo de violação:** `kit-gates/violacoes/G14-doc-cita-comando-inexistente` (nota em `docs/`
com link para `scripts/migrate.sh` e `api/src/controllers/`).

### Como aplicar os exemplos

Os exemplos estão no formato do `kit-gates/`: arquivos `.modelo`, que nenhuma ferramenta lê,
mais um `manifesto` com a regra. O kit copia os arquivos para dentro de `api/src` ou `web/src`,
roda os gates, confere a linha `<ID> <arquivo>` e desfaz tudo. Precisa de `git status` limpo.

```bash
bash kit-gates/verificar.sh . "./scripts/gates.sh" G11
bash kit-gates/verificar.sh . "./scripts/gates.sh" G12
bash kit-gates/verificar.sh . "./scripts/gates.sh" G13
bash kit-gates/verificar.sh . "./scripts/gates.sh" G14
```

Para ver a falha à mão, copie o arquivo sem o `.modelo` e rode os gates. Exemplo para G11:

```bash
cp kit-gates/violacoes/G11-a-api-fixa-no-front/arquivos/web/src/endereco-relatorio.ts.modelo web/src/endereco-relatorio.ts
./scripts/gates.sh     # falha com: G11 web/src/endereco-relatorio.ts ...
rm web/src/endereco-relatorio.ts
```

## Depois de mexer em uma configuração de gate

Uma opção errada desliga uma regra sem aviso. Depois de mudar `eslint.config.*`,
`.dependency-cruiser.json`, `knip.json`, `tsconfig.json` ou `scripts/gates.mjs`, rode o kit
inteiro (`bash kit-gates/verificar.sh . "./scripts/gates.sh"`) e confira que todas as violações
saem `barrada`.
