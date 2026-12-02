// Pedido por telefone (Balcão/PDV, migration 065): prévia da taxa de
// entrega com a mesma regra do servidor (bairro, taxa geral, frete grátis
// acima do valor) e a mensagem de acompanhamento para o cliente.
import { formatBRL } from './money'

export interface FeeRules {
  useNeighborhoods: boolean
  neighborhoods: { id: string; name: string; fee: number }[]
  deliveryFee: number
  freeShippingThreshold: number | null
}

export function phoneOrderFee(rules: FeeRules, neighborhoodId: string | null, subtotal: number): number {
  let fee = rules.useNeighborhoods && neighborhoodId
    ? Number(rules.neighborhoods.find((n) => n.id === neighborhoodId)?.fee ?? 0)
    : Number(rules.deliveryFee || 0)
  if (rules.freeShippingThreshold && rules.freeShippingThreshold > 0 && subtotal >= rules.freeShippingThreshold) fee = 0
  return Math.round(fee * 100) / 100
}

export function trackingMessage(o: { customerName: string; storeName: string; total: number; delivery: boolean; link: string }): string {
  const first = o.customerName.trim().split(/\s+/)[0] || ''
  return [
    `Olá${first ? `, ${first}` : ''}! Seu pedido na ${o.storeName} foi registrado. ✅`,
    `Total: ${formatBRL(o.total).replace(/ /g, ' ')}`,
    o.delivery ? 'Acompanhe aqui até chegar na sua casa:' : 'Acompanhe aqui até ficar pronto:',
    o.link,
  ].join('\n')
}
