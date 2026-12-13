import { Role, User } from '../domain/ticket'
import { Database } from './prisma'

export type NewUser = {
  name: string
  email: string
  passwordHash: string
  role?: Role
}

export interface UserRepository {
  findById(id: string): Promise<User | null>
  findByEmail(email: string): Promise<User | null>
  create(data: NewUser): Promise<User>
}

export class PrismaUserRepository implements UserRepository {
  constructor(private readonly db: Database) {}

  findById(id: string) {
    return this.db.user.findUnique({ where: { id } })
  }

  findByEmail(email: string) {
    return this.db.user.findUnique({ where: { email } })
  }

  create(data: NewUser) {
    return this.db.user.create({ data })
  }
}
