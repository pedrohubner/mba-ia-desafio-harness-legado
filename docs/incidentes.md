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
falha e ele improvisa. Depois, um segundo agente, que recebeu só o `AGENTS.md` (ver incidente 4)
e trabalhou sobre o commit `a2416ed`, tropeçou no mesmo link quebrado.

**Mudança no harness.** Nova regra G14 em `scripts/gates.mjs`, que roda no pre-commit. O
`AGENTS.md` tem no máximo 60 linhas. Todo caminho, `./scripts/...` e `npm ...` citado nele precisa
existir (o script precisa ser executável e o `package.json` precisa ter o script). Todo link
relativo de `AGENTS.md`, `CLAUDE.md`, `README.md` e `docs/*.md` precisa resolver. Exemplo de
violação em `kit-gates/violacoes/G14-doc-cita-comando-inexistente`.

**Commit:** `f9e93cd` (harness: gate G14 confere AGENTS.md ...).

## 3. Formato de saída do ESLint que não existe mais

**O que aconteceu.** Ao montar o `scripts/gates.mjs`, o agente chamou o ESLint com `-f unix`,
de memória. O ESLint 10 não tem mais esse formatador: a ferramenta saiu com erro e nenhuma linha
no formato esperado. Um runner que só procura linhas de violação na saída leria isso como "zero
violações" e deixaria G2 passar sem ter rodado.

**Mudança no harness.** Toda ferramenta roda com saída JSON (`eslint --format json`,
`vitest --reporter=json`, `depcruise --output-type json`, `knip --reporter json`) e o runner
interpreta essa estrutura em vez de procurar linhas na saída. Se o JSON não vem (o ESLint
quebrado devolve só a mensagem de erro), ou se a ferramenta sai com erro sem nenhuma violação
reconhecida, o runner registra uma violação na regra dela, por exemplo `G2 api  eslint não rodou:
<fim da mensagem de erro>`. Ferramenta quebrada reprova o gate, nunca aprova. O `kit-gates`
confere a linha de base e cada regra depois de qualquer mudança de configuração.

**Commit:** `9cfa369` (harness: gates G1-G13).

## 4. Agente novo estranhou o banco sujo e um exemplo inventado na documentação

**O que aconteceu.** Para testar o harness, um agente novo, que recebeu só uma tarefa e o
`AGENTS.md`, implementou um filtro de prioridade numa worktree separada (`copia-b-teste`, commit
`4fa88bb` na branch `harness-b`, que não vai para a `main`). Os gates e a caixa-preta passaram de
primeira, mas ele relatou duas coisas. A listagem tinha 60 chamados, e não os 3 da seed, porque
execuções anteriores da caixa-preta tinham gravado no banco da cópia, e nada avisava disso.
Além do link quebrado do incidente 2, o `docs/ambiente.md` dava `copia-b-caa3e0` como exemplo de
identificador, valor inventado pelo agente que escreveu o doc e diferente do real,
`copia-b-teste-caa3e0`.

**Mudança no harness.** O `./scripts/blackbox.sh` termina avisando quantos chamados ficaram no
banco da cópia e como voltar só à seed (`./scripts/down.sh --limpar && ./scripts/up.sh`). O
`AGENTS.md` diz isso ao lado do comando. O `docs/ambiente.md` descreve a regra do identificador
e manda ler o real na primeira linha de `./scripts/status.sh`, em vez de mostrar um valor de
exemplo.

**Commit:** `9745f3e` (harness: caixa-preta avisa que sujou o banco da cópia ...).
