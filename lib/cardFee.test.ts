import { describe, expect, it } from 'vitest'
import { cardFeeRuleText, orderCardFee, unitCardFee } from './cardFee'

const items = [
  { product_id: 'p', unit_price: 20, quantity: 2 },
  { product_id: 'q', unit_price: 8, quantity: 1 },
]

describe('orderCardFee (igual à order_card_fee da migration 069)', () => {
  it('sem regra ou fora do cartão não cobra', () => {
    expect(orderCardFee({ card_fee_mode: 'off' }, items, 'cartao_credito')).toBe(0)
    expect(orderCardFee({ card_fee_mode: 'fixed', card_fee_value: 1 }, items, 'pix')).toBe(0)
  })
  it('R$ por item e % por item', () => {
    expect(orderCardFee({ card_fee_mode: 'fixed', card_fee_value: 1 }, items, 'cartao_credito')).toBe(3)
    expect(orderCardFee({ card_fee_mode: 'percent', card_fee_value: 5 }, items, 'cartao_debito')).toBe(2.4)
  })
  it('respeita crédito/débito e pagamento dividido', () => {
    const rule = { card_fee_mode: 'fixed', card_fee_value: 1, card_fee_debit: false }
    expect(orderCardFee(rule, items, 'cartao_debito')).toBe(0)
    expect(orderCardFee(rule, items, 'cartao_credito', {}, true)).toBe(0)
  })
  it('produto com acréscimo próprio vale no lugar da regra; combo segue a regra', () => {
    const rule = { card_fee_mode: 'fixed', card_fee_value: 1 }
    expect(orderCardFee(rule, items, 'cartao_credito', { p: 2.5, q: 0 })).toBe(5)
    expect(orderCardFee({ card_fee_mode: 'off' }, items, 'cartao_credito', { p: 2.5 })).toBe(5)
    expect(orderCardFee(rule, [{ product_id: 'p', combo_id: 'c', unit_price: 30, quantity: 1 }], 'cartao_credito', { p: 2.5 })).toBe(1)
  })
  it('unitCardFee e texto da regra', () => {
    expect(unitCardFee({ card_fee_mode: 'percent', card_fee_value: 3 }, 9.9)).toBe(0.3)
    expect(cardFeeRuleText({ card_fee_mode: 'fixed', card_fee_value: 1 })).toBe('+ R$ 1,00 por item no crédito e débito')
    expect(cardFeeRuleText({ card_fee_mode: 'percent', card_fee_value: 2.5, card_fee_debit: false })).toBe('+ 2,5% por item no crédito')
    expect(cardFeeRuleText({ card_fee_mode: 'off', card_fee_value: 1 })).toBeNull()
  })
})
