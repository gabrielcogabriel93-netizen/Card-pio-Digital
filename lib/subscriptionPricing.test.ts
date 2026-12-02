import { describe, it, expect } from 'vitest'
import { pixPrice } from './subscriptionPricing'

describe('preço da mensalidade no Pix', () => {
  it('mensal sem desconto', () => {
    expect(pixPrice({ monthly: 97, months: 1, firstPayment: false })).toEqual({ amount: 97, full: 97, discount: 0, reason: null })
  })
  it('anual: 12 meses pelo preço de 10', () => {
    expect(pixPrice({ monthly: 49.9, months: 12, firstPayment: true, campaign: { percent: 50, months: 3 } })).toEqual({ amount: 499, full: 598.8, discount: 99.8, reason: 'anual' })
  })
  it('campanha só no primeiro pagamento mensal', () => {
    expect(pixPrice({ monthly: 97, months: 1, firstPayment: true, campaign: { percent: 30, months: 2 } }).amount).toBe(67.9)
    expect(pixPrice({ monthly: 97, months: 1, firstPayment: false, campaign: { percent: 30, months: 2 } }).amount).toBe(97)
  })
})
