import { describe, expect, it } from 'vitest'
import { StatsRepository, TicketCounts } from '../repositories/stats-repository'
import { StatsService } from './stats-service'

function repo(counts: TicketCounts): StatsRepository {
  return { countTickets: async () => counts }
}

describe('StatsService', () => {
  it('zera o que não aparece e chama de untriaged o que não tem categoria ou prioridade', async () => {
    const service = new StatsService(
      repo({
        byStatus: [{ status: 'open', count: 3 }],
        byCategory: [
          { category: 'billing', count: 2 },
          { category: null, count: 1 },
        ],
        byPriority: [{ priority: null, count: 3 }],
      }),
    )
    expect(await service.summary()).toEqual({
      byStatus: { open: 3, in_progress: 0, resolved: 0 },
      byCategory: { billing: 2, technical: 0, account: 0, other: 0, untriaged: 1 },
      byPriority: { low: 0, medium: 0, high: 0, urgent: 0, untriaged: 3 },
    })
  })
})
