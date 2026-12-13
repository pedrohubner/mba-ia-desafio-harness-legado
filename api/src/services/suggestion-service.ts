import { ForbiddenError } from '../domain/errors'
import { CurrentUser } from '../domain/ticket'
import { UserRepository } from '../repositories/user-repository'
import { TicketFinder } from './ticket-service'

// Porta para quem escreve a sugestão (a IA, real ou fake, em src/integrations/).
export interface ReplySuggester {
  suggestReply(input: { customerName: string; title: string; description: string }): Promise<string>
}

export class SuggestionService {
  constructor(
    private tickets: TicketFinder,
    private users: UserRepository,
    private suggester: ReplySuggester,
  ) {}

  async suggestReply(user: CurrentUser, ticketId: string) {
    if (user.role === 'customer') {
      throw new ForbiddenError('Só atendentes e admins podem pedir sugestão')
    }
    const ticket = await this.tickets.getById(user, ticketId)
    const customer = await this.users.findById(ticket.customerId)
    const customerName = customer ? customer.name : 'cliente'
    return this.suggester.suggestReply({ customerName, title: ticket.title, description: ticket.description })
  }
}
