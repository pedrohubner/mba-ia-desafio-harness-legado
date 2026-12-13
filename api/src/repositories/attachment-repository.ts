import { Attachment } from '../domain/ticket'
import { Database } from './prisma'

export type NewAttachment = Omit<Attachment, 'id' | 'createdAt'>

export interface AttachmentRepository {
  create(data: NewAttachment): Promise<Attachment>
  findById(id: string): Promise<Attachment | null>
}

export class PrismaAttachmentRepository implements AttachmentRepository {
  constructor(private readonly db: Database) {}

  create(data: NewAttachment) {
    return this.db.attachment.create({ data })
  }

  findById(id: string) {
    return this.db.attachment.findUnique({ where: { id } })
  }
}
