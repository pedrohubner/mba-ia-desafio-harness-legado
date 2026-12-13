import { NextFunction, Request, Response } from 'express'
import jwt from 'jsonwebtoken'
import { CurrentUser, Role } from '../../domain/ticket'

export type Auth = ReturnType<typeof createAuth>

// O usuário autenticado fica em res.locals.user; as rotas leem com currentUser(res).
export function currentUser(res: Response): CurrentUser {
  return res.locals.user as CurrentUser
}

export function createAuth(secret: string) {
  function signToken(user: CurrentUser) {
    return jwt.sign({ sub: user.id, role: user.role }, secret, { expiresIn: '8h' })
  }

  function requireAuth(req: Request, res: Response, next: NextFunction) {
    const header = req.headers.authorization
    if (!header || !header.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'unauthorized', message: 'Token ausente' })
    }
    try {
      const payload = jwt.verify(header.slice(7), secret) as jwt.JwtPayload
      res.locals.user = { id: payload.sub, role: payload.role }
      next()
    } catch {
      return res.status(401).json({ error: 'unauthorized', message: 'Token inválido' })
    }
  }

  function requireRole(...roles: Role[]) {
    return (_req: Request, res: Response, next: NextFunction) => {
      const user = res.locals.user as CurrentUser | undefined
      if (!user || !roles.includes(user.role)) {
        return res.status(403).json({ error: 'forbidden', message: 'Sem permissão' })
      }
      next()
    }
  }

  return { signToken, requireAuth, requireRole }
}
