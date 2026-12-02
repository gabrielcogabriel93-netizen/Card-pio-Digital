// Editar pedido (migration 066): a lista final de itens que vai para
// edit_order e o resumo legível do que mudou ("Pizza 1 → 2 · + 1 Refri"),
// que o cliente vê no link do pedido.
import { formatBRL } from './money'
import type { OrderItem } from '@/types'

export type NewItem = Pick<OrderItem, 'product_id' | 'product_name' | 'unit_price' | 'image_url' | 'variations' | 'combo_id' | 'combo_selections'>

export type EditRow =
  | { kind: 'keep'; index: number; quantity: number; note: string }
  | { kind: 'new'; item: NewItem; quantity: number; note: string }

export function rowsFromOrder(items: OrderItem[]): EditRow[] {
  return items.map((it, index) => ({ kind: 'keep', index, quantity: it.quantity, note: it.note || '' }))
}

export function itemLabel(it: Pick<OrderItem, 'product_name' | 'variations'>): string {
  const v = (it.variations || []).map((x) => x.option_name).filter(Boolean)
  return v.length ? `${it.product_name} (${v.join(', ')})` : it.product_name
}

const money = (n: number) => formatBRL(n).replace(/ /g, ' ')

export function rowUnit(row: EditRow, items: OrderItem[]): number {
  return row.kind === 'keep' ? Number(items[row.index]?.unit_price || 0) : Number(row.item.unit_price || 0)
}

export function rowsSubtotal(rows: EditRow[], items: OrderItem[]): number {
  return Math.round(rows.reduce((a, r) => a + rowUnit(r, items) * r.quantity, 0) * 100) / 100
}

/** O que vai em p_changes.items. */
export function rowsPayload(rows: EditRow[]) {
  return rows.map((r) =>
    r.kind === 'keep'
      ? { keep: r.index, quantity: r.quantity, note: r.note.trim() }
      : { ...r.item, quantity: r.quantity, note: r.note.trim() || null, total_price: Math.round(r.item.unit_price * r.quantity * 100) / 100 },
  )
}

export interface EditExtras {
  address?: string | null
  fee?: [number, number] | null
  notes?: boolean
}

/** Resumo curto do que a loja mudou. Vazio quando nada mudou. */
export function editSummary(items: OrderItem[], rows: EditRow[], extras: EditExtras = {}): string {
  const parts: string[] = []
  const kept = new Set<number>()
  for (const r of rows) {
    if (r.kind === 'keep') {
      kept.add(r.index)
      const old = items[r.index]
      if (!old) continue
      if (old.quantity !== r.quantity) parts.push(`${itemLabel(old)}: ${old.quantity} → ${r.quantity}`)
      else if ((old.note || '').trim() !== r.note.trim()) parts.push(`${itemLabel(old)}: obs. "${r.note.trim() || 'sem observação'}"`)
    } else {
      parts.push(`+ ${r.quantity} ${itemLabel(r.item)}`)
    }
  }
  items.forEach((it, i) => {
    if (!kept.has(i)) parts.push(`− ${it.quantity} ${itemLabel(it)}`)
  })
  if (extras.address) parts.push(`novo endereço: ${extras.address}`)
  if (extras.fee && extras.fee[0] !== extras.fee[1]) parts.push(`taxa de entrega ${money(extras.fee[0])} → ${money(extras.fee[1])}`)
  if (extras.notes) parts.push('observação do pedido alterada')
  return parts.join(' · ')
}
