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
`AGENTS.md`, implementou um filtro de prioridade numa worktree separada (`copia-b-teste`, numa branch
local descartável que não foi publicada). Os gates e a caixa-preta passaram de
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

## 5. A subida parava no Linux com `Argument list too long`

**O que aconteceu.** O avaliador rodou `./scripts/up.sh` num clone limpo no Linux e a subida
parou na linha 24. Para saber se precisava rodar `npm ci`, o agente calculava o hash do
`package-lock.json` passando o conteúdo inteiro do arquivo como argumento:
`node helpers.mjs hash "$(cat api/package-lock.json)"`. O arquivo da API tem 209 KiB, e o Linux
aceita no máximo 128 KiB por argumento (`MAX_ARG_STRLEN`). O macOS aceita, então todos os testes
locais, inclusive o do clone limpo, passaram. O agente nunca tinha subido o projeto num Linux.

**Mudança no harness.** O `helpers.mjs` ganhou `hash-file <arquivo>`, que lê o arquivo dentro do
Node, e o `up.sh` usa esse comando. O comentário do `hash` avisa que ele é só para textos curtos.
A causa de fundo era testar só no sistema do agente, e isso também mudou: o novo
`./scripts/verificar-linux.sh` clona o commit num container Linux descartável e roda lá o fluxo
inteiro do avaliador (`scripts/lib/fluxo-avaliador.mjs`). O `AGENTS.md` manda rodá-lo depois de
mexer em `scripts/`, no compose ou no hook. Ele reproduziu esse erro antes da correção e achou
o incidente 6.

**Commit:** `ea6f148` (harness: up.sh não passa o package-lock.json pela linha de comando ...).

## 6. No Linux mínimo, o `down.sh` não encerrava nada

**O que aconteceu.** Com o incidente 5 corrigido, a primeira execução do
`./scripts/verificar-linux.sh` mostrou outra falha que só existe fora do macOS. O agente
reconhecia os processos da cópia com `ps -o command= -p <pid>`, mas o `ps` do busybox (Alpine e
imagens mínimas) não aceita `-p` nem o campo `command`. A verificação sempre falhava: o `up.sh`
dava o worker como fora do ar, uma segunda subida não encerrava os processos da primeira, que
ficavam duplicados em outras portas, e o `down.sh` não derrubava nada.

**Mudança no harness.** O `owned_pid` (em `scripts/lib/common.sh`) lê a linha de comando de
`/proc/<pid>/cmdline` no Linux e usa `ps -o args=` só no macOS. O passo 9 do
`fluxo-avaliador.mjs` confere que, depois do `down.sh` das duas cópias, não sobra nenhum processo
nem container.

**Commit:** `03fe382` (harness: down.sh e up.sh reconhecem os próprios processos no Linux sem procps).

## 7. Ctrl-C no meio da subida deixava a API órfã, e a subida dava sucesso com o worker caído

**O que aconteceu.** O agente só tinha testado o caminho feliz da subida. Quando o usuário pediu
para avaliar os cenários de erro, o agente provocou as falhas uma a uma, e quatro estavam mal
tratadas. Um Ctrl-C logo depois de a API iniciar deixava o processo órfão: o `up.sh` só gravava
os pids depois de iniciar os três processos, e o `down.sh` só encerrava o que estava no
`state.env`. Duas subidas ao mesmo tempo na mesma cópia disputavam o `.git/config`, e uma delas
morria com um erro cru do Git. Uma API que quebrava ao iniciar levava 98 s para a subida
desistir, porque o `tsx watch` continua vivo esperando mudança de arquivo. Um worker que caía logo
depois de anunciar que estava rodando passava como no ar.

**Mudança no harness.** No `up.sh`, cada pid vai para o `state.env` assim que o processo existe.
Além disso, o `down.sh` e o `up.sh` também acham os processos da cópia pela linha de comando.
Uma trava por cópia (`.balcao/lock`) faz uma subida esperar a outra. A subida desiste assim que
o log mostra um erro não tratado e põe o erro na tela. Os cenários viraram um teste:
`scripts/lib/cenarios-de-erro.sh` provoca cada um numa cópia descartável, com 17 verificações.
Ele roda pelo `./scripts/verificar-erros.sh` e pelo `./scripts/verificar-linux.sh --erros`, que
o `AGENTS.md` manda usar depois de mexer em `scripts/`. Contra os scripts anteriores, ele falha
nos casos acima.

**Commit:** `019433b` (harness: up.sh e down.sh tratam Ctrl-C, subidas simultâneas e processos que caem).

## 8. Numa pasta com espaço no nome, a subida quebrava

**O que aconteceu.** Depois dos cenários de erro do incidente 7, o usuário perguntou se não
haveria outros erros. O agente listou as falhas prováveis que ainda não tinham teste e as
incluiu no `cenarios-de-erro.sh`, rodando a cópia numa pasta com espaço e acento no nome. A
primeira rodada achou um bug que nenhum teste anterior pegava, porque todos usavam caminhos sem
espaço. O `state.env` guardava `UPLOAD_DIR=<caminho da cópia>` sem aspas e era lido com `.`
(executado), então o caminho `.../cópia e/.balcao/uploads` virava um comando. A subida, o
`status.sh` e uma segunda subida falhavam. Corrigido isso, a segunda rodada achou outro: no
macOS, fora de um locale UTF-8 (o padrão num shell não interativo), o `ps` imprime `cópia` como
`cM-CM-3pia`. A cópia não reconhecia os próprios processos: a subida dava o worker como fora do
ar e o `status.sh` mostrava tudo parado. A mesma revisão achou três tratamentos fracos:
- Docker sem permissão no Linux dava a dica errada ("abra o Docker Desktop").
- Falhas de Postgres, migrations e seed não mostravam o erro na tela.
- O `status.sh` dava como "rodando" uma API ou worker que tinham caído depois da subida.

**Mudança no harness.** O `load_state` (em `scripts/lib/common.sh`) lê o `state.env` linha a
linha e só aceita portas e pids numéricos, sem executar nada. No macOS, o `ps` roda com
`LC_ALL=en_US.UTF-8`. O `require_docker` mostra o erro
do Docker e, para `permission denied`, o comando do grupo `docker`. O `up.sh` mostra o fim do
log do Postgres, das migrations e da seed. Quando uma migration falha no meio, ele explica como
recriar o banco. O `status.sh` testa se a API e o front respondem e se o worker tem erro no log
depois da última mensagem de início. O `cenarios-de-erro.sh` ganhou esses casos, a porta tomada
no meio da subida e o `gates.sh`, e o `verificar-erros.sh` e o `verificar-linux.sh --erros`
passaram a rodá-lo numa pasta com espaço e acento.

**Commit:** `e308d59` (harness: caminho com espaço, Docker sem permissão e falhas do banco e de processos que caem).
