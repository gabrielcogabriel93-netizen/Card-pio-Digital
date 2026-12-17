import { describe, expect, it } from 'vitest'
import { upgradePrice } from './subscriptionPricing'

const now = new Date('2026-12-17T12:00:00Z')
const days = (n: number) => new Date(now.getTime() + n * 86_400_000)

describe('upgradePrice', () => {
  it('cobra só a diferença proporcional aos dias que faltam', () => {
    const p = upgradePrice({ essencialMonthly: 49.9, completoMonthly: 97, periodEnd: days(15), annual: false, now })
    expect(p).toEqual({ amount: 23.55, days: 15, perMonth: 47.1 })
  })

  it('mês inteiro pela frente = diferença cheia', () => {
    expect(upgradePrice({ essencialMonthly: 49.9, completoMonthly: 97, periodEnd: days(30), annual: false, now })?.amount).toBe(47.1)
  })

  it('anual aplica o desconto do anual na diferença', () => {
    const p = upgradePrice({ essencialMonthly: 49.9, completoMonthly: 97, periodEnd: days(300), annual: true, now })
    expect(p?.perMonth).toBe(39.25)
    expect(p?.amount).toBe(392.5)
  })

  it('arredonda dia quebrado para cima e respeita o mínimo do Pix', () => {
    expect(upgradePrice({ essencialMonthly: 49.9, completoMonthly: 97, periodEnd: new Date(now.getTime() + 3_600_000), annual: false, now })?.amount).toBe(1.57)
    expect(upgradePrice({ essencialMonthly: 96.5, completoMonthly: 97, periodEnd: days(1), annual: false, now })?.amount).toBe(1)
  })

  it('sem vencimento futuro ou sem diferença não tem upgrade', () => {
    expect(upgradePrice({ essencialMonthly: 49.9, completoMonthly: 97, periodEnd: null, annual: false, now })).toBeNull()
    expect(upgradePrice({ essencialMonthly: 49.9, completoMonthly: 97, periodEnd: days(-1), annual: false, now })).toBeNull()
    expect(upgradePrice({ essencialMonthly: 97, completoMonthly: 97, periodEnd: days(10), annual: false, now })).toBeNull()
  })
})
