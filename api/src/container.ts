import { Config } from './config/env'
import { createAiClient } from './integrations/ai-client'
import { PrismaAttachmentRepository } from './repositories/attachment-repository'
import { PrismaHealthRepository } from './repositories/health-repository'
import { createPrismaClient } from './repositories/prisma'
import { PrismaReplyRepository } from './repositories/reply-repository'
import { PrismaStatsRepository } from './repositories/stats-repository'
import { PrismaTicketRepository } from './repositories/ticket-repository'
import { PrismaUserRepository } from './repositories/user-repository'
import { AttachmentService } from './services/attachment-service'
import { AuthService } from './services/auth-service'
import { HealthService } from './services/health-service'
import { StatsService } from './services/stats-service'
import { SuggestionService } from './services/suggestion-service'
import { TicketService } from './services/ticket-service'
import { TriageService } from './services/triage-service'

// Raiz de composição: o único lugar que liga configuração, repositórios, integrações e serviços.
// A API (src/main.ts) e o worker (src/jobs/triage-worker.ts) montam o que precisam a partir daqui.
export function buildContainer(config: Config) {
  const db = createPrismaClient(config.databaseUrl, config.nodeEnv)
  const ai = createAiClient(config.ai)
  const users = new PrismaUserRepository(db)
  const ticketRepository = new PrismaTicketRepository(db)

  const tickets = new TicketService(ticketRepository, new PrismaReplyRepository(db))
  return {
    auth: new AuthService(users),
    tickets,
    attachments: new AttachmentService(new PrismaAttachmentRepository(db), tickets, config.uploadDir),
    suggestions: new SuggestionService(tickets, users, ai),
    stats: new StatsService(new PrismaStatsRepository(db)),
    health: new HealthService(new PrismaHealthRepository(db)),
    triage: new TriageService(ticketRepository, ai),
  }
}
