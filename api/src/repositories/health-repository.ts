import { Database } from './prisma'

export interface HealthRepository {
  pingDatabase(): Promise<void>
}

export class PrismaHealthRepository implements HealthRepository {
  constructor(private readonly db: Database) {}

  async pingDatabase() {
    await this.db.$queryRaw`SELECT 1`
  }
}
