import { Router } from 'express'
import { StatsService } from '../../services/stats-service'
import { asyncHandler } from '../errors'
import { Auth } from '../middlewares/auth'

export function statsRoutes(stats: StatsService, auth: Auth) {
  const router = Router()

  router.get(
    '/',
    auth.requireAuth,
    auth.requireRole('admin'),
    asyncHandler(async (_req, res) => {
      res.json(await stats.summary())
    }),
  )

  return router
}
