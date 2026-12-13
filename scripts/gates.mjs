#!/usr/bin/env node
// Gates do Balcão: roda todas as verificações (sem parar na primeira falha) e termina com
// uma linha por violação no formato "<ID> <arquivo> [detalhe]". Sai com 1 se houver violação.
//
// Uso: node scripts/gates.mjs [--only G1,G2] [--verbose]
//
// Regras: docs/gates.md. Ferramentas: tsc (G1), eslint (G2 e redes de G4-G8), vitest (G3),
// dependency-cruiser (G4-G9, G13), knip (G10) e as buscas de texto deste arquivo (G5, G11, G12).
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const verbose = args.includes('--verbose')
const onlyArg = args.find((a) => a.startsWith('--only'))
const only = onlyArg
  ? new Set((onlyArg.includes('=') ? onlyArg.split('=')[1] : args[args.indexOf(onlyArg) + 1] || '').split(',').filter(Boolean))
  : null

const SOURCE_EXT = /\.(ts|tsx|js|jsx|mts|cts|mjs|cjs)$/
const TMP = mkdtempSync(path.join(tmpdir(), 'balcao-gates-'))

// ---------------------------------------------------------------------------------------------
// utilitários

function run(cwd, bin, binArgs) {
  return new Promise((resolve) => {
    const started = Date.now()
    const binPath = path.join(ROOT, cwd, 'node_modules', '.bin', bin)
    if (!existsSync(binPath)) {
      resolve({ code: 127, stdout: '', stderr: `${bin} não instalado em ${cwd}/ (rode ./scripts/up.sh ou npm ci em ${cwd}/)`, ms: 0 })
      return
    }
    const child = spawn(binPath, binArgs, {
      cwd: path.join(ROOT, cwd),
      env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('error', (err) => resolve({ code: 1, stdout, stderr: stderr + String(err), ms: Date.now() - started }))
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr, ms: Date.now() - started }))
  })
}

function rel(pkg, file) {
  const abs = path.isAbsolute(file) ? file : path.join(ROOT, pkg, file)
  return path.relative(ROOT, abs).split(path.sep).join('/')
}

function parseJson(text) {
  const start = text.indexOf('{') === -1 ? text.indexOf('[') : Math.min(...['{', '['].map((c) => text.indexOf(c)).filter((i) => i >= 0))
  if (start < 0) return null
  try {
    return JSON.parse(text.slice(start))
  } catch {
    return null
  }
}

function toolFailure(rule, pkg, result, what) {
  const tail = `${result.stderr}\n${result.stdout}`.trim().split('\n').slice(-3).join(' | ')
  return { rule, file: pkg, detail: `${what} não rodou: ${tail.slice(0, 300)}`, toolFailure: true }
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === '.git') continue
    const full = path.join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) walk(full, out)
    else if (SOURCE_EXT.test(name)) out.push(full)
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// verificações

async function tsc(pkg) {
  const r = await run(pkg, 'tsc', ['--noEmit', '--pretty', 'false', '-p', 'tsconfig.json'])
  const violations = []
  for (const line of r.stdout.split('\n')) {
    const m = line.match(/^(.+?)\(\d+,\d+\): error (TS\d+): (.*)$/)
    if (m) violations.push({ rule: 'G1', file: rel(pkg, m[1]), detail: `${m[2]} ${m[3]}` })
    else if (/error TS\d+/.test(line)) violations.push({ rule: 'G1', file: pkg, detail: line.trim() })
  }
  if (r.code !== 0 && violations.length === 0) violations.push(toolFailure('G1', pkg, r, 'tsc'))
  return { ms: r.ms, violations }
}

async function eslint(pkg) {
  const r = await run(pkg, 'eslint', ['.', '--no-inline-config', '--max-warnings', '0', '--format', 'json'])
  const report = parseJson(r.stdout)
  if (!Array.isArray(report)) return { ms: r.ms, violations: [toolFailure('G2', pkg, r, 'eslint')] }
  const violations = []
  for (const file of report) {
    for (const m of file.messages) {
      const tag = m.message.match(/\[(G\d+)\]/)
      const rule = tag ? tag[1] : m.ruleId === '@typescript-eslint/ban-ts-comment' ? 'G12' : 'G2'
      violations.push({ rule, file: rel(pkg, file.filePath), detail: `${m.ruleId || 'parse'}:${m.line} ${m.message.replace(/\s*\[G\d+\]\s*/, ' ').trim()}` })
    }
  }
  return { ms: r.ms, violations }
}

async function vitest(pkg) {
  const out = path.join(TMP, `vitest-${pkg}.json`)
  const r = await run(pkg, 'vitest', ['run', '--reporter=json', `--outputFile=${out}`])
  const report = existsSync(out) ? parseJson(readFileSync(out, 'utf8')) : null
  if (!report) return { ms: r.ms, violations: [toolFailure('G3', pkg, r, 'vitest')] }
  const violations = []
  for (const suite of report.testResults || []) {
    if (suite.status === 'passed') continue
    const failed = (suite.assertionResults || []).filter((a) => a.status === 'failed').map((a) => a.title)
    const detail = failed.length ? `falhou: ${failed.join('; ')}` : (suite.message || 'suíte falhou').split('\n')[0]
    violations.push({ rule: 'G3', file: rel(pkg, suite.name), detail: detail.slice(0, 300) })
  }
  if (report.numTotalTestSuites === 0) violations.push({ rule: 'G3', file: pkg, detail: 'nenhum teste unitário encontrado' })
  if (r.code !== 0 && violations.length === 0) violations.push(toolFailure('G3', pkg, r, 'vitest'))
  return { ms: r.ms, violations }
}

async function depcruise(pkg, targets) {
  const r = await run(pkg, 'depcruise', [...targets, '--config', '.dependency-cruiser.json', '--output-type', 'json'])
  const report = parseJson(r.stdout)
  if (!report || !report.summary) return { ms: r.ms, violations: [toolFailure('G4', pkg, r, 'dependency-cruiser')] }
  const violations = []
  for (const v of report.summary.violations) {
    const rule = v.rule.name.split('-')[0]
    if (v.cycle && v.cycle.length) {
      const names = v.cycle.map((c) => (typeof c === 'string' ? c : c.name))
      const chain = [v.from, ...names].join(' -> ')
      for (const mod of new Set([v.from, ...names])) violations.push({ rule, file: rel(pkg, mod), detail: `ciclo: ${chain}` })
    } else {
      violations.push({ rule, file: rel(pkg, v.from), detail: `importa ${v.to}` })
    }
  }
  return { ms: r.ms, violations }
}

const KNIP_DEP_TYPES = {
  dependencies: 'dependência declarada sem uso',
  devDependencies: 'devDependency declarada sem uso',
  optionalPeerDependencies: 'peerDependency opcional sem uso',
  unlisted: 'usada mas não declarada no package.json',
  binaries: 'binário usado mas não declarado',
  unresolved: 'import que não resolve',
}
const KNIP_EXPORT_TYPES = ['exports', 'types', 'nsExports', 'nsTypes', 'enumMembers', 'namespaceMembers', 'duplicates']

async function knip(pkg) {
  const r = await run(pkg, 'knip', ['--reporter', 'json', '--no-progress'])
  const report = parseJson(r.stdout)
  if (!report || !Array.isArray(report.issues)) return { ms: r.ms, violations: [toolFailure('G10', pkg, r, 'knip')] }
  const violations = []
  for (const issue of report.issues) {
    const file = rel(pkg, issue.file)
    for (const f of [].concat(report.files || [])) if (f === issue.file) violations.push({ rule: 'G10', file, detail: 'arquivo sem uso' })
    if (Array.isArray(issue.files) && issue.files.length) violations.push({ rule: 'G10', file, detail: 'arquivo sem uso' })
    for (const [type, label] of Object.entries(KNIP_DEP_TYPES)) {
      for (const item of issue[type] || []) violations.push({ rule: 'G10', file, detail: `${item.name} (${label})` })
    }
    for (const type of KNIP_EXPORT_TYPES) {
      for (const item of issue[type] || []) {
        const name = Array.isArray(item) ? item.map((i) => i.name).join(', ') : item.name
        violations.push({ rule: 'G10', file, detail: `${type} sem uso: ${name}` })
      }
    }
  }
  if (r.code !== 0 && violations.length === 0) violations.push(toolFailure('G10', pkg, r, 'knip'))
  return { ms: r.ms, violations }
}

// Buscas de texto: pegam formas que escapam da análise por AST (G5) e as regras próprias G11 e G12.
const TEXT_RULES = [
  {
    rule: 'G5',
    scope: ['api/src'],
    except: 'api/src/config/',
    pattern: /\bprocess\s*(\?\.)?\s*(\.\s*env\b|\[\s*['"`]env['"`]\s*\])/,
    detail: 'process.env fora de api/src/config/',
  },
  {
    rule: 'G5',
    scope: ['web/src'],
    except: 'web/src/config/',
    pattern: /\bimport\s*\.\s*meta\s*(\?\.)?\s*(\.\s*env\b|\[\s*['"`]env['"`]\s*\])/,
    detail: 'import.meta.env fora de web/src/config/',
  },
  {
    rule: 'G11',
    scope: ['api/src', 'web/src'],
    except: /^(api|web)\/src\/config\//,
    pattern: /\blocalhost\b|\b127\.0\.0\.1\b|\b0\.0\.0\.0\b|\[::1?\]|\b(4000|5173|5432)\b|(['"`]|\s)\/tmp\b/,
    detail: 'endereço fixo (host local, porta 4000/5173/5432 ou /tmp) fora de config/',
  },
  {
    rule: 'G12',
    scope: ['api', 'web'],
    except: null,
    pattern: /eslint-disable|eslint-enable|\/\*\s*eslint\s|\/\*\s*global\s|@ts-ignore|@ts-expect-error|@ts-nocheck|@public\b|@beta\b|@alias\b|@internal\b/,
    detail: 'comentário de supressão (eslint-disable, @ts-ignore, @ts-expect-error, @ts-nocheck ou tag @public/@beta/@alias/@internal do knip)',
  },
]

async function textRules() {
  const started = Date.now()
  const violations = []
  for (const tr of TEXT_RULES) {
    for (const dir of tr.scope) {
      for (const abs of walk(path.join(ROOT, dir))) {
        const file = path.relative(ROOT, abs).split(path.sep).join('/')
        if (tr.except && (typeof tr.except === 'string' ? file.startsWith(tr.except) : tr.except.test(file))) continue
        const lines = readFileSync(abs, 'utf8').split('\n')
        lines.forEach((line, i) => {
          if (tr.pattern.test(line)) violations.push({ rule: tr.rule, file, detail: `linha ${i + 1}: ${tr.detail}` })
        })
      }
    }
  }
  return { ms: Date.now() - started, violations }
}

// G14: a documentação para agentes não pode mentir. O AGENTS.md tem no máximo 60 linhas, todo
// caminho e comando que ele cita existe, e todo link relativo dos .md da raiz e de docs/ resolve.
const AGENTS_MAX_LINES = 60
const TOP_LEVEL = /^(\.\/)?(api|web|scripts|docs|blackbox|kit-gates|\.githooks)\//

function isGenerated(relPath) {
  // Caminhos que o up.sh cria (api/.env, web/.env.local, .balcao/) são ignorados pelo git.
  return spawnSync('git', ['check-ignore', '-q', '--no-index', relPath], { cwd: ROOT }).status === 0
}

function checkCitedPath(file, lineNo, token, violations) {
  const clean = token.replace(/^\.\//, '').replace(/[#?].*$/, '')
  if (!clean || existsSync(path.join(ROOT, clean)) || isGenerated(clean)) return
  violations.push({ rule: 'G14', file, detail: `linha ${lineNo}: cita ${token}, que não existe` })
}

function checkCitedCommand(file, lineNo, cmd, violations) {
  // "./scripts/x.sh --flag" precisa existir e ser executável; "cd pasta && npm test|run x" precisa do script.
  for (const part of cmd.split('&&').map((p) => p.trim())) {
    const script = part.match(/^\.\/(\S+)/)
    if (script) {
      const abs = path.join(ROOT, script[1])
      let ok = existsSync(abs)
      if (ok) ok = (statSync(abs).mode & 0o111) !== 0
      if (!ok) violations.push({ rule: 'G14', file, detail: `linha ${lineNo}: o comando ${part} não existe ou não é executável` })
    }
  }
  // Sem "cd pasta &&", o npm roda na raiz da cópia, que não tem package.json.
  const npm = cmd.match(/^(?:cd\s+(\S+)\s*&&\s*)?npm\s+(?:run\s+(\S+)|(test))\b/)
  if (npm) {
    const dir = npm[1] || '.'
    const pkgFile = path.join(ROOT, dir, 'package.json')
    const name = npm[2] || npm[3]
    const scripts = existsSync(pkgFile) ? JSON.parse(readFileSync(pkgFile, 'utf8')).scripts || {} : {}
    if (!scripts[name]) violations.push({ rule: 'G14', file, detail: `linha ${lineNo}: ${dir === '.' ? 'a raiz' : dir + '/package.json'} não tem o script "${name}"` })
  }
}

async function docsCheck() {
  const started = Date.now()
  const violations = []
  const agents = path.join(ROOT, 'AGENTS.md')
  if (!existsSync(agents)) {
    violations.push({ rule: 'G14', file: 'AGENTS.md', detail: 'o AGENTS.md não existe' })
  } else {
    const lines = readFileSync(agents, 'utf8').replace(/\n$/, '').split('\n')
    if (lines.length > AGENTS_MAX_LINES) {
      violations.push({ rule: 'G14', file: 'AGENTS.md', detail: `tem ${lines.length} linhas (máximo ${AGENTS_MAX_LINES})` })
    }
    lines.forEach((line, i) => {
      for (const [, code] of line.matchAll(/`([^`]+)`/g)) {
        if (/^(\.\/|cd\s|npm\s)/.test(code)) {
          checkCitedCommand('AGENTS.md', i + 1, code, violations)
          continue
        }
        const first = code.split(/\s+/)[0]
        if (TOP_LEVEL.test(first) || /^[\w./-]+\.md$/.test(first)) checkCitedPath('AGENTS.md', i + 1, first, violations)
      }
    })
  }
  const mdFiles = ['AGENTS.md', 'CLAUDE.md', 'README.md']
  const docsDir = path.join(ROOT, 'docs')
  if (existsSync(docsDir)) for (const f of readdirSync(docsDir)) if (f.endsWith('.md')) mdFiles.push(`docs/${f}`)
  for (const md of mdFiles) {
    const abs = path.join(ROOT, md)
    if (!existsSync(abs)) continue
    readFileSync(abs, 'utf8').split('\n').forEach((line, i) => {
      for (const [, target] of line.matchAll(/\]\(([^)\s]+)\)/g)) {
        if (/^([a-z]+:|#)/i.test(target)) continue
        const resolved = path.relative(ROOT, path.resolve(path.dirname(abs), target.replace(/#.*$/, ''))).split(path.sep).join('/')
        if (!existsSync(path.join(ROOT, resolved)) && !isGenerated(resolved)) {
          violations.push({ rule: 'G14', file: md, detail: `linha ${i + 1}: link para ${target}, que não existe` })
        }
      }
    })
  }
  return { ms: Date.now() - started, violations }
}

// ---------------------------------------------------------------------------------------------

const CHECKS = [
  { name: 'tipos api (tsc)', rules: ['G1'], fn: () => tsc('api') },
  { name: 'tipos web (tsc)', rules: ['G1'], fn: () => tsc('web') },
  { name: 'lint api (eslint)', rules: ['G2', 'G4', 'G5', 'G6', 'G7', 'G12'], fn: () => eslint('api') },
  { name: 'lint web (eslint)', rules: ['G2', 'G5', 'G8', 'G12'], fn: () => eslint('web') },
  { name: 'testes unitários api (vitest)', rules: ['G3'], fn: () => vitest('api') },
  { name: 'dependências api (dependency-cruiser)', rules: ['G4', 'G5', 'G6', 'G7', 'G9', 'G13'], fn: () => depcruise('api', ['src']) },
  { name: 'dependências web (dependency-cruiser)', rules: ['G8', 'G9'], fn: () => depcruise('web', ['src', 'vite.config.ts']) },
  { name: 'código morto api (knip)', rules: ['G10'], fn: () => knip('api') },
  { name: 'código morto web (knip)', rules: ['G10'], fn: () => knip('web') },
  { name: 'buscas de texto (env, endereços fixos, supressões)', rules: ['G5', 'G11', 'G12'], fn: textRules },
  { name: 'documentação para agentes (AGENTS.md e links)', rules: ['G14'], fn: docsCheck },
]

async function pool(items, size, worker) {
  const results = new Array(items.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        results[i] = await worker(items[i])
      }
    }),
  )
  return results
}

const selected = CHECKS.filter((c) => !only || c.rules.some((r) => only.has(r)))
console.log(`Gates do Balcão: ${selected.length} verificações${only ? ` (só ${[...only].join(', ')})` : ''}\n`)

const results = await pool(selected, 4, async (check) => {
  let result
  try {
    result = await check.fn()
  } catch (err) {
    result = { ms: 0, violations: [{ rule: check.rules[0], file: '-', detail: `erro no gate: ${err.message}` }] }
  }
  // Ferramenta que não rodou reprova sempre, mesmo com --only de outra regra da mesma verificação.
  if (only) result.violations = result.violations.filter((v) => v.toolFailure || only.has(v.rule))
  const mark = result.violations.length ? 'FALHOU' : 'ok'
  console.log(`[${mark}] ${check.name} (${(result.ms / 1000).toFixed(1)}s)${result.violations.length ? `: ${result.violations.length} violação(ões)` : ''}`)
  if (verbose) for (const v of result.violations) console.log(`        ${v.rule} ${v.file}  ${v.detail}`)
  return result
})
rmSync(TMP, { recursive: true, force: true })

const seen = new Set()
const all = results
  .flatMap((r) => r.violations)
  .filter((v) => {
    const key = `${v.rule}|${v.file}|${v.detail}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  .sort((a, b) => Number(a.rule.slice(1)) - Number(b.rule.slice(1)) || a.file.localeCompare(b.file))

if (all.length === 0) {
  console.log('\nGates passaram: nenhuma violação.')
  process.exit(0)
}
console.log(`\nViolações (${all.length}):`)
for (const v of all) console.log(`${v.rule} ${v.file}  ${v.detail}`)
console.log('\nRegras e como corrigir: docs/gates.md')
process.exit(1)
