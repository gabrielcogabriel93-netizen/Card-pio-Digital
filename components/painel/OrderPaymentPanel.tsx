'use client'

// Trocar ou dividir a forma de pagamento de um pedido já aceito
// (migration 065), para o caixa bater no fechamento.
import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { formatBRL, roundCents } from '@/lib/money'
import { orderCardFee } from '@/lib/cardFee'
import { useCardFeeRule } from '@/lib/useCardFeeRule'
import { paymentMethodLabel } from '@/lib/paymentMethods'
import { toast } from '@/components/Feedback'
import { PaymentSplitEditor, splitsPayload, splitsTotal, type SplitRow } from './PaymentSplitEditor'
import type { Order } from '@/types'
import { Wallet } from 'lucide-react'

type Split = { method: string; amount: number }

export function paymentText(o: Pick<Order, 'payment_method'> & { payment_splits?: Split[] | null }): string {
  if (o.payment_splits?.length) return o.payment_splits.map((s) => `${paymentMethodLabel(s.method)} ${formatBRL(Number(s.amount))}`).join(' + ')
  return paymentMethodLabel(o.payment_method)
}

export function OrderPaymentPanel({ order, onUpdated }: { order: Order & { payment_splits?: Split[] | null }; onUpdated: (o: Order) => void }) {
  const [editing, setEditing] = useState(false)
  const [method, setMethod] = useState(order.payment_method || '')
  const [rows, setRows] = useState<SplitRow[]>([])
  const [busy, setBusy] = useState(false)
  const cardData = useCardFeeRule(editing ? order.establishment_id : null)
  if (order.payment_method === 'mercadopago_pix' || order.status === 'cancelled') return null

  // Sem o acréscimo do cartão: é sobre este valor que a divisão é feita
  // e o acréscimo é recalculado para a forma escolhida (migration 069).
  const base = roundCents(Number(order.total) - Number(order.card_fee || 0))
  const isSplit = rows.length > 1
  const newCardFee = orderCardFee(cardData.rule, order.items, method, cardData.productFees, isSplit)
  const newTotal = roundCents(base + newCardFee)

  const start = () => {
    setMethod(order.payment_method || '')
    setRows(order.payment_splits?.length ? order.payment_splits.map((s) => ({ method: s.method, amount: String(s.amount).replace('.', ',') })) : [])
    setEditing(true)
  }

  const save = async () => {
    const splits = splitsPayload(rows)
    if (splits && Math.abs(splitsTotal(rows) - base) > 0.009) return toast.error(`As partes precisam somar ${formatBRL(base)}.`)
    if (!splits && !method) return toast.error('Escolha a forma de pagamento.')
    setBusy(true)
    const { data, error } = await createClient().rpc('set_order_payment', { p_order_id: order.id, p_method: method || null, p_splits: splits })
    setBusy(false)
    if (error) return toast.error(error.message)
    onUpdated(data as Order)
    setEditing(false)
    toast.success('Pagamento atualizado')
  }

  if (!editing) {
    return (
      <button type="button" onClick={start} className="text-xs text-primary-700 hover:underline inline-flex items-center gap-1">
        <Wallet size={12} /> Alterar ou dividir o pagamento
      </button>
    )
  }
  return (
    <div className="rounded-xl border border-gray-200 p-3 space-y-3">
      <p className="text-sm font-semibold text-gray-800">Como o cliente pagou?</p>
      <PaymentSplitEditor total={base} method={method} onMethod={setMethod} rows={rows} onRows={setRows} idPrefix={`pay-${order.id.slice(0, 6)}`} />
      <p className="text-sm text-gray-700">
        Total: <strong className="tabular-nums">{formatBRL(newTotal)}</strong>
        {newCardFee > 0 && <span className="text-gray-500"> (com {formatBRL(newCardFee)} de acréscimo do cartão)</span>}
        {!isSplit && newCardFee === 0 && Number(order.card_fee) > 0 && <span className="text-gray-500"> (sem o acréscimo do cartão)</span>}
      </p>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setEditing(false)} className="btn-secondary text-sm py-1.5">Cancelar</button>
        <button type="button" onClick={save} disabled={busy} className="btn-primary text-sm py-1.5">Salvar</button>
      </div>
    </div>
  )
}
