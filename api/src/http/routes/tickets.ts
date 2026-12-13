import { Router } from 'express'
import multer from 'multer'
import { Reply, Ticket } from '../../domain/ticket'
import { AttachmentService } from '../../services/attachment-service'
import { SuggestionService } from '../../services/suggestion-service'
import { TicketService } from '../../services/ticket-service'
import { asyncHandler } from '../errors'
import { Auth, currentUser } from '../middlewares/auth'

function toTicketJson(t: Ticket) {
  return {
    id: t.id,
    title: t.title,
    description: t.description,
    status: t.status,
    category: t.category,
    priority: t.priority,
    triageStatus: t.triageStatus,
    customerId: t.customerId,
    assigneeId: t.assigneeId,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  }
}

function toReplyJson(r: Reply) {
  return {
    id: r.id,
    ticketId: r.ticketId,
    authorId: r.authorId,
    body: r.body,
    createdAt: r.createdAt.toISOString(),
    author: r.author,
  }
}

type TicketRouteServices = {
  tickets: TicketService
  attachments: AttachmentService
  suggestions: SuggestionService
}

export function ticketRoutes(services: TicketRouteServices, auth: Auth) {
  const { tickets, attachments, suggestions } = services
  const router = Router()
  const upload = multer({ storage: multer.memoryStorage() })

  router.use(auth.requireAuth)

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const result = await tickets.list(currentUser(res), req.query)
      res.json({ ...result, items: result.items.map(toTicketJson) })
    }),
  )

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const ticket = await tickets.create(currentUser(res), req.body)
      res.status(201).json(toTicketJson(ticket))
    }),
  )

  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      const ticket = await tickets.getDetails(currentUser(res), req.params.id)
      res.json({
        ...toTicketJson(ticket),
        replies: ticket.replies.map(toReplyJson),
        attachments: ticket.attachments,
      })
    }),
  )

  router.post(
    '/:id/assign',
    asyncHandler(async (req, res) => {
      res.json(toTicketJson(await tickets.assign(currentUser(res), req.params.id)))
    }),
  )

  router.post(
    '/:id/resolve',
    asyncHandler(async (req, res) => {
      res.json(toTicketJson(await tickets.resolve(currentUser(res), req.params.id)))
    }),
  )

  router.post(
    '/:id/replies',
    asyncHandler(async (req, res) => {
      const reply = await tickets.addReply(currentUser(res), req.params.id, req.body)
      res.status(201).json(toReplyJson(reply))
    }),
  )

  router.post(
    '/:id/attachments',
    upload.single('file'),
    asyncHandler(async (req, res) => {
      const file = req.file && {
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
        size: req.file.size,
        content: req.file.buffer,
      }
      const attachment = await attachments.upload(currentUser(res), req.params.id, file)
      res.status(201).json(attachment)
    }),
  )

  router.post(
    '/:id/suggest-reply',
    asyncHandler(async (req, res) => {
      res.json({ suggestion: await suggestions.suggestReply(currentUser(res), req.params.id) })
    }),
  )

  return router
}
