import { describe, it, expect } from 'vitest'
import { phoneOrderFee, trackingMessage } from './phoneOrder'

const rules = { useNeighborhoods: true, neighborhoods: [{ id: 'c', name: 'Centro', fee: 4 }], deliveryFee: 6, freeShippingThreshold: 100 }
describe('pedido por telefone', () => {
  it('taxa igual à do servidor: bairro, geral e frete grátis', () => {
    expect(phoneOrderFee(rules, 'c', 40)).toBe(4)
    expect(phoneOrderFee({ ...rules, useNeighborhoods: false }, null, 40)).toBe(6)
    expect(phoneOrderFee(rules, 'c', 120)).toBe(0)
  })
  it('mensagem de acompanhamento', () => {
    const t = trackingMessage({ customerName: 'Maria da Silva', storeName: 'Mega Massa', total: 44, delivery: true, link: 'https://x/pedido/1' })
    expect(t).toBe('Olá, Maria! Seu pedido na Mega Massa foi registrado. ✅\nTotal: R$ 44,00\nAcompanhe aqui até chegar na sua casa:\nhttps://x/pedido/1')
  })
})
