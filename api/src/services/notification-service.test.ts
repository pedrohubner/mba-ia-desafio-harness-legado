import { describe, expect, it } from 'vitest'
import { formatTicketRef } from './notification-service'

describe('formatTicketRef', () => {
  it('formata a referência do chamado', () => {
    expect(formatTicketRef({ id: 'abcdef123456', title: 'Teste' })).toBe('#abcdef12 (Teste)')
  })
})
