import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { FileTooLargeError, NotFoundError, UnsupportedTypeError, ValidationError } from '../domain/errors'
import { Attachment, CurrentUser, Ticket } from '../domain/ticket'
import { AttachmentRepository, NewAttachment } from '../repositories/attachment-repository'
import { AttachmentService, UploadedFile } from './attachment-service'
import { TicketFinder } from './ticket-service'

const ticket = { id: 't1', customerId: 'c1' } as Ticket

const fakeTickets: TicketFinder = {
  getById: async (user: CurrentUser, id: string) => {
    if (id !== ticket.id || (user.role === 'customer' && user.id !== ticket.customerId)) {
      throw new NotFoundError('Chamado não encontrado')
    }
    return ticket
  },
}

class FakeAttachments implements AttachmentRepository {
  items: Attachment[] = []

  async create(data: NewAttachment) {
    const attachment = { id: `att${this.items.length + 1}`, createdAt: new Date(), ...data }
    this.items.push(attachment)
    return attachment
  }

  async findById(id: string) {
    return this.items.find((a) => a.id === id) || null
  }
}

function file(overrides: Partial<UploadedFile>): UploadedFile {
  return { originalName: 'a.txt', mimeType: 'text/plain', size: 5, content: Buffer.from('teste'), ...overrides }
}

const customer: CurrentUser = { id: 'c1', role: 'customer' }
const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'balcao-anexos-'))

describe('AttachmentService', () => {
  const attachments = new FakeAttachments()
  const service = new AttachmentService(attachments, fakeTickets, uploadDir)

  afterAll(() => fs.rmSync(uploadDir, { recursive: true, force: true }))

  it('exige arquivo', async () => {
    await expect(service.upload(customer, 't1', undefined)).rejects.toBeInstanceOf(ValidationError)
  })

  it('recusa arquivo maior que 5 MB', async () => {
    await expect(service.upload(customer, 't1', file({ size: 5 * 1024 * 1024 + 1 }))).rejects.toBeInstanceOf(FileTooLargeError)
  })

  it('recusa tipo não suportado', async () => {
    await expect(service.upload(customer, 't1', file({ mimeType: 'image/gif', originalName: 'a.gif' }))).rejects.toBeInstanceOf(
      UnsupportedTypeError,
    )
  })

  it('não deixa outro cliente enviar', async () => {
    await expect(service.upload({ id: 'c2', role: 'customer' }, 't1', file({}))).rejects.toBeInstanceOf(NotFoundError)
  })

  it('grava o arquivo na pasta configurada e devolve o caminho no download', async () => {
    const saved = await service.upload(customer, 't1', file({}))
    const { filePath } = await service.getForDownload(customer, saved.id)
    expect(path.dirname(filePath)).toBe(uploadDir)
    expect(fs.readFileSync(filePath, 'utf8')).toBe('teste')
  })

  it('esconde o anexo de quem não vê o chamado', async () => {
    const saved = await service.upload(customer, 't1', file({}))
    await expect(service.getForDownload({ id: 'c2', role: 'customer' }, saved.id)).rejects.toBeInstanceOf(NotFoundError)
  })
})
