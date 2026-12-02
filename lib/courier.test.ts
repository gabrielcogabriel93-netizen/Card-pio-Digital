import { describe, it, expect } from 'vitest'
import { courierMessage, payRuleText, pendingByCourier } from './courier'
import type { Order } from '@/types'

const order = {
  id: '4f2a9c00-0000-0000-0000-000000000000', created_at: '2026-12-02T23:31:00Z', customer_name: 'Ana Souza', customer_phone: '(21) 99999-0000',
  delivery_address: { street: 'Rua das Flores', number: '120', complement: 'ap 302', neighborhood: 'Centro', reference: 'portão azul' },
  items: [{ product_name: 'Pizza Grande', quantity: 1, variations: [{ group_name: 'Sabor', option_name: 'Calabresa', price_delta: 0 }], unit_price: 64.9, total_price: 64.9 }],
  total: 69.9, shipping_fee: 5, payment_method: 'dinheiro', payment_status: null, change_for: 100, notes: 'tocar o 302',
} as unknown as Order

describe('mensagem para o motoboy', () => {
  it('tem tudo o que o motoboy precisa, na ordem certa', () => {
    const t = courierMessage({ storeName: 'Mega Massa', storeCity: 'Tanguá', order, courierLink: 'https://x/entrega/abc' })
    expect(t).toContain('🛵 *ENTREGA · Mega Massa*')
    expect(t).toContain('Pedido #4F2A9C · 20:31')
    expect(t).toContain('*Endereço:* Rua das Flores, 120, ap 302')
    expect(t).toContain('Centro · ref.: portão azul')
    expect(t).toContain('google.com/maps/search/?api=1&query=Rua%20das%20Flores%20120%2C%20Centro%2C%20Tangu%C3%A1')
    expect(t).toContain('1x Pizza Grande (Calabresa)')
    expect(t).toContain('*Total a receber:* R$ 69,90')
    expect(t).toContain('*Levar troco:* para R$ 100,00 (troco de R$ 30,10)')
    expect(t).toContain('*Obs.:* tocar o 302')
    expect(t.endsWith('toque aqui: https://x/entrega/abc')).toBe(true)
  })
  it('Pix online já pago: avisa para não cobrar; pedido alterado é sinalizado', () => {
    const t = courierMessage({ storeName: 'L', order: { ...order, payment_method: 'mercadopago_pix', payment_status: 'approved' } as Order, courierLink: 'x', edited: true })
    expect(t).toContain('*JÁ PAGO* (Pix online), não cobrar')
    expect(t).not.toContain('Levar troco')
    expect(t).toContain('PEDIDO ALTERADO')
  })
})

describe('repasse', () => {
  it('regra em texto', () => {
    expect(payRuleText({ pay_mode: 'taxa', pay_per_delivery: 0, daily_rate: 0 })).toBe('Taxa de entrega do pedido')
    expect(payRuleText({ pay_mode: 'diaria', pay_per_delivery: 2, daily_rate: 30 }).replace(/ /g, ' ')).toBe('Diária de R$ 30,00 + R$ 2,00 por entrega')
  })
  it('a pagar: só concluídas e não pagas; diária por dia trabalhado', () => {
    const o = (id: string | null, fee: number, at: string, extra = {}) => ({ courier_id: id, courier_fee: fee, courier_paid_at: null, completed_at: at, status: 'completed', ...extra })
    const p = pendingByCourier([
      o('j', 2, '2026-12-01T22:00:00Z'), o('j', 2, '2026-12-02T01:00:00Z'), o('j', 2, '2026-12-02T22:00:00Z'),
      o('j', 2, '2026-12-02T22:00:00Z', { courier_paid_at: 'x' }), o('j', 2, '2026-12-02T22:00:00Z', { status: 'preparing' }), o('c', 7, '2026-12-02T22:00:00Z'),
    ], [{ id: 'j', pay_mode: 'diaria', daily_rate: 30 }, { id: 'c', pay_mode: 'taxa', daily_rate: 0 }])
    // 01/12 19h, 01/12 22h (horário de Brasília) e 02/12: 2 dias trabalhados
    expect(p.get('j')).toMatchObject({ deliveries: 3, amount: 6 + 60 })
    expect(p.get('c')!.amount).toBe(7)
  })
})
