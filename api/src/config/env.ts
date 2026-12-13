import path from 'node:path'
import { z } from 'zod'

// Único lugar da API que lê process.env (gate G5). Os demais módulos recebem a configuração
// por parâmetro a partir de src/main.ts e src/jobs/triage-worker.ts.
const schema = z.object({
  DATABASE_URL: z.string().min(1),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  JWT_SECRET: z.string().min(1).default('dev-secret'),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  AI_MODE: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  UPLOAD_DIR: z.string().min(1).default('/tmp/balcao/uploads'),
  TRIAGE_INTERVAL_MS: z.coerce.number().int().positive().default(2000),
})

export type Config = {
  databaseUrl: string
  nodeEnv: 'development' | 'test' | 'production'
  port: number
  jwtSecret: string
  corsOrigin: string
  ai: { mode: 'fake' | 'openai'; apiKey?: string }
  uploadDir: string
  triageIntervalMs: number
}

export function loadConfig(source: Record<string, string | undefined> = process.env): Config {
  // Variável vazia no .env (ex.: OPENAI_API_KEY=) vale como ausente, como antes.
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ''))
  const env = schema.parse(cleaned)
  return {
    databaseUrl: env.DATABASE_URL,
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    jwtSecret: env.JWT_SECRET,
    corsOrigin: env.CORS_ORIGIN,
    ai: { mode: env.AI_MODE === 'openai' ? 'openai' : 'fake', apiKey: env.OPENAI_API_KEY },
    uploadDir: path.resolve(env.UPLOAD_DIR),
    triageIntervalMs: env.TRIAGE_INTERVAL_MS,
  }
}
