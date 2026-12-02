import { describe, it, expect } from 'vitest'
import { editSummary, rowsFromOrder, rowsPayload, rowsSubtotal, type EditRow } from './orderEdit'
import type { OrderItem } from '@/types'

const items: OrderItem[] = [
  { product_id: 'p', product_name: 'Pizza', quantity: 1, unit_price: 40, total_price: 40, variations: [{ group_name: 'Tamanho', option_name: 'Grande', price_delta: 0 }] },
  { product_id: 'c', product_name: 'Coca', quantity: 2, unit_price: 8, total_price: 16 },
]

describe('editar pedido', () => {
  it('sem mudança não gera resumo', () => {
    expect(editSummary(items, rowsFromOrder(items))).toBe('')
  })

  it('resume quantidade, item novo, item tirado, endereço e taxa', () => {
    const rows: EditRow[] = [
      { kind: 'keep', index: 0, quantity: 2, note: '' },
      { kind: 'new', item: { product_id: 'r', product_name: 'Refri', unit_price: 6 }, quantity: 1, note: '' },
    ]
    expect(editSummary(items, rows, { address: 'Rua B, 2', fee: [6, 4] })).toBe(
      'Pizza (Grande): 1 → 2 · + 1 Refri · − 2 Coca · novo endereço: Rua B, 2 · taxa de entrega R$ 6,00 → R$ 4,00',
    )
    expect(rowsSubtotal(rows, items)).toBe(86)
    expect(rowsPayload(rows)).toEqual([
      { keep: 0, quantity: 2, note: '' },
      { product_id: 'r', product_name: 'Refri', unit_price: 6, quantity: 1, note: null, total_price: 6 },
    ])
  })

  it('mudança só na observação do item aparece', () => {
    const rows = rowsFromOrder(items)
    rows[1] = { ...rows[1], note: 'gelada' } as EditRow
    expect(editSummary(items, rows)).toBe('Coca: obs. "gelada"')
  })
})
