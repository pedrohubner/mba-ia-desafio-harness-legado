import { Router } from 'express'
import { AttachmentService } from '../../services/attachment-service'
import { asyncHandler } from '../errors'
import { Auth, currentUser } from '../middlewares/auth'

export function attachmentRoutes(attachments: AttachmentService, auth: Auth) {
  const router = Router()

  router.get(
    '/:id/download',
    auth.requireAuth,
    asyncHandler(async (req, res) => {
      const { attachment, filePath } = await attachments.getForDownload(currentUser(res), req.params.id)
      const asciiName = attachment.originalName.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')
      res.setHeader('Content-Type', attachment.mimeType)
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(attachment.originalName)}`,
      )
      res.sendFile(filePath)
    }),
  )

  return router
}
