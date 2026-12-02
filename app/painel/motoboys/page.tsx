'use client'

// Motoboys (migration 064): cadastro, motoboy padrão, acerto (pagamento)
// das entregas e histórico. A atribuição e o envio pelo WhatsApp ficam na
// tela de Pedidos.
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { logError } from '@/lib/logger'
import { formatBRL } from '@/lib/money'
import { toWhatsAppNumber, formatPhoneNumber } from '@/lib/phone'
import { PAY_MODE_LABEL, payRuleText, pendingByCourier } from '@/lib/courier'
import { toast, confirmDialog } from '@/components/Feedback'
import type { Courier, CourierPayMode, CourierSettlement } from '@/types'
import { Bike, CheckCircle2, Loader2, MessageCircle, Pencil, Plus, Star, Wallet, X } from 'lucide-react'

type Period = 'hoje' | 'ontem' | '7dias' | 'mes'
const PERIOD_LABEL: Record<Period, string> = { hoje: 'Hoje', ontem: 'Ontem', '7dias': 'Últimos 7 dias', mes: 'Este mês' }

interface OrderRow {
  id: string
  courier_id: string | null
  courier_fee: number | null
  courier_paid_at: string | null
  completed_at: string | null
  dispatched_at: string | null
  status: string
  customer_rating: number | null
}

const EMPTY = { id: '', name: '', whatsapp: '', pay_mode: 'taxa' as CourierPayMode, pay_per_delivery: '', daily_rate: '' }

function localDate(d: Date, tz: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}
function shift(date: string, days: number) {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}
const brDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`

export default function MotoboysPage() {
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [store, setStore] = useState<{ id: string; name: string; timezone: string } | null>(null)
  const [couriers, setCouriers] = useState<Courier[]>([])
  const [orders, setOrders] = useState<OrderRow[]>([])
  const [settlements, setSettlements] = useState<CourierSettlement[]>([])
  const [form, setForm] = useState<typeof EMPTY | null>(null)
  const [saving, setSaving] = useState(false)
  const [period, setPeriod] = useState<Period>('hoje')
  const [paying, setPaying] = useState<string | null>(null)

  const load = useCallback(async () => {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    const { data: est } = await supabase.from('establishments').select('id, name, timezone').eq('owner_id', user.id).maybeSingle()
    if (!est) return setLoading(false)
    const tz = est.timezone || 'America/Sao_Paulo'
    setStore({ id: est.id, name: est.name, timezone: tz })
    const since = new Date(Date.now() - 45 * 86400000).toISOString()
    const [c, o, s] = await Promise.all([
      supabase.from('couriers').select('*').eq('establishment_id', est.id).order('is_default', { ascending: false }).order('name'),
      supabase.from('orders').select('id, courier_id, courier_fee, courier_paid_at, completed_at, dispatched_at, status, customer_rating').eq('establishment_id', est.id).eq('order_type', 'delivery').not('courier_id', 'is', null).gte('created_at', since).limit(3000),
      supabase.from('courier_settlements').select('*').eq('establishment_id', est.id).order('paid_at', { ascending: false }).limit(20),
    ])
    if (c.error && /couriers/.test(c.error.message)) setPending(true)
    setCouriers((c.data as Courier[]) || [])
    setOrders((o.data as OrderRow[]) || [])
    setSettlements((s.data as CourierSettlement[]) || [])
    setLoading(false)
  }, [])

  useEffect(() => { load().catch((err) => { logError('painel:motoboys', 'erro ao carregar', err); setLoading(false) }) }, [load])

  const tz = store?.timezone || 'America/Sao_Paulo'
  const range = useMemo(() => {
    const today = localDate(new Date(), tz)
    if (period === 'hoje') return { from: today, to: today }
    if (period === 'ontem') return { from: shift(today, -1), to: shift(today, -1) }
    if (period === '7dias') return { from: shift(today, -6), to: today }
    return { from: `${today.slice(0, 8)}01`, to: today }
  }, [period, tz])

  const inRange = useMemo(() => orders.filter((o) => o.completed_at && localDate(new Date(o.completed_at), tz) >= range.from && localDate(new Date(o.completed_at), tz) <= range.to), [orders, range, tz])
  const toPay = useMemo(() => pendingByCourier(inRange, couriers, tz), [inRange, couriers, tz])
  const stats = useMemo(() => {
    const m = new Map<string, { deliveries: number; minutes: number[]; ratings: number[] }>()
    for (const o of orders) {
      if (o.status !== 'completed' || !o.courier_id) continue
      const s = m.get(o.courier_id) || { deliveries: 0, minutes: [], ratings: [] }
      s.deliveries++
      if (o.dispatched_at && o.completed_at) {
        const min = (Date.parse(o.completed_at) - Date.parse(o.dispatched_at)) / 60000
        if (min > 0 && min < 180) s.minutes.push(min)
      }
      if (o.customer_rating) s.ratings.push(o.customer_rating)
      m.set(o.courier_id, s)
    }
    return m
  }, [orders])

  const save = async () => {
    if (!store || !form) return
    if (!form.name.trim()) return toast.error('Digite o nome do motoboy.')
    const digits = form.whatsapp.replace(/\D/g, '')
    if (digits && (digits.length < 10 || digits.length > 13)) return toast.error('WhatsApp com DDD, por exemplo (21) 99999-0000.')
    setSaving(true)
    const row = {
      establishment_id: store.id,
      name: form.name.trim(),
      whatsapp: digits || null,
      pay_mode: form.pay_mode,
      pay_per_delivery: Number(String(form.pay_per_delivery).replace(',', '.')) || 0,
      daily_rate: form.pay_mode === 'diaria' ? Number(String(form.daily_rate).replace(',', '.')) || 0 : 0,
    }
    const supabase = createClient()
    const res = form.id
      ? await supabase.from('couriers').update(row).eq('id', form.id)
      : await supabase.from('couriers').insert({ ...row, is_default: couriers.filter((c) => c.is_active).length === 0 })
    setSaving(false)
    if (res.error) return toast.error('Não foi possível salvar: ' + res.error.message)
    toast.success(form.id ? 'Motoboy atualizado' : 'Motoboy cadastrado')
    setForm(null)
    load()
  }

  const setDefault = async (c: Courier | null) => {
    if (!store) return
    const supabase = createClient()
    // Tira o padrão atual antes (só pode haver um por loja).
    const cur = couriers.find((x) => x.is_default)
    if (cur) await supabase.from('couriers').update({ is_default: false }).eq('id', cur.id)
    if (c) {
      const { error } = await supabase.from('couriers').update({ is_default: true, is_active: true }).eq('id', c.id)
      if (error) return toast.error('Não foi possível marcar como padrão: ' + error.message)
      toast.success(`${c.name} vai receber todas as entregas automaticamente`)
    } else toast('Sem motoboy padrão: você escolhe em cada pedido')
    load()
  }

  const toggleActive = async (c: Courier) => {
    const { error } = await createClient().from('couriers').update({ is_active: !c.is_active, is_default: c.is_active ? false : c.is_default }).eq('id', c.id)
    if (error) return toast.error(error.message)
    load()
  }

  const pay = async (c: Courier, fromCash: boolean) => {
    const p = toPay.get(c.id)
    if (!p) return
    const ok = await confirmDialog({
      title: `Pagar ${formatBRL(p.amount)} para ${c.name}?`,
      message: `${p.deliveries} entrega(s) de ${brDate(range.from)}${range.from !== range.to ? ` a ${brDate(range.to)}` : ''}. Vai como saída no Financeiro${fromCash ? ' e sai do dinheiro do caixa' : ''}.`,
      confirmLabel: 'Pagar acerto',
    })
    if (!ok) return
    setPaying(c.id)
    const { error } = await createClient().rpc('pay_courier_settlement', { p_courier_id: c.id, p_from: range.from, p_to: range.to, p_from_cash: fromCash })
    setPaying(null)
    if (error) return toast.error(error.message)
    toast.success(`Acerto de ${c.name} pago e lançado no Financeiro`)
    load()
  }

  const summaryText = (c: Courier) => {
    const p = toPay.get(c.id)!
    return [`*Acerto · ${store?.name}*`, `${c.name}, ${PERIOD_LABEL[period].toLowerCase()} (${brDate(range.from)}${range.from !== range.to ? ` a ${brDate(range.to)}` : ''}):`, `Entregas: ${p.deliveries}`, `Valor: ${formatBRL(p.amount).replace(/ /g, ' ')}`, c.pay_mode === 'diaria' ? `(${p.days.size} diária(s) + entregas)` : ''].filter(Boolean).join('\n')
  }

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="animate-spin text-primary-500" /></div>

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Motoboys</h1>
          <p className="text-gray-600 mt-1">Cadastre quem faz suas entregas. O motoboy padrão entra sozinho em toda entrega; em Pedidos você troca e envia o pedido pelo WhatsApp dele.</p>
        </div>
        {!pending && <button onClick={() => setForm({ ...EMPTY })} className="btn-primary"><Plus size={18} /> Novo motoboy</button>}
      </div>

      {pending && <p className="card text-sm text-amber-800 bg-amber-50">O recurso de motoboys ainda não foi ativado no banco da plataforma (migration 064).</p>}

      {!pending && couriers.length === 0 && !form && (
        <div className="card text-center py-10 space-y-3">
          <Bike size={36} className="mx-auto text-primary-500" />
          <p className="font-semibold text-gray-900">Nenhum motoboy cadastrado</p>
          <p className="text-sm text-gray-600 max-w-md mx-auto">Cadastre o primeiro: ele vira o padrão e recebe todas as entregas. Depois é só tocar em &ldquo;Enviar para o motoboy&rdquo; em cada pedido.</p>
          <button onClick={() => setForm({ ...EMPTY })} className="btn-primary mx-auto"><Plus size={18} /> Cadastrar motoboy</button>
        </div>
      )}

      {form && (
        <div className="card space-y-4" role="dialog" aria-label={form.id ? 'Editar motoboy' : 'Novo motoboy'}>
          <div className="flex items-center justify-between"><h2 className="font-semibold text-gray-900">{form.id ? 'Editar motoboy' : 'Novo motoboy'}</h2><button onClick={() => setForm(null)} aria-label="Fechar" className="p-1 rounded hover:bg-gray-100"><X size={18} /></button></div>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="text-sm font-medium text-gray-700">Nome
              <input id="courier-name" className="input-field mt-1" value={form.name} maxLength={60} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Carlos" autoFocus />
            </label>
            <label className="text-sm font-medium text-gray-700">WhatsApp
              <input id="courier-whatsapp" className="input-field mt-1" inputMode="tel" value={form.whatsapp} onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} placeholder="(21) 99999-0000" />
            </label>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-gray-700 mb-1">Como ele recebe</legend>
            {(Object.keys(PAY_MODE_LABEL) as CourierPayMode[]).map((m) => (
              <label key={m} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm cursor-pointer ${form.pay_mode === m ? 'border-primary-500 bg-primary-50' : 'border-gray-200'}`}>
                <input type="radio" name="pay_mode" checked={form.pay_mode === m} onChange={() => setForm({ ...form, pay_mode: m })} /> {PAY_MODE_LABEL[m]}
              </label>
            ))}
          </fieldset>
          {form.pay_mode !== 'taxa' && (
            <div className="grid sm:grid-cols-2 gap-3">
              {form.pay_mode === 'diaria' && (
                <label className="text-sm font-medium text-gray-700">Valor da diária (R$)
                  <input id="courier-daily" className="input-field mt-1" inputMode="decimal" value={form.daily_rate} onChange={(e) => setForm({ ...form, daily_rate: e.target.value })} placeholder="Ex.: 40,00" />
                </label>
              )}
              <label className="text-sm font-medium text-gray-700">{form.pay_mode === 'diaria' ? 'Mais, por entrega (R$, opcional)' : 'Valor por entrega (R$)'}
                <input id="courier-per" className="input-field mt-1" inputMode="decimal" value={form.pay_per_delivery} onChange={(e) => setForm({ ...form, pay_per_delivery: e.target.value })} placeholder="Ex.: 5,00" />
              </label>
            </div>
          )}
          <p className="text-xs text-gray-500">{form.pay_mode === 'taxa' ? 'A taxa de entrega cobrada do cliente em cada pedido vai para o motoboy.' : form.pay_mode === 'fixo' ? 'Cada entrega concluída soma esse valor ao acerto dele.' : 'A diária conta uma vez por dia em que ele fez entrega.'}</p>
          <div className="flex gap-2 justify-end">
            <button onClick={() => setForm(null)} className="btn-secondary">Cancelar</button>
            <button onClick={save} disabled={saving} className="btn-primary">{saving ? <Loader2 size={16} className="animate-spin" /> : null} Salvar</button>
          </div>
        </div>
      )}

      {couriers.length > 0 && (
        <section className="space-y-3">
          {couriers.map((c) => {
            const s = stats.get(c.id)
            const avgMin = s?.minutes.length ? Math.round(s.minutes.reduce((a, b) => a + b, 0) / s.minutes.length) : null
            const avgRating = s?.ratings.length ? (s.ratings.reduce((a, b) => a + b, 0) / s.ratings.length).toFixed(1).replace('.', ',') : null
            return (
              <div key={c.id} className={`card flex flex-col sm:flex-row sm:items-center gap-3 ${!c.is_active ? 'opacity-60' : ''}`}>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-gray-900 flex flex-wrap items-center gap-2">
                    {c.name}
                    {c.is_default && <span className="text-[11px] font-semibold rounded-full bg-primary-100 text-primary-700 px-2 py-0.5">Padrão · recebe todas as entregas</span>}
                    {!c.is_active && <span className="text-[11px] rounded-full bg-gray-100 text-gray-600 px-2 py-0.5">Inativo</span>}
                  </p>
                  <p className="text-sm text-gray-600">{c.whatsapp ? formatPhoneNumber(c.whatsapp) : 'Sem WhatsApp'} · {payRuleText(c)}</p>
                  <p className="text-xs text-gray-500 mt-1">Últimos 45 dias: {s?.deliveries || 0} entrega(s){avgMin ? ` · ${avgMin} min da saída à entrega` : ''}{avgRating ? ` · nota ${avgRating}` : ''}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {c.is_active && !c.is_default && <button onClick={() => setDefault(c)} className="btn-secondary text-sm py-1.5"><Star size={14} /> Tornar padrão</button>}
                  {c.is_default && <button onClick={() => setDefault(null)} className="btn-secondary text-sm py-1.5">Tirar padrão</button>}
                  <button onClick={() => setForm({ id: c.id, name: c.name, whatsapp: c.whatsapp || '', pay_mode: c.pay_mode, pay_per_delivery: c.pay_per_delivery ? String(c.pay_per_delivery) : '', daily_rate: c.daily_rate ? String(c.daily_rate) : '' })} className="btn-secondary text-sm py-1.5"><Pencil size={14} /> Editar</button>
                  <button onClick={() => toggleActive(c)} className="text-sm text-gray-600 hover:underline px-2">{c.is_active ? 'Desativar' : 'Ativar'}</button>
                </div>
              </div>
            )
          })}
        </section>
      )}

      {couriers.length > 0 && (
        <section className="card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-gray-900 flex items-center gap-2"><Wallet size={18} /> Acerto dos motoboys</h2>
            <div className="flex flex-wrap gap-1" role="tablist" aria-label="Período">
              {(Object.keys(PERIOD_LABEL) as Period[]).map((p) => (
                <button key={p} role="tab" aria-selected={period === p} onClick={() => setPeriod(p)} className={`text-sm rounded-full px-3 py-1 ${period === p ? 'bg-primary-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>{PERIOD_LABEL[p]}</button>
              ))}
            </div>
          </div>
          {toPay.size === 0 ? (
            <p className="text-sm text-gray-500 flex items-center gap-2"><CheckCircle2 size={16} className="text-green-600" /> Nada a pagar neste período. Entregas aparecem aqui quando são concluídas.</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {couriers.filter((c) => toPay.has(c.id)).map((c) => {
                const p = toPay.get(c.id)!
                return (
                  <li key={c.id} className="py-3 flex flex-col sm:flex-row sm:items-center gap-2">
                    <div className="flex-1">
                      <p className="font-medium text-gray-900">{c.name}</p>
                      <p className="text-sm text-gray-600">{p.deliveries} entrega(s){c.pay_mode === 'diaria' ? ` · ${p.days.size} diária(s)` : ''} · <strong className="tabular-nums">{formatBRL(p.amount)}</strong></p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {c.whatsapp && (
                        <a href={`https://wa.me/${toWhatsAppNumber(c.whatsapp)}?text=${encodeURIComponent(summaryText(c))}`} target="_blank" rel="noopener noreferrer" className="btn-secondary text-sm py-1.5"><MessageCircle size={14} /> Enviar resumo</a>
                      )}
                      <button disabled={paying === c.id} onClick={() => pay(c, true)} className="btn-secondary text-sm py-1.5">Pago com dinheiro do caixa</button>
                      <button disabled={paying === c.id} onClick={() => pay(c, false)} className="btn-primary text-sm py-1.5">{paying === c.id ? <Loader2 size={14} className="animate-spin" /> : null} Pagar acerto</button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
          <p className="text-xs text-gray-500">O pagamento entra como saída no <Link href="/painel/financeiro" className="text-primary-700 underline">Financeiro</Link>. &ldquo;Pago com dinheiro do caixa&rdquo; também desconta do dinheiro esperado no fechamento do caixa.</p>
        </section>
      )}

      {settlements.length > 0 && (
        <section className="card space-y-2">
          <h2 className="font-semibold text-gray-900">Acertos pagos</h2>
          <ul className="divide-y divide-gray-100 text-sm">
            {settlements.map((s) => (
              <li key={s.id} className="py-2 flex justify-between gap-3">
                <span>{s.courier_name} · {brDate(s.period_start)}{s.period_start !== s.period_end ? ` a ${brDate(s.period_end)}` : ''} · {s.deliveries} entrega(s){s.paid_from_cash ? ' · do caixa' : ''}</span>
                <span className="tabular-nums font-medium">{formatBRL(Number(s.amount))}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
