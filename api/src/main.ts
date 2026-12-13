import { loadConfig } from './config/env'
import { buildContainer } from './container'
import { createApp } from './http/app'

const config = loadConfig()
const app = createApp(buildContainer(config), { corsOrigin: config.corsOrigin, jwtSecret: config.jwtSecret })

app.listen(config.port, () => {
  console.log(`API rodando na porta ${config.port} (CORS liberado para ${config.corsOrigin})`)
})
