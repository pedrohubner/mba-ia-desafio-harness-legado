#!/usr/bin/env node
// Fluxo do avaliador (passos 1 a 10 do ENUNCIADO.md), sem navegador, numa cópia recém-clonada.
// Uso: node scripts/lib/fluxo-avaliador.mjs <pasta-da-copia-a> [--sem-kit]
// Cria a worktree ../copia-b ao lado da cópia A, sobe e derruba as duas e testa o hook com
// commits que devem ser bloqueados. Rode só num clone descartável: scripts/verificar-linux.sh
// faz isso dentro de um container Linux.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const A = path.resolve(process.argv[2] || '.')
const B = path.join(path.dirname(A), 'copia-b')
const semKit = process.argv.includes('--sem-kit')
const falhas = []

// Se o verificador cair no meio, as duas cópias não podem ficar no ar.
let derrubadas = false
process.on('exit', () => {
  if (derrubadas) return
  for (const copia of [B, A]) if (existsSync(path.join(copia, 'scripts/down.sh'))) spawnSync('bash', ['-c', './scripts/down.sh'], { cwd: copia, stdio: 'ignore' })
})
process.on('uncaughtException', (err) => {
  console.log(`[FALHOU] verificador interrompido: ${err.stack || err}`)
  process.exit(1)
})

function sh(cwd, cmd, { quiet = false } = {}) {
  const env = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' }
  const r = spawnSync('bash', ['-c', cmd], { cwd, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const out = `${r.stdout || ''}${r.stderr || ''}`
  if (!quiet) process.stdout.write(out.split('\n').map((l) => (l ? `    ${l}` : l)).join('\n'))
  return { code: r.status, out }
}

function passo(nome, ok, detalhe = '') {
  console.log(`${ok ? '[ok]    ' : '[FALHOU]'} ${nome}${detalhe ? `: ${detalhe}` : ''}`)
  if (!ok) falhas.push(nome)
}

function estado(copia) {
  const file = path.join(copia, '.balcao', 'state.env')
  const kv = {}
  if (existsSync(file)) for (const l of readFileSync(file, 'utf8').split('\n')) if (l.includes('=')) kv[l.slice(0, l.indexOf('='))] = l.slice(l.indexOf('=') + 1)
  return { ...kv, api: `http://localhost:${kv.API_PORT}`, web: `http://localhost:${kv.WEB_PORT}` }
}

// Repete em erro de rede: o fetch do Node reaproveita conexões keep-alive, e uma que a API já
// fechou por ociosidade dá ECONNRESET num POST, que ele não reenvia sozinho.
async function http(url, opts = {}) {
  for (let tentativa = 1; ; tentativa++) {
    try {
      const res = await fetch(url, { ...opts, keepalive: false, headers: { ...opts.headers, Connection: 'close' } })
      const text = await res.text()
      return { status: res.status, body: text ? JSON.parse(text) : null }
    } catch (err) {
      if (tentativa >= 3) throw err
      await new Promise((res) => setTimeout(res, 500))
    }
  }
}

async function login(api, email, password) {
  const r = await http(`${api}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  return r.status === 200 ? r.body.token : null
}

const CONTAS = [
  ['admin@balcao.dev', 'Admin@123'],
  ['agente@balcao.dev', 'Agente@123'],
  ['cliente@balcao.dev', 'Cliente@123'],
]

async function esperarTriagem(api, token, id) {
  for (let i = 0; i < 30; i++) {
    const r = await http(`${api}/api/tickets/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    if (r.body && r.body.triageStatus !== 'pending') return r.body
    await new Promise((res) => setTimeout(res, 500))
  }
  return null
}

async function criarChamado(api, token, title, description) {
  const r = await http(`${api}/api/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ title, description }),
  })
  return r.body
}

// 1. Subida num clone limpo, duas vezes seguidas, e login das contas da seed.
let r = sh(A, './scripts/up.sh')
passo('1. subida num clone limpo', r.code === 0 && /Front:/.test(r.out) && /API:/.test(r.out) && /Banco:/.test(r.out) && /Anexos:/.test(r.out))
r = sh(A, './scripts/up.sh', { quiet: true })
passo('1. segunda subida sem derrubar', r.code === 0, r.code === 0 ? '' : r.out.slice(-500))
const ea = estado(A)
const logins = await Promise.all(CONTAS.map(([e, p]) => login(ea.api, e, p)))
passo('1. contas da seed entram depois da segunda subida', logins.every(Boolean))
const front = await fetch(ea.web).then((x) => x.status).catch(() => 0)
passo('1. front da cópia A responde', front === 200, ea.web)

// 2. Segunda cópia numa worktree, com portas, banco e anexos próprios.
sh(A, `git worktree add -q ../copia-b`)
r = sh(B, './scripts/up.sh')
const eb = estado(B)
passo('2. subida da worktree copia-b', r.code === 0)
passo(
  '2. portas, banco e anexos diferentes',
  ea.API_PORT !== eb.API_PORT && ea.WEB_PORT !== eb.WEB_PORT && ea.DB_PORT !== eb.DB_PORT && ea.DB_NAME !== eb.DB_NAME && ea.UPLOAD_DIR !== eb.UPLOAD_DIR,
  `A ${ea.API_PORT}/${ea.WEB_PORT}/${ea.DB_PORT}, B ${eb.API_PORT}/${eb.WEB_PORT}/${eb.DB_PORT}`,
)
const viteB = existsSync(path.join(B, 'web/.env.local')) ? readFileSync(path.join(B, 'web/.env.local'), 'utf8') : ''
passo('2. front da B aponta para a API da B', viteB.includes(`VITE_API_URL=${eb.api}`))

// 3. Chamado na A triado, anexo só na pasta da A, lista da B sem o chamado da A, triagem na B.
const tokA = await login(ea.api, 'cliente@balcao.dev', 'Cliente@123')
const tokB = await login(eb.api, 'cliente@balcao.dev', 'Cliente@123')
const chamado = await criarChamado(ea.api, tokA, 'Fatura em dobro, urgente', 'Paguei duas vezes a mesma fatura.')
const triado = await esperarTriagem(ea.api, tokA, chamado.id)
passo('3. triagem na A em até 15 s', triado && triado.category === 'billing' && triado.priority === 'urgent', triado ? `${triado.category}/${triado.priority}` : 'não triou')
const form = new FormData()
form.append('file', new Blob(['nota de teste\n'], { type: 'text/plain' }), 'nota.txt')
const up = await http(`${ea.api}/api/tickets/${chamado.id}/attachments`, { method: 'POST', headers: { Authorization: `Bearer ${tokA}` }, body: form })
const naA = up.body && existsSync(path.join(ea.UPLOAD_DIR, up.body.storedName))
const naB = existsSync(eb.UPLOAD_DIR) && readdirSync(eb.UPLOAD_DIR).length > 0
passo('3. anexo na pasta da A e não na da B', up.status === 201 && naA && !naB)
const listaB = await http(`${eb.api}/api/tickets`, { headers: { Authorization: `Bearer ${tokB}` } })
passo('3. lista da B não mostra o chamado da A', !listaB.body.items.some((t) => t.id === chamado.id))
const chamadoB = await criarChamado(eb.api, tokB, 'Site fora do ar', 'O sistema não abre desde cedo.')
const triadoB = await esperarTriagem(eb.api, tokB, chamadoB.id)
passo('3. a B faz a triagem dos próprios chamados', triadoB && triadoB.triageStatus === 'done', triadoB ? `${triadoB.category}/${triadoB.priority}` : 'não triou')

// 4. Caixa-preta contra as duas cópias.
for (const [nome, copia] of [['A', A], ['B', B]]) {
  r = sh(copia, './scripts/blackbox.sh', { quiet: true })
  const m = r.out.match(/Tests\s+(\d+) passed \((\d+)\)/)
  passo(`4. caixa-preta contra a ${nome}`, r.code === 0 && !!m, m ? `${m[1]}/${m[2]}` : r.out.slice(-500))
}

// 5 e 6. Gates passam; o kit (G1 a G10 e as regras próprias) barra tudo.
r = sh(A, './scripts/gates.sh', { quiet: true })
passo('5. gates passam', r.code === 0, r.code === 0 ? '' : r.out.slice(-1500))
if (!semKit) {
  r = sh(A, 'bash kit-gates/verificar.sh . "./scripts/gates.sh"', { quiet: true })
  const resumo = r.out.match(/barrada: (\d+)/)
  passo('5 e 6. kit-gates barra todas as violações', r.code === 0 && /todas as violacoes foram barradas/.test(r.out), resumo ? `${resumo[1]} barradas` : r.out.slice(-1500))
}

// 7. Hook bloqueia erro de tipo e variável sem uso.
const testeHook = path.join(A, 'api/src/services/teste-hook.ts')
for (const [nome, conteudo] of [
  ['erro de tipo', "export const total: number = 'muitos'\n"],
  ['variável sem uso', 'export function f(): number {\n  const sobra = 1\n  return 2\n}\n'],
]) {
  writeFileSync(testeHook, conteudo)
  const antes = sh(A, 'git rev-parse HEAD', { quiet: true }).out.trim()
  r = sh(A, 'git add api/src/services/teste-hook.ts && git commit -q -m "teste do hook"', { quiet: true })
  const depois = sh(A, 'git rev-parse HEAD', { quiet: true }).out.trim()
  passo(`7. hook bloqueia commit com ${nome}`, r.code !== 0 && antes === depois && /commit bloqueado pelos gates/.test(r.out))
  sh(A, 'git reset -q', { quiet: true })
  rmSync(testeHook, { force: true })
}
const hook = readFileSync(path.join(A, '.githooks/pre-commit'), 'utf8')
passo('7. configuração do hook roda tipo e lint', /tsc --noEmit/.test(hook) && /eslint/.test(hook) && sh(A, 'git config core.hooksPath', { quiet: true }).out.trim() === '.githooks')

// 8. Sem supressões.
r = sh(A, 'git grep -n -E "eslint-disable|@ts-ignore|@ts-expect-error|@ts-nocheck" -- api/src web/src', { quiet: true })
passo('8. nenhuma supressão em api/src e web/src', r.out.trim() === '')

// 9. Derrubar a B não afeta a A; a B sobe de novo; derruba as duas.
r = sh(B, './scripts/down.sh', { quiet: true })
const saudeA = await http(`${ea.api}/api/health`).catch(() => ({ status: 0 }))
const restoB = sh(A, `ps -eo args | grep -F "${B}/" | grep -v grep`, { quiet: true }).out.trim()
passo('9. down da B não afeta a A e não deixa processo da B', r.code === 0 && saudeA.status === 200 && restoB === '', restoB)
r = sh(B, './scripts/up.sh', { quiet: true })
passo('9. a B sobe de novo', r.code === 0, r.code === 0 ? '' : r.out.slice(-800))
sh(B, './scripts/down.sh', { quiet: true })
sh(A, './scripts/down.sh', { quiet: true })
derrubadas = true
const resto = sh(A, `ps -eo args | grep -E "${path.dirname(A)}/copia-(a|b)/" | grep -v -e grep -e fluxo-avaliador`, { quiet: true }).out.trim()
const containers = sh(A, 'docker ps -q --filter name=balcao-copia', { quiet: true }).out.trim()
passo('9. down das duas não deixa processo nem container', resto === '' && containers === '', `${resto} ${containers}`.trim())

// 10. Documentação e incidentes.
const agentes = readFileSync(path.join(A, 'AGENTS.md'), 'utf8').replace(/\n$/, '').split('\n').length
passo('10. AGENTS.md com no máximo 60 linhas', agentes <= 60, `${agentes} linhas`)
passo('10. CLAUDE.md aponta para o AGENTS.md', readFileSync(path.join(A, 'CLAUDE.md'), 'utf8').includes('AGENTS.md'))
const hashes = [...readFileSync(path.join(A, 'docs/incidentes.md'), 'utf8').matchAll(/\*\*Commit:\*\* `([0-9a-f]{7,40})`/g)].map((m) => m[1])
const semHarness = hashes.filter((h) => !/scripts\/|\.githooks|eslint|cruiser|knip|AGENTS|docs\//.test(sh(A, `git show --stat --format= ${h}`, { quiet: true }).out))
passo('10. incidentes com commits que existem e mexem no harness', hashes.length >= 3 && semHarness.length === 0, `${hashes.length} incidentes${semHarness.length ? `, sem harness: ${semHarness}` : ''}`)

// 11. Pastas e entradas fixas.
r = sh(A, 'ls -d api/src/config api/src/domain api/src/http api/src/services api/src/repositories api/src/integrations api/src/main.ts api/src/jobs/triage-worker.ts web/src web/src/main.tsx', { quiet: true })
passo('11. pastas e entradas fixas no lugar', r.code === 0)

console.log(falhas.length ? `\n${falhas.length} passo(s) falharam:\n- ${falhas.join('\n- ')}` : '\nFluxo do avaliador: todos os passos passaram.')
process.exit(falhas.length ? 1 : 0)
