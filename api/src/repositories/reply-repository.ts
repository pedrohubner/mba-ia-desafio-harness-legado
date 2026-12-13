import { Reply } from '../domain/ticket'
import { Database } from './prisma'

export type NewReply = { ticketId: string; authorId: string; body: string }

export interface ReplyRepository {
  create(data: NewReply): Promise<Reply>
}

export class PrismaReplyRepository implements ReplyRepository {
  constructor(private readonly db: Database) {}

  create(data: NewReply) {
    return this.db.reply.create({
      data,
      include: { author: { select: { id: true, name: true, role: true } } },
    })
  }
}
