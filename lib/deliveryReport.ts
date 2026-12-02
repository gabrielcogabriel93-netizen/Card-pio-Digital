// Relatório de entregas (migration 064): por motoboy e por bairro, com
// tempo da saída à entrega, nota do cliente e o custo do frete grátis
// (quando a loja não cobrou a taxa mas o motoboy recebe por entrega).

export interface DeliveryOrderRow {
  status: string
  order_type: string
  courier_id?: string | null
  courier_fee?: number | null
  shipping_fee?: number | null
  dispatched_at?: string | null
  completed_at?: string | null
  customer_rating?: number | null
  delivery_address?: { neighborhood?: string | null } | null
}

export interface DeliveryGroup {
  key: string
  label: string
  deliveries: number
  fees: number // taxas cobradas dos clientes
  payout: number // repasses calculados
  avgMinutes: number | null
  avgRating: number | null
}

function minutes(o: DeliveryOrderRow): number | null {
  if (!o.dispatched_at || !o.completed_at) return null
  const m = (Date.parse(o.completed_at) - Date.parse(o.dispatched_at)) / 60000
  return m > 0 && m < 180 ? m : null // fora disso foi esquecido de marcar
}

function group(orders: DeliveryOrderRow[], keyOf: (o: DeliveryOrderRow) => string, labelOf: (k: string) => string): DeliveryGroup[] {
  const m = new Map<string, { n: number; fees: number; payout: number; mins: number[]; rates: number[] }>()
  for (const o of orders) {
    const k = keyOf(o)
    const g = m.get(k) || { n: 0, fees: 0, payout: 0, mins: [], rates: [] }
    g.n++
    g.fees += Number(o.shipping_fee || 0)
    g.payout += Number(o.courier_fee || 0)
    const mm = minutes(o)
    if (mm != null) g.mins.push(mm)
    if (o.customer_rating) g.rates.push(o.customer_rating)
    m.set(k, g)
  }
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null)
  const out: DeliveryGroup[] = []
  m.forEach((g, k) => out.push({
    key: k, label: labelOf(k), deliveries: g.n,
    fees: Math.round(g.fees * 100) / 100, payout: Math.round(g.payout * 100) / 100,
    avgMinutes: avg(g.mins) == null ? null : Math.round(avg(g.mins)!), avgRating: avg(g.rates) == null ? null : Math.round(avg(g.rates)! * 10) / 10,
  }))
  return out.sort((a, b) => b.deliveries - a.deliveries)
}

export function summarizeDeliveries(orders: DeliveryOrderRow[], courierNames: Record<string, string>) {
  const delivered = orders.filter((o) => o.order_type === 'delivery' && o.status === 'completed')
  const freeShippingCost = Math.round(delivered.filter((o) => Number(o.shipping_fee || 0) === 0).reduce((s, o) => s + Number(o.courier_fee || 0), 0) * 100) / 100
  return {
    deliveries: delivered.length,
    fees: Math.round(delivered.reduce((s, o) => s + Number(o.shipping_fee || 0), 0) * 100) / 100,
    payout: Math.round(delivered.reduce((s, o) => s + Number(o.courier_fee || 0), 0) * 100) / 100,
    freeShippingCost,
    byCourier: group(delivered, (o) => o.courier_id || '-', (k) => (k === '-' ? 'Sem motoboy' : courierNames[k] || 'Motoboy removido')),
    byNeighborhood: group(delivered, (o) => (o.delivery_address?.neighborhood || '').trim() || '-', (k) => (k === '-' ? 'Sem bairro' : k)),
  }
}
