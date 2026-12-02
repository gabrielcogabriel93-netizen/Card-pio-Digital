'use client'

// Página do motoboy (link enviado no WhatsApp, migration 064): a entrega
// completa e dois botões, "Saí para entrega" e "Entreguei". Cada toque
// atualiza o painel da loja e avisa o cliente pelo acompanhamento.
import { useCallback, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { formatBRL } from '@/lib/money'
import { paymentMethodLabel } from '@/lib/paymentMethods'
import { toWhatsAppNumber } from '@/lib/phone'
import { mapsLink } from '@/lib/courier'
import { logError } from '@/lib/logger'
import { CheckCircle2, Loader2, MapPin, MessageCircle, Navigation, Phone, Bike } from 'lucide-react'

interface Delivery {
  order_id: string
  code: string
  status: string
  created_at: string
  dispatched_at: string | null
  completed_at: string | null
  customer_name: string
  customer_phone: string | null
  address: { street: string; number: string; neighborhood: string; complement?: string; reference?: string } | null
  items: { quantity: number; name: string; variations?: { option_name: string }[] }[]
  total: number
  shipping_fee: number
  payment_method: string | null
  payment_status: string | null
  change_for: number | null
  notes: string | null
  store_name: string
  store_whatsapp: string | null
  courier_name: string | null
}

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

export default function EntregaPage({ params }: { params: { token: string } }) {
  const [data, setData] = useState<Delivery | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'saiu' | 'entregue' | null>(null)

  const load = useCallback(async () => {
    if (!/^[0-9a-f-]{36}$/i.test(params.token)) return setError('Link de entrega inválido.')
    const { data: d, error: e } = await createClient().rpc('get_courier_delivery', { p_token: params.token })
    if (e) return setError(e.message)
    setData(d as Delivery)
  }, [params.token])

  useEffect(() => { load() }, [load])

  const act = async (action: 'saiu' | 'entregue') => {
    setBusy(action)
    const { data: order, error: e } = await createClient().rpc('courier_delivery_action', { p_token: params.token, p_action: action })
    if (e) {
      setBusy(null)
      return setError(e.message)
    }
    // Avisa o cliente (mesma rota do painel; o texto sai do estado do pedido).
    fetch('/api/push/send-order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ order_id: (order as { id: string }).id }) })
      .catch((err) => logError('entrega', 'erro ao avisar o cliente', err))
    await load()
    setBusy(null)
  }

  if (error && !data) {
    return <main className="min-h-screen flex items-center justify-center p-6 text-center bg-gray-50"><p className="text-gray-700">{error}</p></main>
  }
  if (!data) {
    return <main className="min-h-screen flex items-center justify-center bg-gray-50"><Loader2 className="animate-spin text-gray-400" /></main>
  }

  const a = data.address
  const map = mapsLink(a)
  const paidOnline = data.payment_method === 'mercadopago_pix' && data.payment_status === 'approved'
  const done = data.status === 'completed'
  const cancelled = data.status === 'cancelled'
  const change = data.payment_method === 'dinheiro' && data.change_for && Number(data.change_for) > Number(data.total) ? Number(data.change_for) - Number(data.total) : 0

  return (
    <main className="min-h-screen bg-gray-50 text-gray-900 pb-40">
      <header className="bg-gray-900 text-white px-5 pt-6 pb-5">
        <p className="text-sm opacity-80 flex items-center gap-1.5"><Bike size={15} /> {data.store_name}{data.courier_name ? ` · ${data.courier_name}` : ''}</p>
        <h1 className="font-display text-2xl font-extrabold mt-1">Entrega #{data.code}</h1>
        <p className="text-sm opacity-80">Pedido às {hhmm(data.created_at)}{data.dispatched_at ? ` · saiu às ${hhmm(data.dispatched_at)}` : ''}</p>
      </header>

      <div className="max-w-lg mx-auto p-4 space-y-3">
        {cancelled && <p className="rounded-xl bg-red-50 text-red-800 p-3 font-semibold">Este pedido foi cancelado pela loja. Não precisa entregar.</p>}
        {done && <p className="rounded-xl bg-green-50 text-green-800 p-3 font-semibold flex items-center gap-2"><CheckCircle2 size={18} /> Entrega concluída{data.completed_at ? ` às ${hhmm(data.completed_at)}` : ''}. Obrigado!</p>}
        {error && <p className="rounded-xl bg-amber-50 text-amber-900 p-3 text-sm">{error}</p>}

        <section className="bg-white rounded-2xl p-4 space-y-3 shadow-sm">
          <div>
            <p className="text-xs uppercase tracking-wide text-gray-500 font-semibold">Cliente</p>
            <p className="text-lg font-bold">{data.customer_name}</p>
          </div>
          {data.customer_phone && (
            <div className="grid grid-cols-2 gap-2">
              <a href={`tel:${data.customer_phone.replace(/\D/g, '')}`} className="btn-secondary text-sm py-2.5"><Phone size={16} /> Ligar</a>
              <a href={`https://wa.me/${toWhatsAppNumber(data.customer_phone)}`} target="_blank" rel="noopener noreferrer" className="btn-secondary text-sm py-2.5"><MessageCircle size={16} /> WhatsApp</a>
            </div>
          )}
          {a && (
            <div className="rounded-xl bg-gray-50 p-3">
              <p className="font-semibold flex items-start gap-2"><MapPin size={17} className="text-teal-600 mt-0.5 flex-shrink-0" /> {a.street}, {a.number}{a.complement ? `, ${a.complement}` : ''}</p>
              <p className="text-sm text-gray-700 ml-6">{a.neighborhood}{a.reference ? ` · ref.: ${a.reference}` : ''}</p>
              {map && <a href={map} target="_blank" rel="noopener noreferrer" className="btn-primary w-full mt-3 text-sm py-2.5"><Navigation size={16} /> Abrir no mapa</a>}
            </div>
          )}
        </section>

        <section className="bg-white rounded-2xl p-4 space-y-2 shadow-sm">
          <p className="text-xs uppercase tracking-wide text-gray-500 font-semibold">Itens</p>
          {data.items.map((it, i) => (
            <p key={i} className="text-sm"><strong>{it.quantity}x</strong> {it.name}{it.variations?.length ? <span className="text-gray-500"> ({it.variations.map((v) => v.option_name).join(', ')})</span> : null}</p>
          ))}
          {data.notes && <p className="text-sm bg-amber-50 text-amber-900 rounded-lg p-2"><strong>Obs.:</strong> {data.notes}</p>}
        </section>

        <section className={`rounded-2xl p-4 shadow-sm ${paidOnline ? 'bg-green-50' : 'bg-white'}`}>
          {paidOnline ? (
            <p className="font-bold text-green-800">Já pago pelo Pix online. Não cobrar o cliente.</p>
          ) : (
            <>
              <p className="flex justify-between text-lg font-bold"><span>Receber</span><span className="tabular-nums">{formatBRL(Number(data.total))}</span></p>
              <p className="text-sm text-gray-700">Pagamento: {paymentMethodLabel(data.payment_method)}</p>
              {change > 0 && <p className="mt-2 rounded-lg bg-amber-100 text-amber-900 p-2 font-semibold">Levar troco: {formatBRL(change)} (cliente paga com {formatBRL(Number(data.change_for))})</p>}
            </>
          )}
        </section>

        {data.store_whatsapp && (
          <a href={`https://wa.me/${toWhatsAppNumber(data.store_whatsapp)}?text=${encodeURIComponent(`Entrega #${data.code}: `)}`} target="_blank" rel="noopener noreferrer" className="block text-center text-sm text-gray-600 underline">Falar com a loja</a>
        )}
      </div>

      {!done && !cancelled && (
        <div className="fixed left-0 right-0 bottom-0 bg-white border-t border-gray-200 p-4 space-y-2" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)' }}>
          <div className="max-w-lg mx-auto grid gap-2">
            {!data.dispatched_at && (
              <button onClick={() => act('saiu')} disabled={!!busy || data.status === 'pending'} className="btn-secondary w-full py-3.5 text-base">
                {busy === 'saiu' ? <Loader2 size={18} className="animate-spin" /> : <Bike size={18} />} Saí para entrega
              </button>
            )}
            <button onClick={() => act('entregue')} disabled={!!busy || data.status === 'pending'} className="btn-primary w-full py-3.5 text-base">
              {busy === 'entregue' ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle2 size={18} />} Entreguei
            </button>
            {data.status === 'pending' && <p className="text-xs text-center text-gray-500">A loja ainda não aceitou este pedido.</p>}
          </div>
        </div>
      )}
    </main>
  )
}
