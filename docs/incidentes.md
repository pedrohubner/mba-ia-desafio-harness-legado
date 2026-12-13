# Registro de incidentes

Erros reais de agentes de IA neste repositório, enquanto o harness era montado e usado. Cada
entrada diz o que aconteceu, a mudança no harness que impede a repetição e o commit dessa mudança.
Ao achar um erro novo, acrescente uma entrada no mesmo formato e prefira corrigir com gate ou
script em vez de só com texto.

## 1. `--env-file` lido pelo Node no lugar errado derrubou a subida

**O que aconteceu.** Ao escrever o `scripts/up.sh`, o agente iniciava cada processo com
`node scripts/lib/helpers.mjs spawn <log> <pasta> node --env-file=.env ...`, achando que tudo
depois do nome do script seria repassado ao processo filho. O Node 22 lê `--env-file` em qualquer
posição da linha de comando: o próprio `helpers.mjs` tentou carregar `.env` a partir da raiz e
morreu com `node: .env: not found` (código 9). A subida falhou antes de iniciar a API.

**Mudança no harness.** O comando de cada processo passa ao `helpers.mjs` pela variável
`BALCAO_SPAWN` (JSON), nunca por argumentos. Além disso, o `up.sh` só declara sucesso depois de
ver cada processo de pé (`/api/health` da API, página do front, linha de início no log do worker)
e, se algum não subir, mostra o fim do log dele. Uma falha desse tipo não passa em silêncio.

**Commit:** `32c7c25` (harness: subida e derrubada por cópia, hook de pre-commit).

## 2. `AGENTS.md` e README citavam um arquivo que não existia

**O que aconteceu.** O agente reescreveu o `AGENTS.md` e o README com links para
`docs/incidentes.md` antes de criar o arquivo, e o commit `a2416ed` passou pelo hook, porque
nenhum gate olhava a documentação. Foi o mesmo defeito do `CLAUDE.md` herdado, que mandava rodar
`npm run migrate` e citava `api/src/controllers/`: o próximo agente segue a instrução, o comando
falha e ele improvisa.

**Mudança no harness.** Nova regra G14 em `scripts/gates.mjs`, que roda no pre-commit. O
`AGENTS.md` tem no máximo 60 linhas. Todo caminho, `./scripts/...` e `npm ...` citado nele precisa
existir (o script precisa ser executável e o `package.json` precisa ter o script). Todo link
relativo de `AGENTS.md`, `CLAUDE.md`, `README.md` e `docs/*.md` precisa resolver. Exemplo de
violação em `kit-gates/violacoes/G14-doc-cita-comando-inexistente`.

**Commit:** ver o commit "harness: gate G14" no `git log -- scripts/gates.mjs`.
