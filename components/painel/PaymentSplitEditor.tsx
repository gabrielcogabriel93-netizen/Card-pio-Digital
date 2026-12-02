'use client'

// Forma de pagamento com divisão (migration 065): uma forma só, ou partes
// (ex.: R$ 25 no Pix + R$ 15 em dinheiro) que precisam fechar o total.
import { formatBRL } from '@/lib/money'
import { PAYMENT_METHODS } from '@/lib/paymentMethods'
import { Plus, X } from 'lucide-react'

export interface SplitRow { method: string; amount: string }

const METHODS = PAYMENT_METHODS.filter((p) => p.value !== 'mercadopago_pix')
const num = (v: string) => { const t = v.replace(/[^\d.,]/g, ''); const x = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t); return Number.isFinite(x) ? x : 0 }

export function splitsTotal(rows: SplitRow[]): number {
  return Math.round(rows.reduce((a, r) => a + num(r.amount), 0) * 100) / 100
}

export function splitsPayload(rows: SplitRow[]) {
  return rows.length > 1 ? rows.map((r) => ({ method: r.method, amount: num(r.amount) })) : null
}

interface Props {
  total: number
  method: string
  onMethod: (m: string) => void
  rows: SplitRow[]
  onRows: (rows: SplitRow[]) => void
  idPrefix: string
}

export function PaymentSplitEditor({ total, method, onMethod, rows, onRows, idPrefix }: Props) {
  const split = rows.length > 1
  const sum = splitsTotal(rows)
  const missing = Math.round((total - sum) * 100) / 100

  if (!split) {
    return (
      <div className="space-y-1.5">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {METHODS.map((p) => (
            <button key={p.value} type="button" onClick={() => onMethod(p.value)} aria-pressed={method === p.value} className={`rounded-lg border-2 px-2 py-2 text-sm ${method === p.value ? 'border-primary-500 bg-primary-50 text-primary-700 font-semibold' : 'border-gray-200 text-gray-700'}`}>
              {p.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => onRows([{ method: method || 'pix', amount: '' }, { method: method === 'dinheiro' ? 'pix' : 'dinheiro', amount: '' }])} className="text-sm text-primary-700 hover:underline">Dividir o pagamento (ex.: parte Pix, parte dinheiro)</button>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="flex gap-2">
          <select id={`${idPrefix}-m-${i}`} aria-label={`Forma da parte ${i + 1}`} className="input-field text-sm py-2 flex-1" value={r.method} onChange={(e) => onRows(rows.map((x, k) => (k === i ? { ...x, method: e.target.value } : x)))}>
            {METHODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          <input id={`${idPrefix}-v-${i}`} aria-label={`Valor da parte ${i + 1}`} className="input-field text-sm py-2 w-28" inputMode="decimal" placeholder="R$" value={r.amount} onChange={(e) => onRows(rows.map((x, k) => (k === i ? { ...x, amount: e.target.value } : x)))} />
          {rows.length > 2 && <button type="button" onClick={() => onRows(rows.filter((_, k) => k !== i))} className="p-2 rounded hover:bg-gray-100" aria-label="Tirar esta parte"><X size={15} /></button>}
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className={missing === 0 ? 'text-green-700' : 'text-amber-700'}>
          {missing === 0 ? 'Fecha o total' : missing > 0 ? `Faltam ${formatBRL(missing)}` : `Passou ${formatBRL(-missing)}`}
          {missing > 0 && (
            <button type="button" className="ml-2 underline" onClick={() => { const last = rows.length - 1; onRows(rows.map((x, k) => (k === last ? { ...x, amount: String((num(x.amount) + missing).toFixed(2)).replace('.', ',') } : x))) }}>completar na última</button>
          )}
        </span>
        <span className="flex gap-3">
          {rows.length < 4 && <button type="button" onClick={() => onRows([...rows, { method: 'pix', amount: '' }])} className="text-primary-700 inline-flex items-center gap-1"><Plus size={14} /> parte</button>}
          <button type="button" onClick={() => onRows([])} className="text-gray-600 underline">uma forma só</button>
        </span>
      </div>
    </div>
  )
}
