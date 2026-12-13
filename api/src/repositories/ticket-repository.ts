import { Ticket, TicketStatus, TicketWithDetails } from '../domain/ticket'
import { Database } from './prisma'

export type TicketFilter = {
  customerId?: string
  status?: TicketStatus
}

export type NewTicket = { title: string; description: string; customerId: string }

export type TicketUpdate = Partial<Pick<Ticket, 'status' | 'assigneeId' | 'category' | 'priority' | 'triageStatus'>>

export interface TicketRepository {
  create(data: NewTicket): Promise<Ticket>
  findById(id: string): Promise<Ticket | null>
  findByIdWithDetails(id: string): Promise<TicketWithDetails | null>
  list(filter: TicketFilter, page: number, pageSize: number): Promise<{ items: Ticket[]; total: number }>
  findPendingTriage(limit: number): Promise<Ticket[]>
  update(id: string, data: TicketUpdate): Promise<Ticket>
}

export class PrismaTicketRepository implements TicketRepository {
  constructor(private readonly db: Database) {}

  create(data: NewTicket) {
    return this.db.ticket.create({ data })
  }

  findById(id: string) {
    return this.db.ticket.findUnique({ where: { id } })
  }

  findByIdWithDetails(id: string) {
    return this.db.ticket.findUnique({
      where: { id },
      include: {
        replies: {
          orderBy: { createdAt: 'asc' },
          include: { author: { select: { id: true, name: true, role: true } } },
        },
        attachments: { orderBy: { createdAt: 'asc' } },
      },
    })
  }

  async list(filter: TicketFilter, page: number, pageSize: number) {
    const where: { customerId?: string; status?: TicketStatus } = {}
    if (filter.customerId) where.customerId = filter.customerId
    if (filter.status) where.status = filter.status
    const [items, total] = await Promise.all([
      this.db.ticket.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.db.ticket.count({ where }),
    ])
    return { items, total }
  }

  findPendingTriage(limit: number) {
    return this.db.ticket.findMany({
      where: { triageStatus: 'pending' },
      orderBy: { createdAt: 'asc' },
      take: limit,
    })
  }

  update(id: string, data: TicketUpdate) {
    return this.db.ticket.update({ where: { id }, data })
  }
}
