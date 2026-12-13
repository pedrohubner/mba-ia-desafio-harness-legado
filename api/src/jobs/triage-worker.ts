import { loadConfig } from '../config/env'
import { buildContainer } from '../container'

const config = loadConfig()
const { triage } = buildContainer(config)

async function loop() {
  try {
    await triage.runOnce()
  } catch (err) {
    console.log('erro no worker', err)
  }
  setTimeout(loop, config.triageIntervalMs)
}

console.log(`worker de triagem rodando a cada ${config.triageIntervalMs}ms`)
loop()
