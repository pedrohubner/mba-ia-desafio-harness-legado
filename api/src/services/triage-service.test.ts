import { describe, expect, it, vi } from 'vitest'
import { Ticket } from '../domain/ticket'
import { TicketRepository, TicketUpdate } from '../repositories/ticket-repository'
import { TicketClassifier, TriageService } from './triage-service'

function pendingTicket(id: string, title: string): Ticket {
  const now = new Date()
  return {
    id,
    title,
    description: 'descrição',
    status: 'open',
    category: null,
    priority: null,
    triageStatus: 'pending',
    customerId: 'c1',
    assigneeId: null,
    createdAt: now,
    updatedAt: now,
  }
}

describe('TriageService', () => {
  it('classifica os pendentes e marca failed quando a IA falha', async () => {
    const items = [pendingTicket('t1', 'Fatura'), pendingTicket('t2', 'Quebra')]
    const updates: [string, TicketUpdate][] = []
    const repo = {
      findPendingTriage: async () => items,
      update: async (id: string, data: TicketUpdate) => {
        updates.push([id, data])
        return items.find((t) => t.id === id)!
      },
    } as unknown as TicketRepository
    const classifier: TicketClassifier = {
      classify: async (t) => {
        if (t.title === 'Quebra') throw new Error('falhou')
        return { category: 'billing', priority: 'high' }
      },
    }
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    await new TriageService(repo, classifier).runOnce()
    log.mockRestore()
    expect(updates).toEqual([
      ['t1', { category: 'billing', priority: 'high', triageStatus: 'done' }],
      ['t2', { triageStatus: 'failed' }],
    ])
  })
})
