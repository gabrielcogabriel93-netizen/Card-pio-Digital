// Pedido escrito para o WhatsApp da loja, quando o cardápio não pode
// receber o pedido online (loja com a mensalidade vencida): o cliente não
// fica sem saída e a loja não perde a venda.
import { formatBRL } from './money'

export interface WhatsAppOrderInput {
  items: { quantity: number; name: string; variations?: string[]; total: number }[]
  total: number
  customerName?: string
  orderType?: 'delivery' | 'pickup' | 'mesa'
  address?: { street?: string; number?: string; neighborhood?: string; complement?: string; reference?: string } | null
  paymentLabel?: string | null
  notes?: string | null
}

const brl = (n: number) => formatBRL(Math.round(n * 100) / 100).replace(/ /g, ' ')

export function whatsAppOrderText(o: WhatsAppOrderInput): string {
  const lines = ['Olá! Quero fazer um pedido:', '']
  for (const it of o.items) {
    lines.push(`${it.quantity}x ${it.name} (${brl(it.total)})`)
    for (const v of it.variations || []) lines.push(`   - ${v}`)
  }
  lines.push('', `Total dos itens: ${brl(o.total)}`)
  if (o.customerName?.trim()) lines.push(`Nome: ${o.customerName.trim()}`)
  if (o.orderType === 'delivery') {
    const a = o.address || {}
    const addr = [a.street && `${a.street}${a.number ? `, ${a.number}` : ''}`, a.complement, a.neighborhood].filter(Boolean).join(' · ')
    lines.push(`Entrega: ${addr || '(vou informar o endereço)'}`)
    if (a.reference) lines.push(`Referência: ${a.reference}`)
  } else if (o.orderType === 'pickup') {
    lines.push('Vou retirar no local.')
  }
  if (o.paymentLabel) lines.push(`Pagamento: ${o.paymentLabel}`)
  if (o.notes?.trim()) lines.push(`Obs.: ${o.notes.trim()}`)
  return lines.join('\n')
}

export const STORE_OFFLINE = /não está recebendo pedidos online/i
