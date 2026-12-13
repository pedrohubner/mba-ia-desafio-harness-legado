import { PrismaClient } from '@prisma/client'

export type Database = PrismaClient

export function createPrismaClient(databaseUrl: string, nodeEnv: string): Database {
  return new PrismaClient({
    datasources: { db: { url: databaseUrl } },
    log: nodeEnv === 'development' ? ['warn', 'error'] : ['error'],
  })
}
