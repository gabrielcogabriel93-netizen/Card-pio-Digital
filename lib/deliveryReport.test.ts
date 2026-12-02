import { describe, it, expect } from 'vitest'
import { summarizeDeliveries } from './deliveryReport'

const o = (x: Record<string, unknown>) => ({ status: 'completed', order_type: 'delivery', ...x })
describe('relatório de entregas', () => {
  it('por motoboy e por bairro, tempo médio, nota e custo do frete grátis', () => {
    const r = summarizeDeliveries([
      o({ courier_id: 'c', courier_fee: 5, shipping_fee: 5, dispatched_at: '2026-12-02T20:00:00Z', completed_at: '2026-12-02T20:20:00Z', customer_rating: 5, delivery_address: { neighborhood: 'Centro' } }),
      o({ courier_id: 'c', courier_fee: 7, shipping_fee: 0, dispatched_at: '2026-12-02T21:00:00Z', completed_at: '2026-12-02T21:30:00Z', customer_rating: 4, delivery_address: { neighborhood: 'Pinhão' } }),
      o({ courier_id: 'j', courier_fee: 2, shipping_fee: 6, delivery_address: { neighborhood: 'Centro' } }),
      o({ courier_id: 'j', courier_fee: 2, shipping_fee: 6, status: 'cancelled' }),
      o({ order_type: 'pickup' }),
    ], { c: 'Carlos', j: 'João' })
    expect(r.deliveries).toBe(3)
    expect(r.fees).toBe(11)
    expect(r.payout).toBe(14)
    expect(r.freeShippingCost).toBe(7)
    expect(r.byCourier[0]).toMatchObject({ label: 'Carlos', deliveries: 2, avgMinutes: 25, avgRating: 4.5 })
    expect(r.byNeighborhood.map((g) => [g.label, g.deliveries])).toEqual([['Centro', 2], ['Pinhão', 1]])
  })
})
