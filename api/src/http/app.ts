import express from 'express'
import cors from 'cors'
import { AttachmentService } from '../services/attachment-service'
import { AuthService } from '../services/auth-service'
import { HealthService } from '../services/health-service'
import { StatsService } from '../services/stats-service'
import { SuggestionService } from '../services/suggestion-service'
import { TicketService } from '../services/ticket-service'
import { errorHandler, notFoundHandler } from './errors'
import { createAuth } from './middlewares/auth'
import { attachmentRoutes } from './routes/attachments'
import { authRoutes } from './routes/auth'
import { healthRoutes } from './routes/health'
import { statsRoutes } from './routes/stats'
import { ticketRoutes } from './routes/tickets'

export type AppServices = {
  auth: AuthService
  tickets: TicketService
  attachments: AttachmentService
  suggestions: SuggestionService
  stats: StatsService
  health: HealthService
}

export type AppOptions = {
  corsOrigin: string
  jwtSecret: string
}

// A camada HTTP só conhece serviços: quem cria repositórios e serviços é src/container.ts.
export function createApp(services: AppServices, options: AppOptions) {
  const app = express()
  const auth = createAuth(options.jwtSecret)

  app.use(cors({ origin: options.corsOrigin }))
  app.use(express.json())

  app.use('/api/health', healthRoutes(services.health))
  app.use('/api/auth', authRoutes(services.auth, auth))
  app.use('/api/tickets', ticketRoutes(services, auth))
  app.use('/api/attachments', attachmentRoutes(services.attachments, auth))
  app.use('/api/stats', statsRoutes(services.stats, auth))

  app.use(notFoundHandler)
  app.use(errorHandler)
  return app
}
