// Acréscimo no cartão (crédito/débito). Mesma conta da função
// order_card_fee (migration 069): o servidor é quem vale, esta cópia só
// mostra o valor antes de fechar o pedido.
//   * Regra geral da loja: sem acréscimo, R$ por item ou % do preço do item.
//   * Produto com acréscimo próprio (R$ por unidade) vale no lugar da regra
//     geral; 0 = este produto não tem acréscimo.
//   * Pagamento dividido não recebe acréscimo automático.

import { formatBRL } from './money'

export type CardFeeMode = 'off' | 'fixed' | 'percent'

export interface CardFeeRule {
  card_fee_mode?: CardFeeMode | string | null
  card_fee_value?: number | string | null
  card_fee_credit?: boolean | null
  card_fee_debit?: boolean | null
}

export interface CardFeeItem {
  quantity: number
  unit_price: number
  product_id?: string | null
  combo_id?: string | null
}

export const CARD_METHODS = ['cartao_credito', 'cartao_debito'] as const

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

export function isCardMethod(method?: string | null): boolean {
  return method === 'cartao_credito' || method === 'cartao_debito'
}

/** A loja cobra acréscimo neste método (pela regra geral ou por algum produto)? */
export function cardFeeAppliesTo(rule: CardFeeRule | null | undefined, method?: string | null): boolean {
  if (!isCardMethod(method)) return false
  if (method === 'cartao_credito' && rule?.card_fee_credit === false) return false
  if (method === 'cartao_debito' && rule?.card_fee_debit === false) return false
  return true
}

export function hasCardFeeRule(rule: CardFeeRule | null | undefined): boolean {
  return (rule?.card_fee_mode === 'fixed' || rule?.card_fee_mode === 'percent') && Number(rule?.card_fee_value || 0) > 0
}

/** Acréscimo por unidade de um item (sem olhar a forma de pagamento). */
export function unitCardFee(rule: CardFeeRule | null | undefined, unitPrice: number, productFee?: number | string | null): number {
  if (productFee !== null && productFee !== undefined && productFee !== '') return round2(Math.max(0, Number(productFee) || 0))
  const value = Math.max(0, Number(rule?.card_fee_value || 0))
  if (rule?.card_fee_mode === 'fixed') return round2(value)
  if (rule?.card_fee_mode === 'percent') return round2((Math.max(0, unitPrice) * value) / 100)
  return 0
}

/**
 * Acréscimo do pedido. `productFees` traz o acréscimo próprio de cada
 * produto (id -> valor), só dos produtos que têm um.
 */
export function orderCardFee(
  rule: CardFeeRule | null | undefined,
  items: CardFeeItem[],
  method: string | null | undefined,
  productFees: Record<string, number | null | undefined> = {},
  split = false
): number {
  if (split || !cardFeeAppliesTo(rule, method)) return 0
  let total = 0
  for (const it of items) {
    const qty = Math.max(0, Math.floor(Number(it.quantity) || 0))
    const own = !it.combo_id && it.product_id ? productFees[it.product_id] : undefined
    total += unitCardFee(rule, Number(it.unit_price) || 0, own) * qty
  }
  return round2(total)
}

/** Texto curto da regra para o lojista e para o cliente. */
export function cardFeeRuleText(rule: CardFeeRule | null | undefined): string | null {
  if (!hasCardFeeRule(rule)) return null
  const v = Number(rule?.card_fee_value || 0)
  const amount = rule?.card_fee_mode === 'percent'
    ? `${String(v).replace('.', ',')}%`
    : formatBRL(v).replace(/\u00a0/g, ' ')
  const methods = [rule?.card_fee_credit !== false && 'crédito', rule?.card_fee_debit !== false && 'débito'].filter(Boolean).join(' e ')
  if (!methods) return null
  return `+ ${amount} por item no ${methods}`
}
