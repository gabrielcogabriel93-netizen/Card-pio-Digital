// Motoboys (migration 064): mensagem do pedido para o WhatsApp do motoboy,
// texto da regra de pagamento e resumo do que falta pagar a cada um.
import { formatBRL } from './money'
import { paymentMethodLabel } from './paymentMethods'
import type { Courier, CourierPayMode, Order } from '@/types'

const brl = (n: number) => formatBRL(Math.round(Number(n || 0) * 100) / 100).replace(/ /g, ' ')

export const PAY_MODE_LABEL: Record<CourierPayMode, string> = {
  taxa: 'Recebe a taxa de entrega de cada pedido',
  fixo: 'Valor fixo por entrega',
  diaria: 'Diária + valor por entrega',
}

export function payRuleText(c: Pick<Courier, 'pay_mode' | 'pay_per_delivery' | 'daily_rate'>): string {
  if (c.pay_mode === 'taxa') return 'Taxa de entrega do pedido'
  if (c.pay_mode === 'fixo') return `${brl(c.pay_per_delivery)} por entrega`
  return `Diária de ${brl(c.daily_rate)}${Number(c.pay_per_delivery) > 0 ? ` + ${brl(c.pay_per_delivery)} por entrega` : ''}`
}

export function mapsLink(a: { street?: string; number?: string; neighborhood?: string; zip_code?: string } | null | undefined, city?: string | null): string | null {
  if (!a?.street) return null
  const q = [`${a.street}${a.number ? ` ${a.number}` : ''}`, a.neighborhood, city].filter(Boolean).join(', ')
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`
}

export interface CourierMessageInput {
  storeName: string
  storeCity?: string | null
  order: Pick<Order, 'id' | 'customer_name' | 'customer_phone' | 'delivery_address' | 'items' | 'total' | 'shipping_fee' | 'payment_method' | 'payment_status' | 'change_for' | 'notes' | 'created_at'>
  courierLink: string
  edited?: boolean
}

/** Pedido completo e organizado para o WhatsApp do motoboy (*negrito* do WhatsApp). */
export function courierMessage({ storeName, storeCity, order: o, courierLink, edited }: CourierMessageInput): string {
  const a = o.delivery_address
  const code = o.id.slice(0, 6).toUpperCase()
  const time = new Date(o.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
  const lines: string[] = []
  lines.push(`🛵 *ENTREGA · ${storeName}*${edited ? ' · PEDIDO ALTERADO' : ''}`)
  lines.push(`Pedido #${code} · ${time}`, '')
  lines.push(`*Cliente:* ${o.customer_name}`)
  if (o.customer_phone) lines.push(`*Telefone:* ${o.customer_phone}`)
  if (a) {
    lines.push(`*Endereço:* ${a.street}, ${a.number}${a.complement ? `, ${a.complement}` : ''}`)
    lines.push(`${a.neighborhood}${a.reference ? ` · ref.: ${a.reference}` : ''}`)
    const map = mapsLink(a, storeCity)
    if (map) lines.push(`📍 ${map}`)
  }
  lines.push('', '*Itens*')
  for (const it of o.items || []) {
    const opts = (it.variations || []).map((v) => v.option_name).join(', ')
    lines.push(`${it.quantity}x ${it.product_name}${opts ? ` (${opts})` : ''}`)
  }
  lines.push('')
  const paidOnline = o.payment_method === 'mercadopago_pix' && o.payment_status === 'approved'
  if (paidOnline) {
    lines.push(`*Total:* ${brl(o.total)} · *JÁ PAGO* (Pix online), não cobrar`)
  } else {
    lines.push(`*Total a receber:* ${brl(o.total)}`)
    lines.push(`*Pagamento:* ${paymentMethodLabel(o.payment_method)}`)
    if (o.payment_method === 'dinheiro' && o.change_for && Number(o.change_for) > Number(o.total)) {
      lines.push(`*Levar troco:* para ${brl(o.change_for)} (troco de ${brl(Number(o.change_for) - Number(o.total))})`)
    }
  }
  if (Number(o.shipping_fee) > 0) lines.push(`*Taxa de entrega:* ${brl(o.shipping_fee)}`)
  if (o.notes?.trim()) lines.push('', `*Obs.:* ${o.notes.trim()}`)
  lines.push('', `Ao sair e ao entregar, toque aqui: ${courierLink}`)
  return lines.join('\n')
}

export interface DeliveredOrder {
  courier_id: string | null
  courier_fee: number | null
  courier_paid_at: string | null
  completed_at: string | null
  status: string
}

/** Quanto falta pagar a cada motoboy (entregas concluídas ainda não acertadas). */
export function pendingByCourier(orders: DeliveredOrder[], couriers: Pick<Courier, 'id' | 'pay_mode' | 'daily_rate'>[], timeZone = 'America/Sao_Paulo') {
  const out = new Map<string, { deliveries: number; fees: number; days: Set<string>; amount: number }>()
  for (const o of orders) {
    if (o.status !== 'completed' || !o.courier_id || o.courier_paid_at || !o.completed_at) continue
    const cur = out.get(o.courier_id) || { deliveries: 0, fees: 0, days: new Set<string>(), amount: 0 }
    cur.deliveries++
    cur.fees += Number(o.courier_fee || 0)
    cur.days.add(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(o.completed_at)))
    out.set(o.courier_id, cur)
  }
  out.forEach((v, id) => {
    const c = couriers.find((x) => x.id === id)
    v.amount = Math.round((v.fees + (c?.pay_mode === 'diaria' ? v.days.size * Number(c.daily_rate || 0) : 0)) * 100) / 100
  })
  return out
}
