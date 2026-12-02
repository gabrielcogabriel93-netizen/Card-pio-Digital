'use client'

// Trocar ou dividir a forma de pagamento de um pedido já aceito
// (migration 065), para o caixa bater no fechamento.
import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { formatBRL } from '@/lib/money'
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
  if (order.payment_method === 'mercadopago_pix' || order.status === 'cancelled') return null

  const start = () => {
    setMethod(order.payment_method || '')
    setRows(order.payment_splits?.length ? order.payment_splits.map((s) => ({ method: s.method, amount: String(s.amount).replace('.', ',') })) : [])
    setEditing(true)
  }

  const save = async () => {
    const splits = splitsPayload(rows)
    if (splits && Math.abs(splitsTotal(rows) - Number(order.total)) > 0.009) return toast.error(`As partes precisam somar ${formatBRL(Number(order.total))}.`)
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
      <p className="text-sm font-semibold text-gray-800">Como o cliente pagou {formatBRL(Number(order.total))}?</p>
      <PaymentSplitEditor total={Number(order.total)} method={method} onMethod={setMethod} rows={rows} onRows={setRows} idPrefix={`pay-${order.id.slice(0, 6)}`} />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setEditing(false)} className="btn-secondary text-sm py-1.5">Cancelar</button>
        <button type="button" onClick={save} disabled={busy} className="btn-primary text-sm py-1.5">Salvar</button>
      </div>
    </div>
  )
}
