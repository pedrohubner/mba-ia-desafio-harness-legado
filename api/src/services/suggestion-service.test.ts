import { describe, expect, it } from 'vitest'
import { ForbiddenError, NotFoundError } from '../domain/errors'
import { CurrentUser, Ticket, User } from '../domain/ticket'
import { UserRepository } from '../repositories/user-repository'
import { ReplySuggester, SuggestionService } from './suggestion-service'
import { TicketFinder } from './ticket-service'

const ticket = { id: 't1', customerId: 'c1', title: 'Erro no login', description: 'Não entra' } as Ticket

const tickets: TicketFinder = {
  getById: async (_user: CurrentUser, id: string) => {
    if (id !== ticket.id) throw new NotFoundError('Chamado não encontrado')
    return ticket
  },
}

function users(found: Partial<User> | null): UserRepository {
  return {
    findById: async () => (found ? (found as User) : null),
    findByEmail: async () => null,
    create: async () => {
      throw new Error('não usado')
    },
  }
}

const echo: ReplySuggester = { suggestReply: async (input) => `${input.customerName}|${input.title}` }
const agent: CurrentUser = { id: 'a1', role: 'agent' }

describe('SuggestionService', () => {
  it('monta a sugestão com o nome do cliente', async () => {
    const service = new SuggestionService(tickets, users({ name: 'Maria' }), echo)
    expect(await service.suggestReply(agent, 't1')).toBe('Maria|Erro no login')
  })

  it('usa "cliente" quando o cliente não existe mais', async () => {
    const service = new SuggestionService(tickets, users(null), echo)
    expect(await service.suggestReply(agent, 't1')).toBe('cliente|Erro no login')
  })

  it('recusa cliente antes de procurar o chamado', async () => {
    const service = new SuggestionService(tickets, users(null), echo)
    await expect(service.suggestReply({ id: 'c1', role: 'customer' }, 'nao-existe')).rejects.toBeInstanceOf(ForbiddenError)
    await expect(service.suggestReply(agent, 'nao-existe')).rejects.toBeInstanceOf(NotFoundError)
  })
})
