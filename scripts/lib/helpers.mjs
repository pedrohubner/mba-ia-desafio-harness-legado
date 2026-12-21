#!/usr/bin/env node
// Utilitários de scripts/up.sh e scripts/down.sh que precisam funcionar igual no macOS e no
// Linux sem depender de lsof, curl, setsid ou sed -i. Uso: node scripts/lib/helpers.mjs <comando> ...
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import net from 'node:net'

const [command, ...args] = process.argv.slice(2)

function tryConnect(host, port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port })
    socket.setTimeout(500)
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('timeout', () => {
      socket.destroy()
      resolve(false)
    })
    socket.once('error', () => resolve(false))
  })
}

function tryListen(host, port) {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.once('error', (err) => {
      // Sem IPv6 na máquina não é conflito de porta.
      resolve(err.code === 'EAFNOSUPPORT' || err.code === 'EADDRNOTAVAIL')
    })
    server.listen({ host, port, exclusive: true }, () => server.close(() => resolve(true)))
  })
}

// Porta livre = ninguém atende nela (nem processo de outro usuário, como o docker-proxy)
// e dá para abrir um servidor nela em todos os endereços locais.
async function isFree(port) {
  for (const host of ['127.0.0.1', '::1']) if (await tryConnect(host, port)) return false
  for (const host of ['0.0.0.0', '::', '127.0.0.1', '::1']) if (!(await tryListen(host, port))) return false
  return true
}

async function waitHttp(url, seconds) {
  const deadline = Date.now() + seconds * 1000
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) })
      if (res.ok) return true
    } catch {
      // ainda subindo
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  return false
}

const commands = {
  // hash <texto>: 6 primeiros caracteres do sha256, para identificar a cópia pelo caminho.
  // Só para textos curtos: no Linux um argumento tem no máximo 128 KiB (MAX_ARG_STRLEN).
  hash: async ([text]) => console.log(createHash('sha256').update(text).digest('hex').slice(0, 6)),

  // hash-file <arquivo>: sha256 do conteúdo, lido aqui dentro. Conteúdo de arquivo nunca vai
  // pela linha de comando (o package-lock.json da API passa de 128 KiB e o Linux recusa).
  'hash-file': async ([file]) => console.log(createHash('sha256').update(readFileSync(file)).digest('hex')),

  // port-free <porta>: sai com 0 se a porta está livre.
  'port-free': async ([port]) => process.exit((await isFree(Number(port))) ? 0 : 1),

  // port-pick <preferida> <início> <quantidade> [ocupadas...]: imprime a primeira porta livre,
  // tentando a preferida antes (a mesma da subida anterior desta cópia).
  'port-pick': async ([preferred, start, count, ...taken]) => {
    const skip = new Set(taken.map(Number))
    const candidates = [Number(preferred) || 0]
    for (let p = Number(start); p < Number(start) + Number(count); p++) candidates.push(p)
    for (const port of candidates) {
      if (port > 0 && !skip.has(port) && (await isFree(port))) {
        console.log(port)
        return
      }
    }
    console.error(`nenhuma porta livre entre ${start} e ${Number(start) + Number(count) - 1}`)
    process.exit(1)
  },

  // wait-http <url> <segundos>: espera a URL responder 2xx.
  'wait-http': async ([url, seconds]) => process.exit((await waitHttp(url, Number(seconds))) ? 0 : 1),

  // env-set <arquivo> CHAVE=valor ...: cria ou atualiza as chaves, mantendo o resto do arquivo.
  'env-set': async ([file, ...pairs]) => {
    const lines = existsSync(file) ? readFileSync(file, 'utf8').replace(/\n$/, '').split('\n') : []
    for (const pair of pairs) {
      const key = pair.slice(0, pair.indexOf('='))
      const index = lines.findIndex((l) => l.startsWith(`${key}=`))
      if (index >= 0) lines[index] = pair
      else lines.push(pair)
    }
    writeFileSync(file, `${lines.join('\n')}\n`)
  },

  // spawn <log> <cwd>: inicia, destacado e num grupo de processos próprio (para o down.sh
  // encerrar o grupo inteiro), o comando em BALCAO_SPAWN (array JSON), com saída no log, e
  // imprime o pid. O comando vem por variável e não por argumento porque o Node interpreta
  // --env-file em qualquer posição da linha de comando, até depois do nome do script.
  spawn: async ([log, cwd]) => {
    const [cmd, ...cmdArgs] = JSON.parse(process.env.BALCAO_SPAWN || '[]')
    const env = { ...process.env }
    delete env.BALCAO_SPAWN
    const out = openSync(log, 'a')
    const child = spawn(cmd, cmdArgs, { cwd, detached: true, stdio: ['ignore', out, out], env })
    // Comando inexistente só aparece como evento 'error', depois do spawn() retornar.
    await new Promise((resolve, reject) => child.once('spawn', resolve).once('error', reject))
    child.unref()
    console.log(child.pid)
  },
}

if (!commands[command]) {
  console.error(`comando desconhecido: ${command}`)
  process.exit(2)
}
// Erro esperado (arquivo que falta, comando que não existe) sai como uma linha, sem stack.
try {
  await commands[command](args)
} catch (err) {
  console.error(`erro: ${command}: ${err.message}`)
  process.exit(1)
}
