'use client'

// Pedido por telefone (Balcão/PDV, migration 065): reconhece o cliente pelo
// telefone (nome, pontos, endereços salvos) e monta o endereço de entrega
// com a taxa pela regra do cardápio.
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { formatBRL } from '@/lib/money'
import { phoneOrderFee, type FeeRules } from '@/lib/phoneOrder'
import { MapPin, UserCheck } from 'lucide-react'

export interface DeliveryForm {
  street: string
  number: string
  complement: string
  reference: string
  neighborhood: string
  neighborhood_id: string | null
  feeOverride: string
}

export const EMPTY_DELIVERY: DeliveryForm = { street: '', number: '', complement: '', reference: '', neighborhood: '', neighborhood_id: null, feeOverride: '' }

interface SavedAddress { id: string; label: string | null; street: string; number: string; neighborhood: string | null; complement: string | null; reference: string | null }
interface Known { name: string; points: number; lastOrderAt: string | null; addresses: SavedAddress[] }

export function useFeeRules(establishmentId: string) {
  const [rules, setRules] = useState<FeeRules | null>(null)
  useEffect(() => {
    if (!establishmentId) return
    const supabase = createClient()
    Promise.all([
      supabase.from('establishments').select('delivery_fee, free_shipping_threshold, use_neighborhood_delivery_fee').eq('id', establishmentId).maybeSingle(),
      supabase.from('delivery_neighborhoods').select('id, name, fee').eq('establishment_id', establishmentId).eq('is_active', true).order('name'),
    ]).then(([e, n]) => {
      const neighborhoods = ((n.data || []) as { id: string; name: string; fee: number }[]).map((x) => ({ ...x, fee: Number(x.fee) }))
      setRules({
        useNeighborhoods: !!e.data?.use_neighborhood_delivery_fee && neighborhoods.length > 0,
        neighborhoods,
        deliveryFee: Number(e.data?.delivery_fee || 0),
        freeShippingThreshold: e.data?.free_shipping_threshold ? Number(e.data.free_shipping_threshold) : null,
      })
    })
  }, [establishmentId])
  return rules
}

/** Taxa que vai no pedido: digitada pela loja ou a da regra. */
export function deliveryFeeOf(form: DeliveryForm, rules: FeeRules | null, subtotal: number): number {
  const typed = form.feeOverride.trim()
  if (typed) {
    const v = Number(typed.includes(',') ? typed.replace(/\./g, '').replace(',', '.') : typed)
    if (Number.isFinite(v) && v >= 0) return Math.round(v * 100) / 100
  }
  return rules ? phoneOrderFee(rules, form.neighborhood_id, subtotal) : 0
}

export function deliveryMissing(form: DeliveryForm, rules: FeeRules | null): string[] {
  const miss: string[] = []
  if (!form.street.trim()) miss.push('rua')
  if (!form.number.trim()) miss.push('número')
  if (rules?.useNeighborhoods ? !form.neighborhood_id : !form.neighborhood.trim()) miss.push('bairro')
  return miss
}

interface Props {
  establishmentId: string
  phone: string
  onName: (name: string) => void
  value: DeliveryForm
  onChange: (v: DeliveryForm) => void
  rules: FeeRules | null
  subtotal: number
  delivery: boolean
  showErrors: boolean
}

export function PhoneOrderDelivery({ establishmentId, phone, onName, value, onChange, rules, subtotal, delivery, showErrors }: Props) {
  const [known, setKnown] = useState<Known | null>(null)
  const digits = phone.replace(/\D/g, '')

  // Cliente conhecido: nome, pontos e endereços salvos.
  useEffect(() => {
    setKnown(null)
    if (digits.length < 10) return
    const t = setTimeout(async () => {
      const supabase = createClient()
      const { data: c } = await supabase.from('customers').select('id, name, loyalty_points_balance, last_order_at').eq('establishment_id', establishmentId).eq('phone', digits).maybeSingle()
      if (!c) return
      const { data: addrs } = await supabase.from('customer_addresses').select('id, label, street, number, neighborhood, complement, reference').eq('customer_id', c.id).order('updated_at', { ascending: false }).limit(4)
      setKnown({ name: c.name, points: Number(c.loyalty_points_balance || 0), lastOrderAt: c.last_order_at, addresses: (addrs as SavedAddress[]) || [] })
      onName(c.name)
    }, 400)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- busca só quando o telefone muda
  }, [digits, establishmentId])

  const pickAddress = (a: SavedAddress) => {
    const nb = rules?.useNeighborhoods ? rules.neighborhoods.find((n) => n.name.toLowerCase() === (a.neighborhood || '').toLowerCase()) : null
    onChange({ ...value, street: a.street, number: a.number, complement: a.complement || '', reference: a.reference || '', neighborhood: a.neighborhood || '', neighborhood_id: nb?.id || null })
  }

  const fee = deliveryFeeOf(value, rules, subtotal)
  const miss = showErrors ? deliveryMissing(value, rules) : []
  const bad = (k: string) => (miss.includes(k) ? 'border-red-400' : '')

  return (
    <div className="space-y-3">
      {known && (
        <p className="text-sm text-green-800 bg-green-50 rounded-lg px-3 py-2 flex items-start gap-2">
          <UserCheck size={16} className="flex-shrink-0 mt-0.5" />
          <span>Cliente conhecido: <strong>{known.name}</strong>{known.points > 0 ? ` · ${known.points} pontos` : ''}{known.lastOrderAt ? ` · último pedido em ${new Date(known.lastOrderAt).toLocaleDateString('pt-BR')}` : ''}</span>
        </p>
      )}
      {delivery && (
        <div className="rounded-lg border border-gray-200 p-3 space-y-2">
          <p className="text-sm font-medium text-gray-800 flex items-center gap-1.5"><MapPin size={15} className="text-teal-600" /> Endereço de entrega</p>
          {known && known.addresses.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {known.addresses.map((a) => (
                <button key={a.id} type="button" onClick={() => pickAddress(a)} className="text-xs rounded-full border border-gray-300 px-2.5 py-1 hover:bg-gray-50">
                  {a.label || 'Endereço'}: {a.street}, {a.number}
                </button>
              ))}
            </div>
          )}
          <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-2">
            <input id="ph-street" aria-label="Rua" className={`input-field text-sm ${bad('rua')}`} placeholder="Rua" value={value.street} onChange={(e) => onChange({ ...value, street: e.target.value })} />
            <input id="ph-number" aria-label="Número" className={`input-field text-sm ${bad('número')}`} placeholder="Nº" value={value.number} onChange={(e) => onChange({ ...value, number: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            {rules?.useNeighborhoods ? (
              <select id="ph-nb" aria-label="Bairro" className={`input-field text-sm ${bad('bairro')}`} value={value.neighborhood_id || ''} onChange={(e) => { const nb = rules.neighborhoods.find((n) => n.id === e.target.value); onChange({ ...value, neighborhood_id: nb?.id || null, neighborhood: nb?.name || '' }) }}>
                <option value="">Bairro…</option>
                {rules.neighborhoods.map((n) => <option key={n.id} value={n.id}>{n.name} · {formatBRL(n.fee)}</option>)}
              </select>
            ) : (
              <input id="ph-nb" aria-label="Bairro" className={`input-field text-sm ${bad('bairro')}`} placeholder="Bairro" value={value.neighborhood} onChange={(e) => onChange({ ...value, neighborhood: e.target.value })} />
            )}
            <input id="ph-compl" aria-label="Complemento" className="input-field text-sm" placeholder="Complemento" value={value.complement} onChange={(e) => onChange({ ...value, complement: e.target.value })} />
          </div>
          <input id="ph-ref" aria-label="Referência" className="input-field text-sm" placeholder="Ponto de referência" value={value.reference} onChange={(e) => onChange({ ...value, reference: e.target.value })} />
          <div className="flex items-center gap-2 text-sm">
            <label htmlFor="ph-fee" className="text-gray-600">Taxa de entrega</label>
            <input id="ph-fee" className="input-field text-sm py-1.5 w-24" inputMode="decimal" placeholder={fee.toFixed(2).replace('.', ',')} value={value.feeOverride} onChange={(e) => onChange({ ...value, feeOverride: e.target.value.replace(/[^\d,.]/g, '') })} />
            <span className="text-xs text-gray-500">{value.feeOverride.trim() ? 'digitada' : rules?.freeShippingThreshold && subtotal >= rules.freeShippingThreshold ? 'grátis (acima do valor)' : 'pela regra da loja'}</span>
          </div>
        </div>
      )}
    </div>
  )
}
