import { NextFunction, Request, Response } from 'express'
import {
  DomainError,
  EmailTakenError,
  FileTooLargeError,
  ForbiddenError,
  InvalidCredentialsError,
  InvalidTransitionError,
  NotFoundError,
  UnauthorizedError,
  UnsupportedTypeError,
  ValidationError,
} from '../domain/errors'

// Status HTTP de cada erro de domínio. O corpo é sempre {"error": code, "message": ...}.
const STATUS_BY_ERROR: [new (message: string) => DomainError, number][] = [
  [ValidationError, 422],
  [UnauthorizedError, 401],
  [InvalidCredentialsError, 401],
  [ForbiddenError, 403],
  [NotFoundError, 404],
  [InvalidTransitionError, 409],
  [EmailTakenError, 409],
  [FileTooLargeError, 413],
  [UnsupportedTypeError, 415],
]

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>

export function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next)
  }
}

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({ error: 'not_found', message: 'Rota não encontrada' })
}

type ExpressError = Error & { type?: string }

export function errorHandler(err: ExpressError, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof DomainError) {
    const match = STATUS_BY_ERROR.find(([type]) => err instanceof type)
    if (match) return res.status(match[1]).json({ error: err.code, message: err.message })
  }
  if (err.name === 'MulterError') {
    return res.status(422).json({ error: 'validation_error', message: err.message })
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'bad_request', message: 'JSON inválido' })
  }
  console.log('erro inesperado', err)
  res.status(500).json({ error: 'internal_error', message: 'Erro interno' })
}
