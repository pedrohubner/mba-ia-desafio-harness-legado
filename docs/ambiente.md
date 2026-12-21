# Ambiente: uma cópia, um Balcão

Cada clone ou worktree do repositório é uma **cópia** independente. `./scripts/up.sh` sobe tudo
dela e `./scripts/down.sh` derruba só o que ela subiu. Duas cópias rodam juntas sem dividir
porta, banco, pasta de anexos nem worker.

## Como uma cópia é identificada

O caminho absoluto da raiz da cópia vira um identificador: o nome da pasta em minúsculas, só
letras, dígitos e hífens, cortado em 20 caracteres, mais `-` e 6 caracteres do sha256 do caminho
(a pasta `copia-b-teste` vira algo como `copia-b-teste-caa3e0`). Não adivinhe: a primeira linha
de `./scripts/status.sh` mostra o da sua cópia. Dele saem:

| O quê | Valor por cópia |
|---|---|
| Projeto do Docker Compose | `balcao-<id>`: container, rede e volume próprios |
| Banco | `balcao_<id>` (com `_`) no Postgres desta cópia |
| Porta do Postgres | a primeira livre a partir de 5432 |
| Porta da API | a primeira livre a partir de 4000 |
| Porta do front | a primeira livre a partir de 5173 |
| Pasta de anexos | `<cópia>/.balcao/uploads` |
| Logs | `<cópia>/.balcao/logs/{api,worker,web,compose,migrate,seed}.log` |
| Estado (portas e pids) | `<cópia>/.balcao/state.env` |

As portas da subida anterior são reaproveitadas se ainda estiverem livres. "Livre" quer dizer que
ninguém atende na porta e que dá para abrir um servidor nela (`scripts/lib/helpers.mjs`, sem
depender de `lsof`). Uma trava global (`$TMPDIR/balcao-up.lock`) impede duas subidas simultâneas
de escolher a mesma porta.

## O que o `up.sh` faz, em ordem

1. Confere o Node 22+ e o Docker com `docker compose` v2.
2. Encerra a API, o worker e o front de uma subida anterior desta cópia, se houver.
3. Roda `npm ci` em `api/` e `web/` só quando o `package-lock.json` mudou desde a última
   instalação. O `npm ci` respeita o lockfile como ele está. Depois roda `prisma generate`.
4. Ativa o hook de pre-commit: `git config core.hooksPath .githooks`.
5. Escolhe as portas e grava as chaves desta cópia em `api/.env`, que nasce do `.env.example`:
   `DATABASE_URL`, `DATABASE_URL_TEST`, `PORT`, `CORS_ORIGIN` e `UPLOAD_DIR`. Grava também
   `VITE_API_URL` em `web/.env.local`. As outras chaves do `.env` (`AI_MODE`, `JWT_SECRET`...)
   ficam como estão. Os mesmos valores são exportados para os processos, porque o Prisma e o
   `--env-file` do Node dão preferência ao que já está no ambiente do shell.
6. Sobe o Postgres desta cópia (`docker compose -p balcao-<id> up -d --wait`), aplica as
   migrations (`prisma migrate deploy`) e roda a seed, que é idempotente.
7. Inicia a API (`tsx watch src/main.ts`), o worker (`tsx watch src/jobs/triage-worker.ts`) e o
   front (`vite --port <porta> --strictPort`). Cada um fica no seu grupo de processos, para o
   `down.sh` encerrar o grupo inteiro.
8. Espera `GET /api/health` responder 200, o front responder e o worker anunciar o intervalo,
   e então imprime os endereços.

A API e o worker rodam em modo `watch`: editar o código reinicia o processo sozinho.

## Seed idempotente

`api/prisma/seed.ts` usa `upsert` nas três contas, restaurando nome, papel e senha a cada subida,
e só cria os chamados de exemplo que ainda não existem. Rodar a subida N vezes não duplica nada.

## Derrubar

`./scripts/down.sh` encerra os grupos de processo cujos pids estão em `.balcao/state.env`, mas
só se a linha de comando do processo citar a raiz desta cópia (proteção contra pid reaproveitado
e contra outra cópia). Depois roda `docker compose -p balcao-<id> down`. O volume do banco e os
anexos ficam para a próxima subida; `--limpar` apaga os dois, mais os logs.

O banco da cópia acumula o que os testes gravam: cada `./scripts/blackbox.sh` cria dezenas de
chamados e usuários de teste, e o script avisa quantos chamados ficaram. Para voltar a ter só a
seed (3 contas e 3 chamados): `./scripts/down.sh --limpar && ./scripts/up.sh`.

## Testes contra o banco

- Unitários (`cd api && npm test`): não usam banco.
- Caixa-preta (`./scripts/blackbox.sh`): rodam contra a API desta cópia, que precisa estar no ar.
- Integração (`cd api && npm run test:integration`): usam `DATABASE_URL_TEST`, que o `up.sh`
  aponta para o banco `balcao_test` no Postgres desta cópia. Crie o banco uma vez com
  `docker compose -p balcao-<id> exec db psql -U balcao -c "CREATE DATABASE balcao_test"` e
  migre com `cd api && DATABASE_URL=<DATABASE_URL_TEST> npx prisma migrate deploy`.

## Verificar num Linux limpo

O desenvolvimento acontece no macOS, mas o avaliador pode usar Linux, e duas falhas reais só
aparecem lá (incidentes 5 e 6): argumento de linha de comando acima de 128 KiB e `ps` do busybox
sem `-p`. `./scripts/verificar-linux.sh [commit]` cria um container `docker:dind` (Alpine, com
Docker próprio e o busybox no lugar das ferramentas GNU), clona o commit a partir de um
`git bundle` e roda `scripts/lib/fluxo-avaliador.mjs`, os passos 1 a 11 do enunciado sem o
navegador. Cada passo imprime `[ok]` ou `[FALHOU]`, e o script sai com código diferente de zero
se algum falhar. `--manter` deixa o container de pé para investigar
(`docker exec -it <nome> bash`). O mesmo verificador roda no macOS num clone descartável:
`node scripts/lib/fluxo-avaliador.mjs <pasta-do-clone>`.

## Cenários de erro da subida e da derrubada

`scripts/lib/cenarios-de-erro.sh` provoca as falhas abaixo numa cópia descartável, numa pasta
com espaço e acento no nome, e confere o tratamento. Rode com `./scripts/verificar-erros.sh`
(clone nesta máquina) ou `./scripts/verificar-linux.sh --erros` (Linux limpo). Ficam de fora,
sem teste: disco cheio e máquina lenta a ponto de passar dos tempos de espera.

| Cenário | Tratamento |
|---|---|
| Opção desconhecida no `up.sh` ou no `down.sh` | Recusa e sai com erro, sem fazer nada. |
| Sem Node, Node antigo, sem Docker ou Docker parado | Uma linha dizendo o que instalar ou abrir, com o erro do Docker; sai antes de mexer em qualquer coisa. |
| Sem permissão no Docker (Linux, usuário fora do grupo `docker`) | Mostra o `permission denied` e o comando para entrar no grupo. |
| `npm ci` falha (sem rede, registro fora) | Mostra as linhas `npm error` e o caminho do log; não grava a marca de instalação, então a próxima subida tenta de novo. |
| Duas subidas (ou subida e derrubada) da mesma cópia ao mesmo tempo | Trava por cópia em `.balcao/lock`: a segunda espera a primeira terminar. Cópias diferentes só se esperam na escolha de portas (trava global em `$TMPDIR/balcao-up.lock`). |
| Trava abandonada (processo morto, ou sem pid depois de 5 s) | Removida sozinha. Se o dono estiver vivo há 5 minutos, a subida desiste e diz qual pasta apagar. |
| Ctrl-C no meio da subida | Cada pid vai para o `state.env` assim que o processo existe, e as travas saem no `EXIT`. O `down.sh` encerra tudo. |
| `.balcao/state.env` apagado com a cópia no ar | O `down.sh` (e o `up.sh`) também acha os processos desta cópia pela linha de comando e encerra. |
| Porta padrão ocupada | Usa a próxima livre (até 100 acima). Sem nenhuma, sai com erro. |
| Porta tomada por outro programa entre a escolha e o uso | O processo que não conseguiu a porta cai, e a subida mostra o erro (`Port N is already in use`). Rode de novo: a escolha pula a porta ocupada. |
| API ou front não sobem | Para de esperar assim que o processo cai (até 90 s se ele só não responde) e mostra o erro e o fim do log. |
| Worker cai logo depois de iniciar | Espera 1 s depois da mensagem de início; se o log tiver um erro não tratado, a subida falha. |
| API, front ou worker caem depois da subida | O `tsx watch` fica de pé esperando correção, então o `status.sh` não confia no pid: mostra `não responde` (API e front) ou `caiu` (worker) com o log. Ao salvar a correção, o processo volta sozinho. |
| Postgres, migrations ou seed falham | Mostra o fim do log (`compose.log`, `migrate.log`, `seed.log`) e o caminho dele. |
| Migration que falhou no meio | Fica marcada no banco, e as subidas seguintes param. O `up.sh` avisa: corrija a migration e recrie o banco desta cópia com `./scripts/down.sh --limpar`. |
| `down.sh` com o Docker parado | Encerra os processos e avisa que o container não foi verificado; com `--limpar`, avisa que o volume do banco ficou. |

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| `O Docker não está respondendo` | Abra o Docker Desktop (ou `sudo systemctl start docker`) e rode o `up.sh` de novo. |
| `sem permissão para usar o Docker` | `sudo usermod -aG docker $USER`, abra uma sessão nova do terminal e rode o `up.sh` de novo. |
| Subida parou com `subida incompleta` | O fim do log do processo aparece na tela; o log completo está em `.balcao/logs/`. Corrija e rode o `up.sh` de novo. |
| Chamado fica "Em triagem" | O worker caiu: `./scripts/status.sh` mostra `Worker: caiu`. Veja `.balcao/logs/worker.log`, corrija e salve (ele volta sozinho) ou rode o `up.sh` de novo. |
| Tela em branco ou 401 no front | O token guardado no `localStorage` é de um banco que não existe mais (ex.: depois de `--limpar`, ou de outra cópia que já usou essa porta). Clique em Sair e entre de novo. |
| Erro de CORS | Abra o front pelo endereço que o `up.sh` imprimiu (`http://localhost:<porta>`), não por `127.0.0.1`. |
| `Esperando ... terminar (pid N)` | Outra subida ou derrubada desta cópia (ou a escolha de portas de outra cópia) está rodando. Ela segue sozinha quando a outra termina. |
| Quero recomeçar do zero | `./scripts/down.sh --limpar` e depois `./scripts/up.sh`. |
