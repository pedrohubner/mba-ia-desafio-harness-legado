import { Router } from 'express'
import { AuthService } from '../../services/auth-service'
import { asyncHandler } from '../errors'
import { Auth, currentUser } from '../middlewares/auth'

export function authRoutes(authService: AuthService, auth: Auth) {
  const router = Router()

  router.post(
    '/register',
    asyncHandler(async (req, res) => {
      const user = await authService.register(req.body)
      res.status(201).json(user)
    }),
  )

  router.post(
    '/login',
    asyncHandler(async (req, res) => {
      const user = await authService.login(req.body)
      res.json({ token: auth.signToken(user), user })
    }),
  )

  router.get(
    '/me',
    auth.requireAuth,
    asyncHandler(async (_req, res) => {
      res.json(await authService.profile(currentUser(res).id))
    }),
  )

  return router
}
