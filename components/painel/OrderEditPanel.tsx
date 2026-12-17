'use client'

// Editar pedido (migration 066): quantidade, tirar e pôr item, endereço,
// taxa e observação, até o pedido sair para entrega. O banco recalcula
// total, desconto, estoque e Financeiro; o cliente vê a mudança no link.
import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { formatBRL } from '@/lib/money'
import { orderCardFee } from '@/lib/cardFee'
import { useCardFeeRule } from '@/lib/useCardFeeRule'
import { logError } from '@/lib/logger'
import { toast } from '@/components/Feedback'
import { useEscapeKey } from '@/lib/useEscapeKey'
import { editSummary, itemLabel, rowsFromOrder, rowsPayload, rowsSubtotal, rowUnit, type EditRow, type NewItem } from '@/lib/orderEdit'
import { PhoneOrderDelivery, useFeeRules, deliveryFeeOf, deliveryMissing, type DeliveryForm } from './PhoneOrderDelivery'
import { VariationModal } from './VariationModal'
import { PizzaOrderModal, type PizzaOrderResult } from '@/components/PizzaOrderModal'
import { ComboOrderModal, type ComboOrderResult } from '@/components/ComboOrderModal'
import type { Order, Product, Combo, CartItem } from '@/types'
import { Minus, Plus, Trash2, X, Search, Loader2, AlertTriangle, StickyNote } from 'lucide-react'

interface Props {
  order: Order
  onClose: () => void
  onSaved: (o: Order) => void
}

const formOf = (o: Order): DeliveryForm => ({
  street: o.delivery_address?.street || '',
  number: o.delivery_address?.number || '',
  complement: o.delivery_address?.complement || '',
  reference: o.delivery_address?.reference || '',
  neighborhood: o.delivery_address?.neighborhood || '',
  neighborhood_id: (o.delivery_address as { neighborhood_id?: string | null } | null)?.neighborhood_id || null,
  feeOverride: String(Number(o.shipping_fee || 0).toFixed(2)).replace('.', ','),
})

const sameAddress = (a: DeliveryForm, b: DeliveryForm) =>
  (['street', 'number', 'complement', 'reference', 'neighborhood'] as const).every((k) => a[k].trim() === b[k].trim()) && a.neighborhood_id === b.neighborhood_id

export function OrderEditPanel({ order, onClose, onSaved }: Props) {
  const isDelivery = order.order_type === 'delivery'
  const [rows, setRows] = useState<EditRow[]>(() => rowsFromOrder(order.items))
  const [noteOpen, setNoteOpen] = useState<number | null>(null)
  const [notes, setNotes] = useState(order.notes || '')
  const initialForm = useMemo(() => formOf(order), [order])
  const [form, setForm] = useState<DeliveryForm>(initialForm)
  const rules = useFeeRules(isDelivery ? order.establishment_id : '')
  const cardData = useCardFeeRule(order.establishment_id)
  const [saving, setSaving] = useState(false)
  const [showErrors, setShowErrors] = useState(false)

  // Adicionar item
  const [picker, setPicker] = useState(false)
  const [search, setSearch] = useState('')
  const [products, setProducts] = useState<Product[] | null>(null)
  const [combos, setCombos] = useState<Combo[]>([])
  const [variationFor, setVariationFor] = useState<Product | null>(null)
  const [pizzaFor, setPizzaFor] = useState<Product | null>(null)
  const [comboFor, setComboFor] = useState<Combo | null>(null)

  useEscapeKey(onClose, !variationFor && !pizzaFor && !comboFor)

  useEffect(() => {
    if (!picker || products) return
    const supabase = createClient()
    Promise.all([
      supabase.from('products').select('*').eq('establishment_id', order.establishment_id).eq('is_active', true).order('display_order'),
      supabase.from('combos').select('*').eq('establishment_id', order.establishment_id).eq('is_active', true).order('display_order'),
    ]).then(([p, c]) => {
      if (p.error) logError('painel:editar-pedido', 'erro ao carregar produtos', p.error)
      setProducts((p.data as Product[]) || [])
      setCombos((c.data as Combo[]) || [])
    })
  }, [picker, products, order.establishment_id])

  const subtotal = rowsSubtotal(rows, order.items)
  const oldSubtotal = Number(order.subtotal || 0)
  const oldDiscount = Number(order.discount || 0)
  const discount = (() => {
    if (!oldDiscount) return 0
    if (order.discount_source === 'coupon' || order.discount_source === 'loyalty' || order.discount_source === 'birthday') {
      return oldSubtotal > 0 ? Math.round((subtotal * oldDiscount) / oldSubtotal * 100) / 100 : 0
    }
    return Math.min(oldDiscount, subtotal)
  })()
  const fee = isDelivery ? deliveryFeeOf(form, rules, subtotal) : 0
  // Acréscimo no cartão recalculado sobre os itens novos (igual ao servidor).
  const cardFee = orderCardFee(
    cardData.rule,
    rows.map((r) => {
      const src = r.kind === 'keep' ? order.items[r.index] : r.item
      return { product_id: src?.product_id, combo_id: src?.combo_id ?? null, unit_price: rowUnit(r, order.items), quantity: r.quantity }
    }),
    order.payment_method,
    cardData.productFees,
    !!order.payment_splits?.length
  )
  const total = Math.max(0, Math.round((subtotal - discount + fee + cardFee) * 100) / 100)
  const addressChanged = isDelivery && !sameAddress(form, initialForm)
  const feeChanged = isDelivery && Math.abs(fee - Number(order.shipping_fee || 0)) > 0.004
  const notesChanged = notes.trim() !== (order.notes || '').trim()
  const summary = editSummary(order.items, rows, {
    address: addressChanged ? `${form.street.trim()}, ${form.number.trim()}${form.neighborhood ? ` - ${form.neighborhood}` : ''}` : null,
    fee: feeChanged ? [Number(order.shipping_fee || 0), fee] : null,
    notes: notesChanged,
  })
  const changed = summary !== ''
  const pixPaid = order.payment_method === 'mercadopago_pix' && order.payment_status === 'approved'
  const totalDiff = Math.round((total - Number(order.total)) * 100) / 100

  const setQty = (i: number, q: number) => setRows((r) => r.map((x, k) => (k === i ? { ...x, quantity: Math.min(99, Math.max(1, q)) } : x)))
  const removeRow = (i: number) => setRows((r) => r.filter((_, k) => k !== i))
  const setNote = (i: number, note: string) => setRows((r) => r.map((x, k) => (k === i ? { ...x, note } : x)))

  const addNew = (item: NewItem) => {
    setRows((r) => [...r, { kind: 'new', item, quantity: 1, note: '' }])
    setPicker(false)
    setSearch('')
    toast.success(`${itemLabel(item)} adicionado`)
  }

  const pickProduct = async (p: Product) => {
    if (p.pizza_flavor_id) return setPizzaFor(p)
    const { count } = await createClient().from('variation_groups').select('id', { count: 'exact', head: true }).eq('product_id', p.id)
    if (count) return setVariationFor(p)
    addNew({ product_id: p.id, product_name: p.name, unit_price: Number(p.price), image_url: p.image_url, variations: [] })
  }

  const onVariations = (p: Product, variations: CartItem['variations']) => {
    setVariationFor(null)
    addNew({ product_id: p.id, product_name: p.name, unit_price: Number(p.price) + variations.reduce((a, v) => a + Number(v.price_delta), 0), image_url: p.image_url, variations })
  }
  const onPizza = (p: Product, r: PizzaOrderResult) => {
    setPizzaFor(null)
    addNew({ product_id: p.id, product_name: p.name, unit_price: r.unitPrice, image_url: p.image_url, variations: r.variations })
  }
  const onCombo = (c: Combo, r: ComboOrderResult) => {
    setComboFor(null)
    addNew({ product_id: c.id, product_name: c.name, unit_price: r.unitPrice, image_url: c.image_url ?? undefined, variations: r.variations, combo_id: r.comboId, combo_selections: r.selections })
  }

  const q = search.trim().toLowerCase()
  const found = products
    ? [
        ...combos.filter((c) => !q || c.name.toLowerCase().includes(q)).map((c) => ({ kind: 'combo' as const, id: c.id, name: c.name, price: Number(c.price), combo: c })),
        ...products.filter((p) => !q || p.name.toLowerCase().includes(q)).map((p) => ({ kind: 'product' as const, id: p.id, name: p.name, price: Number(p.price), product: p })),
      ].slice(0, 30)
    : []

  const save = async () => {
    if (!rows.length) return toast.error('O pedido precisa ter pelo menos um item. Para tirar tudo, cancele o pedido.')
    if (isDelivery && deliveryMissing(form, rules).length) {
      setShowErrors(true)
      return toast.error('Complete o endereço de entrega.')
    }
    setSaving(true)
    const changes: Record<string, unknown> = { items: rowsPayload(rows), summary }
    if (addressChanged) changes.delivery_address = { street: form.street, number: form.number, complement: form.complement, reference: form.reference, neighborhood: form.neighborhood, neighborhood_id: form.neighborhood_id }
    if (feeChanged) changes.shipping_fee = fee
    if (notesChanged) changes.notes = notes
    const { data, error } = await createClient().rpc('edit_order', { p_order_id: order.id, p_changes: changes })
    setSaving(false)
    if (error) {
      if (/function .*edit_order|does not exist|schema cache/i.test(error.message)) return toast.error('A edição de pedidos ainda não foi ativada. Rode a migration 066 no Supabase.')
      return toast.error(error.message)
    }
    const updated = data as Order
    fetch('/api/push/send-order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ order_id: order.id, kind: 'edited' }) }).catch(() => {})
    toast.success(updated.courier_resend ? 'Pedido atualizado. Reenvie para o motoboy.' : 'Pedido atualizado')
    onSaved(updated)
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="edit-title">
      <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative bg-white pb-safe rounded-t-3xl sm:rounded-t-3xl sm:rounded-2xl shadow-xl w-full sm:max-w-lg max-h-[94vh] flex flex-col animate-slide-up sm:animate-fade-in">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 id="edit-title" className="font-display text-lg font-extrabold text-gray-900">Editar pedido</h2>
            <p className="text-sm text-gray-500 truncate">{order.customer_name} · #{order.id.slice(0, 8)}</p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100" aria-label="Fechar"><X size={20} /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {pixPaid && (
            <p className="text-sm bg-amber-50 text-amber-900 rounded-xl p-3 flex gap-2"><AlertTriangle size={16} className="flex-shrink-0 mt-0.5" /> Este pedido já foi pago no Pix automático ({formatBRL(Number(order.total))}). Se o total mudar, a diferença você cobra ou devolve direto com o cliente.</p>
          )}

          <div className="space-y-2">
            {rows.map((r, i) => {
              const it = r.kind === 'keep' ? order.items[r.index] : r.item
              if (!it) return null
              return (
                <div key={i} className="rounded-xl bg-gray-50 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-gray-900 text-sm">{itemLabel(it)}{r.kind === 'new' && <span className="ml-1.5 text-[11px] font-semibold text-green-700 bg-green-100 rounded px-1.5 py-0.5">novo</span>}</p>
                      <p className="text-xs text-gray-500">{formatBRL(rowUnit(r, order.items))} cada</p>
                    </div>
                    <span className="text-sm font-medium tabular-nums">{formatBRL(rowUnit(r, order.items) * r.quantity)}</span>
                  </div>
                  <div className="flex items-center justify-between mt-2">
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => setQty(i, r.quantity - 1)} disabled={r.quantity <= 1} className="p-1.5 rounded-lg border border-gray-200 bg-white disabled:opacity-40" aria-label="Diminuir"><Minus size={14} /></button>
                      <span className="w-8 text-center font-semibold tabular-nums" aria-label="Quantidade">{r.quantity}</span>
                      <button type="button" onClick={() => setQty(i, r.quantity + 1)} className="p-1.5 rounded-lg border border-gray-200 bg-white" aria-label="Aumentar"><Plus size={14} /></button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => setNoteOpen(noteOpen === i ? null : i)} className={`p-1.5 rounded-lg text-xs inline-flex items-center gap-1 ${r.note ? 'text-amber-800' : 'text-gray-600'} hover:bg-white`}><StickyNote size={14} /> {r.note ? 'Obs.' : 'Observação'}</button>
                      <button type="button" onClick={() => removeRow(i)} className="p-1.5 rounded-lg text-red-600 hover:bg-white" aria-label={`Tirar ${it.product_name}`}><Trash2 size={15} /></button>
                    </div>
                  </div>
                  {(noteOpen === i || r.note) && (
                    <input className="input-field text-sm mt-2" aria-label={`Observação de ${it.product_name}`} placeholder="Ex.: sem cebola" value={r.note} onChange={(e) => setNote(i, e.target.value)} maxLength={200} />
                  )}
                </div>
              )
            })}
            {!rows.length && <p className="text-sm text-red-700 bg-red-50 rounded-xl p-3">Sem itens. Adicione um item ou, para desistir de tudo, cancele o pedido.</p>}
          </div>

          {!picker ? (
            <button type="button" onClick={() => setPicker(true)} className="btn-secondary w-full text-sm"><Plus size={16} /> Adicionar item</button>
          ) : (
            <div className="rounded-xl border border-gray-200 p-3 space-y-2">
              <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input autoFocus className="input-field text-sm pl-9" placeholder="Buscar no cardápio" aria-label="Buscar no cardápio" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              {!products ? (
                <p className="text-sm text-gray-500 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Carregando cardápio…</p>
              ) : (
                <ul className="max-h-56 overflow-y-auto divide-y divide-gray-100">
                  {found.map((f) => {
                    const out = f.kind === 'product' && f.product.track_stock && f.product.stock_qty < 1
                    return (
                      <li key={f.id}>
                        <button type="button" disabled={out} onClick={() => (f.kind === 'combo' ? setComboFor(f.combo) : pickProduct(f.product))} className="w-full flex justify-between gap-2 py-2 text-left text-sm hover:bg-gray-50 disabled:opacity-40">
                          <span>{f.name}{f.kind === 'combo' && <span className="ml-1 text-xs text-primary-700">combo</span>}{out && <span className="ml-1 text-xs text-red-600">sem estoque</span>}</span>
                          <span className="tabular-nums text-gray-600">{formatBRL(f.price)}</span>
                        </button>
                      </li>
                    )
                  })}
                  {!found.length && <li className="py-2 text-sm text-gray-500">Nada encontrado.</li>}
                </ul>
              )}
              <button type="button" onClick={() => { setPicker(false); setSearch('') }} className="text-sm text-gray-600 underline">Fechar busca</button>
            </div>
          )}

          {isDelivery && (
            <PhoneOrderDelivery
              establishmentId={order.establishment_id}
              phone=""
              onName={() => {}}
              value={form}
              onChange={(v) => setForm(v.neighborhood_id !== form.neighborhood_id ? { ...v, feeOverride: '' } : v)}
              rules={rules}
              subtotal={subtotal}
              delivery
              showErrors={showErrors}
            />
          )}

          <div>
            <label htmlFor="edit-notes" className="block text-sm font-medium text-gray-700 mb-1">Observação do pedido</label>
            <textarea id="edit-notes" className="input-field text-sm" rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>

          <div className="border-t border-gray-100 pt-3 space-y-1 text-sm">
            <div className="flex justify-between"><span className="text-gray-600">Subtotal</span><span className="tabular-nums">{formatBRL(subtotal)}</span></div>
            {discount > 0 && <div className="flex justify-between text-green-700"><span>Desconto</span><span className="tabular-nums">-{formatBRL(discount)}</span></div>}
            {isDelivery && <div className="flex justify-between"><span className="text-gray-600">Entrega</span><span className="tabular-nums">{formatBRL(fee)}</span></div>}
            {cardFee > 0 && <div className="flex justify-between"><span className="text-gray-600">Acréscimo do cartão</span><span className="tabular-nums">+{formatBRL(cardFee)}</span></div>}
            <div className="flex justify-between font-bold text-base pt-1"><span>Novo total</span><span className="tabular-nums">{formatBRL(total)}</span></div>
            {totalDiff !== 0 && (
              <p className={`text-xs text-right ${totalDiff > 0 ? 'text-amber-700' : 'text-green-700'}`}>
                {totalDiff > 0 ? `${formatBRL(totalDiff)} a mais que antes` : `${formatBRL(-totalDiff)} a menos que antes`}
                {order.payment_splits?.length ? ' · a divisão do pagamento será refeita' : ''}
              </p>
            )}
          </div>
          {changed && <p className="text-xs text-gray-600 bg-gray-50 rounded-lg p-2.5"><strong>O cliente vai ver:</strong> {summary}</p>}
        </div>

        <div className="px-5 py-4 border-t border-gray-100 flex gap-3">
          <button type="button" onClick={onClose} className="btn-secondary flex-1" disabled={saving}>Voltar</button>
          <button type="button" onClick={save} className="btn-primary flex-[2]" disabled={saving || !changed || !rows.length}>
            {saving ? <Loader2 size={18} className="animate-spin" /> : 'Salvar alterações'}
          </button>
        </div>
      </div>

      {variationFor && <VariationModal product={variationFor} onConfirm={(v) => onVariations(variationFor, v)} onClose={() => setVariationFor(null)} />}
      {pizzaFor && pizzaFor.pizza_flavor_id && (
        <PizzaOrderModal productId={pizzaFor.id} productName={pizzaFor.name} productImageUrl={pizzaFor.image_url} pizzaFlavorId={pizzaFor.pizza_flavor_id} establishmentId={pizzaFor.establishment_id} onConfirm={(r) => onPizza(pizzaFor, r)} onClose={() => setPizzaFor(null)} />
      )}
      {comboFor && (
        <ComboOrderModal comboId={comboFor.id} comboName={comboFor.name} comboImageUrl={comboFor.image_url} comboPrice={comboFor.price} establishmentId={comboFor.establishment_id} onConfirm={(r) => onCombo(comboFor, r)} onClose={() => setComboFor(null)} />
      )}
    </div>
  )
}
