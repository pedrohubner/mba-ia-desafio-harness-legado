import { describe, expect, it } from 'vitest'
import { EmailTakenError, InvalidCredentialsError, UnauthorizedError, ValidationError } from '../domain/errors'
import { User } from '../domain/ticket'
import { NewUser, UserRepository } from '../repositories/user-repository'
import { AuthService } from './auth-service'

class FakeUserRepository implements UserRepository {
  users: User[] = []

  async findById(id: string) {
    return this.users.find((u) => u.id === id) || null
  }

  async findByEmail(email: string) {
    return this.users.find((u) => u.email === email) || null
  }

  async create(data: NewUser) {
    const user: User = { id: `u${this.users.length + 1}`, role: 'customer', createdAt: new Date(), ...data }
    this.users.push(user)
    return user
  }
}

describe('AuthService', () => {
  it('cadastra cliente sem expor o hash', async () => {
    const service = new AuthService(new FakeUserRepository())
    const user = await service.register({ name: 'Maria', email: 'maria@x.com', password: '12345678' })
    expect(user).toEqual({ id: 'u1', name: 'Maria', email: 'maria@x.com', role: 'customer' })
  })

  it('valida o cadastro', async () => {
    const service = new AuthService(new FakeUserRepository())
    await expect(service.register({ name: 'Maria', email: 'maria@x.com', password: '123' })).rejects.toThrow(
      new ValidationError('A senha precisa ter pelo menos 8 caracteres'),
    )
  })

  it('recusa e-mail repetido', async () => {
    const service = new AuthService(new FakeUserRepository())
    await service.register({ name: 'Maria', email: 'maria@x.com', password: '12345678' })
    await expect(service.register({ name: 'Outra', email: 'maria@x.com', password: '12345678' })).rejects.toBeInstanceOf(
      EmailTakenError,
    )
  })

  it('faz login com a senha certa e recusa a errada', async () => {
    const service = new AuthService(new FakeUserRepository())
    await service.register({ name: 'Maria', email: 'maria@x.com', password: '12345678' })
    const user = await service.login({ email: 'maria@x.com', password: '12345678' })
    expect(user.email).toBe('maria@x.com')
    await expect(service.login({ email: 'maria@x.com', password: 'errada123' })).rejects.toBeInstanceOf(
      InvalidCredentialsError,
    )
  })

  it('devolve o perfil e recusa usuário que não existe mais', async () => {
    const service = new AuthService(new FakeUserRepository())
    const user = await service.register({ name: 'Maria', email: 'maria@x.com', password: '12345678' })
    await expect(service.profile(user.id)).resolves.toEqual(user)
    await expect(service.profile('sumiu')).rejects.toBeInstanceOf(UnauthorizedError)
  })
})
