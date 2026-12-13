import { describe, expect, it, vi } from 'vitest'
import { HealthService } from './health-service'

describe('HealthService', () => {
  it('diz se o banco responde', async () => {
    expect(await new HealthService({ pingDatabase: async () => undefined }).databaseIsUp()).toBe(true)
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const down = new HealthService({
      pingDatabase: async () => {
        throw new Error('fora')
      },
    })
    expect(await down.databaseIsUp()).toBe(false)
    log.mockRestore()
  })
})
