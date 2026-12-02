'use client'

// Bloco "Motoboy" no detalhe do pedido de entrega (migration 064): escolher
// ou trocar quem leva, enviar o pedido formatado para o WhatsApp dele e
// copiar o link do motoboy ("Saí" / "Entreguei").
import { useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { courierMessage } from '@/lib/courier'
import { toWhatsAppNumber } from '@/lib/phone'
import { toast } from '@/components/Feedback'
import type { Courier, Order } from '@/types'
import { Bike, CheckCircle2, Copy, Loader2, Send } from 'lucide-react'

interface Props {
  order: Order
  couriers: Courier[]
  storeName: string
  storeCity: string | null
  onUpdated: (order: Order) => void
}

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

export function courierLinkFor(order: Pick<Order, 'courier_token'>): string {
  return typeof window === 'undefined' || !order.courier_token ? '' : `${window.location.origin}/entrega/${order.courier_token}`
}

export function OrderCourierPanel({ order, couriers, storeName, storeCity, onUpdated }: Props) {
  const [busy, setBusy] = useState(false)
  const active = couriers.filter((c) => c.is_active || c.id === order.courier_id)
  const courier = couriers.find((c) => c.id === order.courier_id) || null
  const link = courierLinkFor(order)

  const assign = async (courierId: string) => {
    setBusy(true)
    const { data, error } = await createClient().rpc('assign_order_courier', { p_order_id: order.id, p_courier_id: courierId || null })
    setBusy(false)
    if (error) return toast.error(error.message)
    onUpdated(data as Order)
    if (courierId) toast.success('Motoboy definido')
  }

  const markSent = async () => {
    const { data, error } = await createClient().rpc('mark_courier_sent', { p_order_id: order.id })
    if (error) return toast.error(error.message)
    onUpdated(data as Order)
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link)
      toast.success('Link do motoboy copiado')
    } catch {
      toast('Copie o link: ' + link)
    }
  }

  if (couriers.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-gray-300 p-3 text-sm text-gray-600 flex items-center gap-2">
        <Bike size={16} className="text-gray-400" />
        <span className="flex-1">Cadastre seus motoboys para enviar o pedido pelo WhatsApp deles e controlar os repasses.</span>
        <Link href="/painel/motoboys" className="text-primary-700 font-semibold whitespace-nowrap">Cadastrar</Link>
      </div>
    )
  }

  const message = courier ? courierMessage({ storeName, storeCity, order, courierLink: link, edited: !!order.courier_resend }) : ''
  const waHref = courier?.whatsapp ? `https://wa.me/${toWhatsAppNumber(courier.whatsapp)}?text=${encodeURIComponent(message)}` : null

  return (
    <div className="rounded-xl border border-gray-200 p-3 space-y-2">
      <div className="flex items-center gap-2">
        <Bike size={16} className="text-teal-600 flex-shrink-0" />
        <label htmlFor="order-courier" className="text-sm font-semibold text-gray-800">Motoboy</label>
        <select
          id="order-courier"
          className="input-field text-sm py-1.5 flex-1"
          value={order.courier_id || ''}
          disabled={busy || !!order.courier_paid_at || order.status === 'cancelled'}
          onChange={(e) => assign(e.target.value)}
        >
          <option value="">Escolher motoboy…</option>
          {active.map((c) => <option key={c.id} value={c.id}>{c.name}{c.is_default ? ' (padrão)' : ''}</option>)}
        </select>
        {busy && <Loader2 size={16} className="animate-spin text-gray-400" />}
      </div>

      {courier && (
        <>
          {order.courier_resend ? (
            <p className="text-xs font-semibold text-red-700 bg-red-50 rounded px-2 py-1">O pedido mudou depois do envio: reenvie para {courier.name}.</p>
          ) : order.courier_sent_at ? (
            <p className="text-xs text-green-700 flex items-center gap-1"><CheckCircle2 size={13} /> Enviado às {hhmm(order.courier_sent_at)} para {courier.name}</p>
          ) : (
            <p className="text-xs text-amber-700">Ainda não enviado para {courier.name}.</p>
          )}
          <div className="flex gap-2">
            {waHref ? (
              <a href={waHref} target="_blank" rel="noopener noreferrer" onClick={markSent} className="btn-primary flex-1 text-sm py-2">
                <Send size={15} /> {order.courier_sent_at && !order.courier_resend ? 'Enviar de novo' : 'Enviar para o motoboy'}
              </a>
            ) : (
              <Link href="/painel/motoboys" className="btn-secondary flex-1 text-sm py-2">Cadastre o WhatsApp de {courier.name}</Link>
            )}
            <button type="button" onClick={copyLink} className="btn-secondary text-sm py-2 px-3" title="Copiar o link do motoboy"><Copy size={15} /></button>
          </div>
          {order.dispatched_at && order.status !== 'completed' && <p className="text-xs text-teal-700">Saiu para entrega às {hhmm(order.dispatched_at)}.</p>}
        </>
      )}
    </div>
  )
}
