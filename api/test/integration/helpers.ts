import { createPrismaClient } from '../../src/repositories/prisma'
import { PrismaAttachmentRepository } from '../../src/repositories/attachment-repository'
import { PrismaReplyRepository } from '../../src/repositories/reply-repository'
import { PrismaTicketRepository } from '../../src/repositories/ticket-repository'
import { PrismaUserRepository } from '../../src/repositories/user-repository'

// vitest.integration.config.mts aponta DATABASE_URL para o banco de teste (DATABASE_URL_TEST).
export const prisma = createPrismaClient(process.env.DATABASE_URL || '', 'test')

export const ticketRepository = new PrismaTicketRepository(prisma)
export const replyRepository = new PrismaReplyRepository(prisma)
export const attachmentRepository = new PrismaAttachmentRepository(prisma)
export const userRepository = new PrismaUserRepository(prisma)

export async function cleanDatabase() {
  await prisma.attachment.deleteMany()
  await prisma.reply.deleteMany()
  await prisma.ticket.deleteMany()
  await prisma.user.deleteMany()
}
