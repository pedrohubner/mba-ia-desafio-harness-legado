import { TicketCategory, TicketPriority, TicketStatus } from '../domain/ticket'
import { Database } from './prisma'

export type TicketCounts = {
  byStatus: { status: TicketStatus; count: number }[]
  byCategory: { category: TicketCategory | null; count: number }[]
  byPriority: { priority: TicketPriority | null; count: number }[]
}

export interface StatsRepository {
  countTickets(): Promise<TicketCounts>
}

export class PrismaStatsRepository implements StatsRepository {
  constructor(private readonly db: Database) {}

  async countTickets(): Promise<TicketCounts> {
    const [statusRows, categoryRows, priorityRows] = await Promise.all([
      this.db.ticket.groupBy({ by: ['status'], _count: { _all: true } }),
      this.db.ticket.groupBy({ by: ['category'], _count: { _all: true } }),
      this.db.ticket.groupBy({ by: ['priority'], _count: { _all: true } }),
    ])
    return {
      byStatus: statusRows.map((row) => ({ status: row.status, count: row._count._all })),
      byCategory: categoryRows.map((row) => ({ category: row.category, count: row._count._all })),
      byPriority: priorityRows.map((row) => ({ priority: row.priority, count: row._count._all })),
    }
  }
}
