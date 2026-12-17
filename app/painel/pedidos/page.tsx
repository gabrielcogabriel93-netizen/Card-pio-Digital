'use client'

import { PageSkeleton } from '@/components/PageLoading'
import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { log, logError, logCritical } from '@/lib/logger'
import { startAlarm, stopAlarm, isAudioBlocked, unlockAudio } from '@/lib/sound'
import { useEscapeKey } from '@/lib/useEscapeKey'
import { PushNotificationToggle } from '@/components/PushNotificationToggle'
import { AutoPrintToggle } from '@/components/AutoPrintToggle'
import { PAYMENT_METHODS, paymentMethodLabel } from '@/lib/paymentMethods'
import type { NotifiableStep } from '@/lib/orderStatusMessages'
import { toWhatsAppNumber } from '@/lib/phone'
import { OrderCourierPanel } from '@/components/painel/OrderCourierPanel'
import { OrderPaymentPanel, paymentText } from '@/components/painel/OrderPaymentPanel'
import { OrderEditPanel } from '@/components/painel/OrderEditPanel'
import { formatBRL } from '@/lib/money'
import { buildReceiptText, rawbtPrintUrl, receiptPrintStyle, type PaperWidth } from '@/lib/receipt'
import { toast, confirmDialog } from '@/components/Feedback'
import type { Courier, Order, OrderItem, OrderAutomationMode } from '@/types'
import {
  Loader2, Clock, CheckCircle, ChefHat, XCircle, Search, Printer, Bike, Store, MapPin, Wallet, Bot, Table2,
  BellRing, Volume2, Send, PackageCheck, MessageCircle, Pencil,
  Settings2,
} from 'lucide-react'

// Sem paginação ainda: os 200 mais recentes cobrem o dia de qualquer loja.
const MAX_ORDERS = 200
const ETA_CHOICES = [20, 35, 50]
const PAPER_KEY = 'painel:paper-width'

const columnStyles = {
  yellow: { bg: 'bg-amber-50', lgBg: 'lg:bg-amber-50', icon: 'text-amber-600', title: 'text-amber-900', badge: 'bg-amber-200 text-amber-900' },
  blue: { bg: 'bg-blue-50', lgBg: 'lg:bg-blue-50', icon: 'text-blue-600', title: 'text-blue-900', badge: 'bg-blue-200 text-blue-900' },
  purple: { bg: 'bg-purple-50', lgBg: 'lg:bg-purple-50', icon: 'text-purple-600', title: 'text-purple-900', badge: 'bg-purple-200 text-purple-900' },
  green: { bg: 'bg-green-50', lgBg: 'lg:bg-green-50', icon: 'text-green-600', title: 'text-green-900', badge: 'bg-green-200 text-green-900' },
  red: { bg: 'bg-red-50', lgBg: 'lg:bg-red-50', icon: 'text-red-600', title: 'text-red-900', badge: 'bg-red-200 text-red-900' },
} as const

const minutesSince = (iso: string) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))

export default function PedidosPage() {
  const supabase = useMemo(() => createClient(), [])
  const [orders, setOrders] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null)
  const [shippingFee, setShippingFee] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('')
  const [etaMinutes, setEtaMinutes] = useState<number>(35)
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState(false)
  const [search, setSearch] = useState('')
  const [trackingEnabled, setTrackingEnabled] = useState(true)
  const [establishmentId, setEstablishmentId] = useState('')
  const [establishmentName, setEstablishmentName] = useState('')
  const [storeCity, setStoreCity] = useState<string | null>(null)
  // Motoboys (migration 064). null = recurso ainda não ativado no banco.
  const [couriers, setCouriers] = useState<Courier[] | null>(null)
  const [tableLabelByTabId, setTableLabelByTabId] = useState<Map<string, string>>(new Map())
  // Fila de impressão: dois pedidos chegando juntos imprimem os dois, um
  // depois do outro (antes o segundo substituía o primeiro).
  const [printQueue, setPrintQueue] = useState<Order[]>([])
  const printOrder = printQueue[0] || null
  const enqueuePrint = useCallback((order: Order) => setPrintQueue((q) => [...q, { ...order }]), [])
  const [autoPrintEnabled, setAutoPrintEnabled] = useState<boolean | null>(null)
  const [printerLabel, setPrinterLabel] = useState('')
  const [paperWidth, setPaperWidth] = useState<PaperWidth>(80)
  const [orderAutomationMode, setOrderAutomationMode] = useState<OrderAutomationMode>('manual')
  const [cronLastRunAt, setCronLastRunAt] = useState<string | null>(null)
  const [cancelPrompt, setCancelPrompt] = useState<{ orderId: string; warning: string } | null>(null)
  const [cancelReason, setCancelReason] = useState('')
  // Pedidos novos que ninguém abriu ainda: enquanto houver algum, a
  // campainha toca.
  const [unseen, setUnseen] = useState<Set<string>>(new Set())
  const [audioBlocked, setAudioBlocked] = useState(false)
  const [, forceTick] = useState(0)
  // Celular: uma coluna por vez (abas de status) e ajustes recolhidos.
  const [mobileStatus, setMobileStatus] = useState<Order['status']>('pending')
  const [showTools, setShowTools] = useState(false)
  const autoPrintRef = useRef<boolean | null>(null)
  const establishmentIdRef = useRef('')
  // Pedidos que esta tela já conhece: o alerta de pedido novo sai uma vez
  // só, venha ele pelo tempo real ou pela recarga de segurança.
  const knownIdsRef = useRef<Set<string> | null>(null)

  const announceNewOrder = useCallback((newOrder: Order) => {
    if (newOrder.source !== 'balcao') {
      setUnseen((prev) => new Set(prev).add(newOrder.id))
      if (autoPrintRef.current === true) enqueuePrint(newOrder)
      if (document.visibilityState !== 'visible' && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification('Novo pedido!', { body: `${newOrder.customer_name} · ${formatBRL(Number(newOrder.total))}`, tag: newOrder.id })
        } catch {}
      }
    } else if (newOrder.status !== 'completed' && autoPrintRef.current === true) {
      // Venda de balcão mandada para a fila: imprime a comanda da
      // cozinha, sem campainha (foi o próprio lojista que lançou).
      enqueuePrint(newOrder)
    }
  }, [enqueuePrint])

  useEffect(() => {
    autoPrintRef.current = autoPrintEnabled
  }, [autoPrintEnabled])

  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(PAPER_KEY))
      if (saved === 58 || saved === 80) setPaperWidth(saved)
    } catch {}
    // Atualiza o "há X min" dos cards.
    const t = setInterval(() => forceTick((n) => n + 1), 30000)
    // O navegador só libera som depois de um toque: o primeiro clique em
    // qualquer lugar da tela já deixa a campainha pronta.
    const unlock = () => {
      unlockAudio().then((ok) => ok && setAudioBlocked(false))
    }
    window.addEventListener('pointerdown', unlock, { once: true })
    return () => {
      clearInterval(t)
      window.removeEventListener('pointerdown', unlock)
    }
  }, [])

  const allColumns: { status: Order['status']; label: string; icon: any; color: keyof typeof columnStyles }[] = [
    { status: 'pending', label: 'Novos', icon: Clock, color: 'yellow' },
    { status: 'confirmed', label: 'Aceitos', icon: CheckCircle, color: 'blue' },
    { status: 'preparing', label: 'Em preparo', icon: ChefHat, color: 'purple' },
    { status: 'completed', label: 'Concluídos', icon: PackageCheck, color: 'green' },
    { status: 'cancelled', label: 'Cancelados', icon: XCircle, color: 'red' },
  ]
  const columns = trackingEnabled ? allColumns : allColumns.filter((c) => ['pending', 'completed', 'cancelled'].includes(c.status))

  useEscapeKey(() => setSelectedOrder(null), !!selectedOrder && !cancelPrompt && !editing)
  useEscapeKey(() => setCancelPrompt(null), !!cancelPrompt)

  const loadOrders = useCallback(async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      const { data: est, error: estError } = await supabase
        .from('establishments')
        .select('id, name, address, order_tracking_enabled, auto_print_enabled, printer_label, order_automation_mode')
        .eq('owner_id', user.id)
        .single()
      if (estError) logError('painel:pedidos', 'erro ao buscar estabelecimento', estError)
      if (!est) return

      establishmentIdRef.current = est.id
      setEstablishmentId(est.id)
      setEstablishmentName(est.name)
      setStoreCity(est.address ? String(est.address).split(',').pop()?.trim() || null : null)
      supabase.from('couriers').select('*').eq('establishment_id', est.id).order('is_default', { ascending: false }).order('name')
        .then(({ data: cs, error: cErr }) => setCouriers(cErr ? null : ((cs as Courier[]) || [])))
      setTrackingEnabled(est.order_tracking_enabled ?? true)
      setAutoPrintEnabled(est.auto_print_enabled ?? null)
      setPrinterLabel(est.printer_label || '')
      setOrderAutomationMode(est.order_automation_mode || 'manual')

      if ((est.order_automation_mode || 'manual') === 'automatic') {
        const { data: health } = await supabase.from('cron_health').select('last_run_at').eq('job_name', 'advance-automatic-orders').maybeSingle()
        setCronLastRunAt(health?.last_run_at ?? null)
      }

      const [{ data, error }, { data: tabsData }] = await Promise.all([
        supabase.from('orders').select('*').eq('establishment_id', est.id).order('created_at', { ascending: false }).limit(MAX_ORDERS),
        supabase.from('table_tabs').select('id, restaurant_tables(label)').eq('establishment_id', est.id),
      ])
      if (error) logError('painel:pedidos', 'erro ao carregar pedidos', error)
      if (data) {
        const list = data as Order[]
        // Na recarga de segurança (tempo real caído), pedido novo também
        // toca a campainha e imprime.
        const known = knownIdsRef.current
        if (known) {
          for (const o of list) {
            if (!known.has(o.id) && o.status === 'pending') announceNewOrder(o)
          }
        }
        knownIdsRef.current = new Set(list.map((o) => o.id))
        setOrders(list)
      }
      if (tabsData) setTableLabelByTabId(new Map(tabsData.map((t: any) => [t.id, t.restaurant_tables?.label || '?'])))
    } catch (error) {
      logError('painel:pedidos', 'exceção ao carregar pedidos', error)
    } finally {
      setLoading(false)
    }
  }, [supabase, announceNewOrder])

  // Tempo real filtrado pela loja: atualiza só o pedido que mudou.
  // Robusto a: tela montada de novo antes da 1ª carga terminar (canal
  // órfão com o mesmo nome quebrava a inscrição -- "cannot add
  // postgres_changes callbacks after subscribe()"), queda da conexão
  // (reinscreve e recarrega) e app voltando do segundo plano.
  useEffect(() => {
    let cancelled = false
    let channel: ReturnType<typeof supabase.channel> | null = null
    let retry: ReturnType<typeof setTimeout> | null = null

    const subscribe = () => {
      const estId = establishmentIdRef.current
      if (cancelled || !estId) return
      const topic = `orders_${estId}`
      for (const old of supabase.getChannels()) {
        if (old.topic === `realtime:${topic}`) supabase.removeChannel(old)
      }
      channel = supabase
        .channel(topic)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `establishment_id=eq.${estId}` }, (payload) => {
          if (payload.eventType === 'INSERT') {
            const newOrder = payload.new as Order
            setOrders((prev) => [newOrder, ...prev.filter((o) => o.id !== newOrder.id)].slice(0, MAX_ORDERS))
            const known = knownIdsRef.current
            if (!known || !known.has(newOrder.id)) {
              known?.add(newOrder.id)
              announceNewOrder(newOrder)
            }
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as Order
            setOrders((prev) => prev.map((o) => (o.id === updated.id ? { ...o, ...updated } : o)))
            setSelectedOrder((prev) => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev))
          }
        })
        .subscribe((status) => {
          log('painel:pedidos', 'realtime', { status })
          if (cancelled) return
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            // Conexão caiu: recarrega e tenta de novo em alguns segundos.
            if (retry) clearTimeout(retry)
            retry = setTimeout(() => {
              loadOrders()
              subscribe()
            }, 5000)
          }
        })
    }

    loadOrders()
      .then(subscribe)
      .catch((err) => logError('painel:pedidos', 'erro ao iniciar tempo real', err))

    // Rede de segurança: no celular a conexão em tempo real cai quando o
    // app vai para segundo plano.
    const interval = setInterval(loadOrders, 60000)
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      loadOrders()
      if (!channel || channel.state !== 'joined') subscribe()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      if (retry) clearTimeout(retry)
      if (channel) supabase.removeChannel(channel)
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
      stopAlarm()
    }
  }, [loadOrders, supabase, announceNewOrder])

  // Campainha enquanto houver pedido novo não visto (e ainda pendente).
  const pendingUnseen = orders.filter((o) => unseen.has(o.id) && o.status === 'pending')
  useEffect(() => {
    if (pendingUnseen.length > 0) {
      setAudioBlocked(isAudioBlocked())
      startAlarm()
      document.title = `(${pendingUnseen.length}) Novo pedido!`
    } else {
      stopAlarm()
      document.title = 'Pedidos'
    }
  }, [pendingUnseen.length])

  // Impressão: abre quando printOrder muda (manual ou automática).
  useEffect(() => {
    if (!printOrder) return
    // setTimeout (e não requestAnimationFrame): o navegador pausa animações
    // com a janela minimizada ou atrás de outra, e a impressão automática
    // só sairia quando o lojista voltasse para a tela.
    const id = window.setTimeout(() => {
      window.print()
      setPrintQueue((q) => q.slice(1))
    }, 80)
    return () => window.clearTimeout(id)
  }, [printOrder])

  const openOrder = (order: Order) => {
    setSelectedOrder(order)
    setEditing(false)
    setShippingFee(order.shipping_fee > 0 ? String(order.shipping_fee) : '')
    setPaymentMethod(order.payment_method || '')
    setEtaMinutes(order.eta_minutes || 35)
    setUnseen((prev) => {
      const next = new Set(prev)
      next.delete(order.id)
      return next
    })
  }

  // Aviso ao cliente por notificação do app da loja (o texto sai do
  // status do pedido no servidor). Nunca trava o fluxo.
  const notifyCustomer = (order: Order, _step: NotifiableStep) => {
    if (order.source !== 'online') return
    fetch('/api/push/send-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_id: order.id }),
    }).catch((err) => logError('painel:pedidos', 'erro ao enviar push do pedido', err))
  }

  // Editar pedido (migration 066): até sair para entrega; Pix automático só depois de pago.
  const canEdit = (o: Order) =>
    ['pending', 'confirmed', 'preparing'].includes(o.status) && !o.dispatched_at &&
    !(o.payment_method === 'mercadopago_pix' && o.payment_status !== 'approved')

  const applyUpdated = (updated: Order) => {
    setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)))
    setSelectedOrder((prev) => (prev && prev.id === updated.id ? updated : prev))
  }

  // Todas as mudanças passam por funções do banco que mexem em pedido,
  // estoque e financeiro juntos (migration 045).
  const runAction = async (fn: () => Promise<{ data: unknown; error: { message: string } | null }>, successMessage: string, step: NotifiableStep | null) => {
    setSaving(true)
    try {
      const { data, error } = await fn()
      if (error) throw new Error(error.message)
      const updated = data as Order
      applyUpdated(updated)
      if (step) notifyCustomer(updated, step)
      toast.success(successMessage)
      return updated
    } catch (err: any) {
      const message = err?.message || 'Erro ao atualizar o pedido.'
      if (/já foi atualizado|não pode avançar/.test(message)) {
        toast(message)
        loadOrders()
      } else {
        toast.error(message)
        if (!/Pix automático|motivo/.test(message)) logCritical('painel:pedidos:acao', message, err, establishmentId)
      }
      return null
    } finally {
      setSaving(false)
    }
  }

  const feeToConfirm = (order: Order) => order.order_type === 'delivery' && !!order.shipping_fee_to_confirm

  const acceptOrder = async (order: Order, quick = false) => {
    if (feeToConfirm(order) && (quick || shippingFee.trim() === '')) {
      if (quick) openOrder(order)
      else toast.error('Digite a taxa de entrega deste pedido (0 para não cobrar).')
      return
    }
    const nextStatus = trackingEnabled ? 'confirmed' : 'completed'
    const updated = await runAction(
      async () => supabase.rpc('accept_order', {
        p_order_id: order.id,
        p_new_status: nextStatus,
        p_shipping_fee: quick ? null : (shippingFee.trim() === '' ? null : Number(shippingFee.replace(',', '.'))),
        p_payment_method: quick ? null : paymentMethod || null,
        p_eta_minutes: trackingEnabled ? (quick ? 35 : etaMinutes) : null,
      }),
      trackingEnabled ? 'Pedido aceito' : 'Pedido concluído',
      nextStatus
    )
    if (updated) {
      setUnseen((prev) => {
        const next = new Set(prev)
        next.delete(order.id)
        return next
      })
      if (autoPrintEnabled && quick) enqueuePrint(updated)
    }
  }

  const advance = (order: Order, newStatus: 'preparing' | 'completed') =>
    runAction(
      async () => supabase.rpc('advance_order', { p_order_id: order.id, p_new_status: newStatus, p_dispatch: false }),
      newStatus === 'preparing' ? 'Em preparo' : 'Pedido concluído',
      newStatus
    )

  const dispatch = (order: Order) =>
    runAction(
      async () => supabase.rpc('advance_order', { p_order_id: order.id, p_new_status: null, p_dispatch: true }),
      order.order_type === 'pickup' ? 'Cliente avisado: pronto para retirar' : 'Cliente avisado: saiu para entrega',
      'dispatched'
    )

  const confirmCancel = async () => {
    if (!cancelPrompt || !cancelReason.trim()) return
    const order = orders.find((o) => o.id === cancelPrompt.orderId)
    if (order?.payment_method === 'mercadopago_pix' && order.payment_status === 'approved') {
      const ok = await confirmDialog({
        title: 'Este pedido já foi pago pelo Pix automático',
        message: 'Cancelar aqui não devolve o dinheiro. Faça o estorno pelo app do Mercado Pago.',
        confirmLabel: 'Cancelar mesmo assim',
        danger: true,
      })
      if (!ok) return
    }
    const { orderId } = cancelPrompt
    const reason = cancelReason.trim()
    setCancelPrompt(null)
    await runAction(async () => supabase.rpc('cancel_order', { p_order_id: orderId, p_reason: reason }), 'Pedido cancelado', null)
  }

  const changePaper = (width: PaperWidth) => {
    setPaperWidth(width)
    try {
      localStorage.setItem(PAPER_KEY, String(width))
    } catch {}
  }

  const filteredOrders = orders.filter((o) => {
    if (!search.trim()) return true
    const term = search.trim().toLowerCase()
    const digits = term.replace(/\D/g, '')
    return o.customer_name.toLowerCase().includes(term) || (digits && o.customer_phone.replace(/\D/g, '').includes(digits)) || o.id.startsWith(term)
  })
  const ordersByStatus = (status: Order['status']) => filteredOrders.filter((o) => o.status === status)

  if (loading) {
    return (
      <PageSkeleton />
    )
  }

  const tableLabel = (order: Order) => tableLabelByTabId.get(order.table_tab_id || '') || '?'
  const courierName = (order: Order) => couriers?.find((c) => c.id === order.courier_id)?.name || null
  const waCustomer = (order: Order, text = '') => `https://wa.me/${toWhatsAppNumber(order.customer_phone)}${text ? `?text=${encodeURIComponent(text)}` : ''}`

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 lg:gap-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="page-title">Pedidos</h1>
            <p className="page-subtitle">Aceite, acompanhe e avise o cliente em cada etapa.</p>
          </div>
          <button
            type="button"
            onClick={() => setShowTools((v) => !v)}
            aria-expanded={showTools}
            className="btn-secondary shrink-0 px-3 text-sm lg:hidden"
          >
            <Settings2 size={16} aria-hidden="true" /> Som e impressora
          </button>
        </div>
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className={`${showTools ? 'flex' : 'hidden'} flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-3 lg:flex lg:flex-row lg:items-center lg:border-0 lg:bg-transparent lg:p-0`}>
            {establishmentId && <PushNotificationToggle establishmentId={establishmentId} />}
            {establishmentId && (
              <AutoPrintToggle
                establishmentId={establishmentId}
                autoPrintEnabled={autoPrintEnabled}
                printerLabel={printerLabel}
                onChange={({ autoPrintEnabled: next, printerLabel: nextLabel }) => {
                  setAutoPrintEnabled(next)
                  setPrinterLabel(nextLabel)
                }}
              />
            )}
            <select value={paperWidth} onChange={(e) => changePaper(Number(e.target.value) as PaperWidth)} className="input-field py-2 text-sm w-auto" aria-label="Largura do papel da impressora">
              <option value={80}>Papel 80 mm</option>
              <option value={58}>Papel 58 mm</option>
            </select>
            <Link href="/painel/impressora" className="text-sm text-primary-700 hover:underline whitespace-nowrap">Configurar impressora</Link>
          </div>
          <div className="relative lg:w-64">
            <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden="true" />
            <input type="search" placeholder="Nome, telefone ou nº" aria-label="Buscar pedido" className="input-field pl-10" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
      </div>

      {/* Pedido novo: faixa que chama atenção enquanto alguém não abrir */}
      {pendingUnseen.length > 0 && (
        <div className="rounded-2xl bg-comanda text-ink p-4 flex flex-col sm:flex-row sm:items-center gap-3 shadow-md animate-ring">
          <BellRing size={26} className="flex-shrink-0" />
          <div className="flex-1">
            <p className="font-display text-lg font-extrabold">
              {pendingUnseen.length === 1 ? 'Novo pedido!' : `${pendingUnseen.length} pedidos novos!`}
            </p>
            <p className="text-sm">
              {pendingUnseen[0].customer_name} · {formatBRL(Number(pendingUnseen[0].total))}
              {pendingUnseen[0].payment_method === 'mercadopago_pix' && pendingUnseen[0].payment_status !== 'approved' ? ' · aguardando Pix' : ''}
            </p>
          </div>
          <div className="flex gap-2">
            {audioBlocked && (
              <button onClick={async () => { if (await unlockAudio()) setAudioBlocked(false) }} className="btn-secondary text-sm py-2 bg-white/70">
                <Volume2 size={16} /> Ativar som
              </button>
            )}
            <button onClick={() => openOrder(pendingUnseen[0])} className="bg-ink text-white font-semibold rounded-lg px-4 py-2 text-sm">Abrir pedido</button>
          </div>
        </div>
      )}

      {orderAutomationMode === 'automatic' && (
        cronLastRunAt && Date.now() - new Date(cronLastRunAt).getTime() <= 5 * 60 * 1000 ? (
          <div className="card bg-primary-50 border border-primary-100 flex items-center gap-2 py-3">
            <Bot size={18} className="text-primary-600 flex-shrink-0" />
            <p className="text-sm text-gray-700">
              <strong>Automação ligada:</strong> os pedidos avançam sozinhos nos tempos de <Link href="/painel/configuracoes" className="underline">Configurações</Link>. Você ainda pode agir manualmente.
            </p>
          </div>
        ) : (
          <div className="card bg-amber-50 border border-amber-200 flex items-center gap-2 py-3">
            <Bot size={18} className="text-amber-600 flex-shrink-0" />
            <p className="text-sm text-gray-700">
              <strong>A automação pode estar parada.</strong> {cronLastRunAt ? `Última execução às ${new Date(cronLastRunAt).toLocaleTimeString('pt-BR')}.` : 'Ainda não vimos nenhuma execução.'} Avance os pedidos manualmente se notar atraso.
            </p>
          </div>
        )
      )}

      {/* Celular: abas por status, uma coluna por vez */}
      <div role="tablist" aria-label="Status dos pedidos" className="sticky top-[calc(4.5rem+env(safe-area-inset-top))] z-20 -mx-4 flex gap-2 overflow-x-auto bg-gray-50/95 px-4 py-2 backdrop-blur no-scrollbar lg:hidden">
        {columns.map((column) => {
          const count = ordersByStatus(column.status).length
          const active = mobileStatus === column.status
          return (
            <button
              key={column.status}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setMobileStatus(column.status)}
              className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition ${
                active ? 'border-primary-500 bg-primary-500 text-white' : 'border-gray-200 bg-white text-gray-700'
              }`}
            >
              {column.label}
              <span className={`min-w-[22px] rounded-full px-1.5 text-center text-xs tabular-nums ${active ? 'bg-white/20' : column.status === 'pending' && count > 0 ? 'bg-comanda text-[#14172B]' : 'bg-gray-100 text-gray-600'}`}>
                {count}
              </span>
            </button>
          )
        })}
      </div>

      {/* Kanban (computador) / coluna escolhida (celular) */}
      <div className="lg:flex lg:gap-4 lg:overflow-x-auto lg:pb-4 lg:snap-x">
        {columns.map((column) => {
          const columnOrders = ordersByStatus(column.status)
          const style = columnStyles[column.color]
          return (
            <section
              key={column.status}
              className={`${mobileStatus === column.status ? 'block' : 'hidden'} lg:block lg:min-w-[290px] lg:w-[290px] lg:flex-shrink-0 lg:snap-start`}
              aria-label={column.label}
            >
              <div className={`${style.lgBg} lg:rounded-2xl lg:p-3`}>
                <div className="hidden lg:flex items-center justify-between mb-3 px-1">
                  <div className="flex items-center gap-2">
                    <column.icon size={16} className={style.icon} />
                    <h3 className={`font-semibold ${style.title} text-sm`}>{column.label}</h3>
                  </div>
                  <span className={`${style.badge} text-xs font-bold px-2 py-0.5 rounded-full tabular-nums`}>{columnOrders.length}</span>
                </div>

                <div className="space-y-2.5 min-h-[160px]">
                  {columnOrders.map((order) => {
                    const age = minutesSince(order.status === 'pending' ? order.created_at : order.status_changed_at || order.created_at)
                    const late = order.status === 'pending' ? age >= 5 : order.eta_minutes && order.accepted_at ? minutesSince(order.accepted_at) > order.eta_minutes : false
                    const isNew = unseen.has(order.id)
                    return (
                      <div key={order.id} className={`bg-white rounded-2xl border ${isNew ? 'border-amber-400 ring-2 ring-amber-200' : 'border-gray-200/80'} shadow-sm`}>
                        <button onClick={() => openOrder(order)} className="w-full text-left p-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-gray-900 truncate">{order.customer_name}</p>
                              <p className="text-xs text-gray-500 font-mono">#{order.id.slice(0, 6)} · {order.items.reduce((s, i) => s + i.quantity, 0)} item(ns)</p>
                            </div>
                            <span className={`text-xs font-semibold tabular-nums whitespace-nowrap ${late ? 'text-red-600' : 'text-gray-500'}`}>
                              {age < 1 ? 'agora' : `${age} min`}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 mt-2 flex-wrap text-xs">
                            {order.source === 'mesa' && <span className="inline-flex items-center gap-1 text-orange-700 bg-orange-50 px-1.5 py-0.5 rounded"><Table2 size={11} /> Mesa {tableLabel(order)}</span>}
                            {order.edited_at && <span className="text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded font-semibold">Alterado</span>}
                            {order.source === 'balcao' && <span className="text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">{order.order_type === 'delivery' ? `Telefone · ${order.delivery_address?.neighborhood || 'entrega'}` : 'Balcão'}</span>}
                            {order.source === 'online' && (
                              <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded ${order.order_type === 'pickup' ? 'text-purple-700 bg-purple-50' : 'text-teal-700 bg-teal-50'}`}>
                                {order.order_type === 'pickup' ? <Store size={11} /> : <Bike size={11} />}
                                {order.order_type === 'pickup' ? 'Retirada' : order.delivery_address?.neighborhood || 'Entrega'}
                              </span>
                            )}
                            {order.payment_method === 'mercadopago_pix' && (
                              order.payment_status === 'approved'
                                ? <span className="text-green-700 bg-green-50 px-1.5 py-0.5 rounded font-semibold">Pix pago</span>
                                : <span className="text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded">Aguardando Pix</span>
                            )}
                            {order.status === 'pending' && feeToConfirm(order) && (
                              <span className="text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded font-semibold">Taxa a combinar</span>
                            )}
                            {order.dispatched_at && order.status !== 'completed' && (
                              <span className="text-teal-700 bg-teal-50 px-1.5 py-0.5 rounded">{order.order_type === 'pickup' ? 'Pronto' : 'Saiu'}</span>
                            )}
                            {couriers && couriers.length > 0 && order.order_type === 'delivery' && !['pending', 'cancelled', 'completed'].includes(order.status) && (
                              !order.courier_id
                                ? <span className="text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded font-semibold">Sem motoboy</span>
                                : <span className={`px-1.5 py-0.5 rounded ${order.courier_resend ? 'text-red-700 bg-red-50 font-semibold' : order.courier_sent_at ? 'text-gray-700 bg-gray-100' : 'text-amber-800 bg-amber-50'}`}>
                                    🛵 {courierName(order)}{order.courier_resend ? ' · reenviar' : order.courier_sent_at ? ' ✓' : ' · enviar'}
                                  </span>
                            )}
                          </div>
                          <p className="text-sm font-bold text-gray-900 mt-2 tabular-nums">{formatBRL(Number(order.total))}</p>
                        </button>
                        {/* Ação principal sem abrir o pedido */}
                        {order.status === 'pending' && !(order.payment_method === 'mercadopago_pix' && order.payment_status !== 'approved') && (
                          <div className="px-3 pb-3">
                            <button onClick={() => acceptOrder(order, true)} disabled={saving} className="btn-primary w-full text-sm py-2">
                              {feeToConfirm(order) ? 'Definir taxa e aceitar' : trackingEnabled ? 'Aceitar (35 min)' : 'Concluir'}
                            </button>
                          </div>
                        )}
                        {order.status === 'confirmed' && (
                          <div className="px-3 pb-3">
                            <button onClick={() => advance(order, 'preparing')} disabled={saving} className="btn-secondary w-full text-sm py-2">Iniciar preparo</button>
                          </div>
                        )}
                        {order.status === 'preparing' && (
                          <div className="px-3 pb-3">
                            {(order.source === 'online' || order.order_type === 'delivery') && !order.dispatched_at ? (
                              <button onClick={() => dispatch(order)} disabled={saving} className="btn-secondary w-full text-sm py-2">
                                {order.order_type === 'pickup' ? 'Pronto para retirar' : 'Saiu para entrega'}
                              </button>
                            ) : (
                              <button onClick={() => advance(order, 'completed')} disabled={saving} className="btn-secondary w-full text-sm py-2">Concluir</button>
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                  {columnOrders.length === 0 && (
                    <div className="py-10 text-center text-sm text-gray-500 lg:py-8">
                      {search ? 'Nenhum pedido encontrado nesta etapa.' : column.status === 'pending' ? 'Nenhum pedido esperando. Os novos aparecem aqui com som.' : 'Nenhum pedido nesta etapa.'}
                    </div>
                  )}
                </div>
              </div>
            </section>
          )
        })}
      </div>

      {/* Detalhe do pedido */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="order-title">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" onClick={() => setSelectedOrder(null)} />
          <div className="relative bg-white pb-safe rounded-t-3xl sm:rounded-t-3xl sm:rounded-2xl shadow-xl w-full sm:max-w-lg max-h-[92vh] overflow-y-auto animate-slide-up sm:animate-fade-in">
            <div className="sticky top-0 bg-white border-b border-gray-100 px-5 py-4 z-10">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 id="order-title" className="font-display text-lg font-extrabold text-gray-900 truncate">{selectedOrder.customer_name}</h2>
                  <p className="text-sm text-gray-500 font-mono">#{selectedOrder.id.slice(0, 8)} · {new Date(selectedOrder.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</p>
                </div>
                <div className="flex gap-2 flex-shrink-0">
                  <button onClick={() => enqueuePrint(selectedOrder)} className="btn-secondary text-sm py-2 px-3" title="Imprimir comanda"><Printer size={16} /></button>
                  <a href={rawbtPrintUrl(buildReceiptText(selectedOrder, { storeName: establishmentName, width: paperWidth, tableLabel: tableLabel(selectedOrder), courierName: courierName(selectedOrder) }))} className="btn-secondary text-sm py-2 px-3 sm:hidden" title="Imprimir na térmica (app RawBT)">Térmica</a>
                </div>
              </div>
              {selectedOrder.customer_phone && (
                <div className="flex gap-2 mt-3">
                  <a href={waCustomer(selectedOrder)} target="_blank" rel="noopener noreferrer" className="btn-secondary text-sm py-1.5 px-3"><MessageCircle size={15} /> {selectedOrder.customer_phone}</a>
                  <a href={waCustomer(selectedOrder, `Oi, ${selectedOrder.customer_name.split(' ')[0]}! Sobre seu pedido #${selectedOrder.id.slice(0, 6)}: está atrasando cerca de 10 minutos. Desculpe a demora!`)} target="_blank" rel="noopener noreferrer" className="btn-secondary text-sm py-1.5 px-3">Avisar atraso</a>
                </div>
              )}
            </div>

            <div className="p-5 space-y-4">
              {(selectedOrder.source === 'online' || selectedOrder.order_type === 'delivery') && (
                <div className="flex items-start gap-2 p-3 bg-gray-50 rounded-xl text-sm">
                  {selectedOrder.order_type === 'pickup' ? (
                    <><Store size={16} className="text-purple-600 flex-shrink-0 mt-0.5" /><span className="font-medium text-gray-800">Retirada no local</span></>
                  ) : (
                    <>
                      <MapPin size={16} className="text-teal-600 flex-shrink-0 mt-0.5" />
                      <div>
                        <p className="font-medium text-gray-800">Entrega</p>
                        {selectedOrder.delivery_address && (
                          <a
                            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${selectedOrder.delivery_address.street}, ${selectedOrder.delivery_address.number} - ${selectedOrder.delivery_address.neighborhood}`)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-gray-700 hover:underline"
                          >
                            {selectedOrder.delivery_address.street}, {selectedOrder.delivery_address.number}
                            {selectedOrder.delivery_address.complement && ` - ${selectedOrder.delivery_address.complement}`} · {selectedOrder.delivery_address.neighborhood}
                            {selectedOrder.delivery_address.reference && <span className="block text-xs text-gray-500">Referência: {selectedOrder.delivery_address.reference}</span>}
                          </a>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
              {selectedOrder.source === 'mesa' && (
                <div className="flex items-center gap-2 p-3 bg-orange-50 rounded-xl text-sm font-medium text-orange-800"><Table2 size={16} /> Mesa {tableLabel(selectedOrder)}</div>
              )}
              {selectedOrder.order_type === 'delivery' && selectedOrder.status !== 'cancelled' && couriers && (
                <OrderCourierPanel order={selectedOrder} couriers={couriers} storeName={establishmentName} storeCity={storeCity} onUpdated={applyUpdated} />
              )}

              <div className="space-y-2">
                {selectedOrder.items.map((item: OrderItem, index: number) => (
                  <div key={index} className="flex items-start justify-between gap-3 p-3 bg-gray-50 rounded-xl">
                    <div className="min-w-0">
                      <p className="font-semibold text-gray-900">{item.quantity}x {item.product_name}</p>
                      {item.variations?.map((v, i) => (
                        <p key={i} className="text-xs text-gray-600">{v.group_name}: {v.option_name}{v.price_delta > 0 ? ` (+${formatBRL(v.price_delta)})` : ''}</p>
                      ))}
                      {item.note && <p className="text-xs font-semibold text-amber-800 bg-amber-50 rounded px-1.5 py-0.5 mt-1 inline-block">Obs: {item.note}</p>}
                    </div>
                    <span className="font-medium text-gray-900 tabular-nums">{formatBRL(item.total_price)}</span>
                  </div>
                ))}
              </div>

              {selectedOrder.edited_at && (
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-amber-50 rounded-xl text-sm text-amber-900">
                  <span>Alterado pela loja às {new Date(selectedOrder.edited_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
                  <button type="button" onClick={() => enqueuePrint(selectedOrder)} className="inline-flex items-center gap-1 font-semibold underline"><Printer size={14} /> Imprimir comanda alterada</button>
                </div>
              )}
              {canEdit(selectedOrder) && (
                <button type="button" onClick={() => setEditing(true)} className="btn-secondary w-full text-sm"><Pencil size={15} /> Editar pedido (itens, endereço, taxa)</button>
              )}

              {selectedOrder.notes && (
                <div className="p-3 bg-amber-50 rounded-xl text-sm text-amber-900"><strong>Observações:</strong> {selectedOrder.notes}</div>
              )}

              <div className="border-t border-gray-100 pt-3 space-y-1.5 text-sm">
                <div className="flex justify-between"><span className="text-gray-600">Subtotal</span><span className="tabular-nums">{formatBRL(Number(selectedOrder.subtotal))}</span></div>
                {!!selectedOrder.discount && selectedOrder.discount > 0 && (
                  <div className="flex justify-between text-green-700"><span>Desconto {selectedOrder.coupon_code ? `(${selectedOrder.coupon_code})` : selectedOrder.discount_source === 'birthday' ? '(aniversário)' : selectedOrder.discount_source === 'loyalty' ? '(pontos)' : ''}</span><span className="tabular-nums">-{formatBRL(Number(selectedOrder.discount))}</span></div>
                )}
                {selectedOrder.order_type === 'delivery' && (
                  <div className="flex justify-between"><span className="text-gray-600">Entrega</span><span className="tabular-nums">{selectedOrder.status === 'pending' && feeToConfirm(selectedOrder) ? 'A combinar' : formatBRL(Number(selectedOrder.shipping_fee || 0))}</span></div>
                )}
                {Number(selectedOrder.card_fee) > 0 && (
                  <div className="flex justify-between"><span className="text-gray-600">Acréscimo do cartão</span><span className="tabular-nums">+{formatBRL(Number(selectedOrder.card_fee))}</span></div>
                )}
                {selectedOrder.payment_method && (
                  <div className="flex justify-between">
                    <span className="text-gray-600 flex items-center gap-1"><Wallet size={13} /> Pagamento</span>
                    <span>
                      {paymentText(selectedOrder as never)}
                      {selectedOrder.payment_method === 'dinheiro' && selectedOrder.change_for ? ` · troco p/ ${formatBRL(Number(selectedOrder.change_for))} (${formatBRL(Number(selectedOrder.change_for) - Number(selectedOrder.total))})` : ''}
                      {selectedOrder.payment_method === 'mercadopago_pix' && (selectedOrder.payment_status === 'approved' ? ' · pago' : ' · aguardando')}
                    </span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-lg pt-1"><span>Total</span><span className="tabular-nums">{formatBRL(Number(selectedOrder.total))}</span></div>
                {selectedOrder.status !== 'pending' && <OrderPaymentPanel order={selectedOrder as never} onUpdated={applyUpdated} />}
              </div>

              {selectedOrder.status === 'cancelled' && selectedOrder.cancellation_reason && (
                <div className="bg-red-50 rounded-xl p-3 text-sm text-red-800"><strong>Cancelado:</strong> {selectedOrder.cancellation_reason}</div>
              )}

              {selectedOrder.status === 'pending' && (
                <div className="border-t border-gray-100 pt-4 space-y-4">
                  {selectedOrder.payment_method === 'mercadopago_pix' && selectedOrder.payment_status !== 'approved' ? (
                    <p className="text-sm bg-amber-50 text-amber-900 rounded-xl p-3">Aguardando o cliente pagar o Pix. O pedido é aceito sozinho quando o pagamento cair.</p>
                  ) : (
                    <>
                      {trackingEnabled && (
                        <div>
                          <p className="text-sm font-medium text-gray-700 mb-2">Previsão para o cliente</p>
                          <div className="grid grid-cols-3 gap-2">
                            {ETA_CHOICES.map((m) => (
                              <button key={m} type="button" onClick={() => setEtaMinutes(m)} aria-pressed={etaMinutes === m} className={`py-2.5 rounded-xl border-2 text-sm font-semibold ${etaMinutes === m ? 'border-primary-500 bg-primary-50 text-primary-700' : 'border-gray-200 text-gray-700'}`}>
                                {m} min
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-3">
                        {selectedOrder.order_type === 'delivery' && (
                          <div>
                            <label htmlFor="ship-fee" className={`block text-xs mb-1 ${feeToConfirm(selectedOrder) ? 'text-amber-800 font-semibold' : 'text-gray-600'}`}>
                              {feeToConfirm(selectedOrder) ? 'Taxa de entrega (a combinar) *' : 'Taxa de entrega'}
                            </label>
                            <input
                              id="ship-fee"
                              inputMode="decimal"
                              className={`input-field text-sm ${feeToConfirm(selectedOrder) && shippingFee.trim() === '' ? 'border-amber-400' : ''}`}
                              value={shippingFee}
                              onChange={(e) => setShippingFee(e.target.value.replace(/[^\d,.]/g, ''))}
                              placeholder="0,00"
                              disabled={selectedOrder.payment_method === 'mercadopago_pix'}
                              title={selectedOrder.payment_method === 'mercadopago_pix' ? 'Pix automático já foi pago com esta taxa.' : undefined}
                            />
                            {feeToConfirm(selectedOrder) && <p className="text-[11px] text-gray-500 mt-1">O cliente pediu sem saber a taxa. Digite 0 para não cobrar.</p>}
                          </div>
                        )}
                        <div>
                          <label htmlFor="pay-method" className="block text-xs text-gray-600 mb-1">Pagamento</label>
                          <select id="pay-method" className="input-field text-sm" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                            <option value="">Como o cliente indicou</option>
                            {PAYMENT_METHODS.filter((p) => p.value !== 'mercadopago_pix').map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                          </select>
                        </div>
                      </div>
                    </>
                  )}
                  <div className="flex gap-3">
                    <button onClick={() => { setCancelReason(''); setCancelPrompt({ orderId: selectedOrder.id, warning: 'O cliente verá o motivo na página do pedido.' }) }} className="btn-secondary flex-1 text-red-600" disabled={saving}>Recusar</button>
                    {!(selectedOrder.payment_method === 'mercadopago_pix' && selectedOrder.payment_status !== 'approved') && (
                      <button onClick={() => acceptOrder(selectedOrder)} className="btn-primary flex-[2]" disabled={saving}>
                        {saving ? <Loader2 size={18} className="animate-spin" /> : trackingEnabled ? `Aceitar · ${etaMinutes} min` : 'Concluir pedido'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {(selectedOrder.status === 'confirmed' || selectedOrder.status === 'preparing') && (
                <div className="border-t border-gray-100 pt-4 space-y-2">
                  {(selectedOrder.source === 'online' || selectedOrder.order_type === 'delivery') && !selectedOrder.dispatched_at && (
                    <button onClick={() => dispatch(selectedOrder)} className="btn-primary w-full" disabled={saving}>
                      <Send size={16} /> {selectedOrder.order_type === 'pickup' ? 'Avisar: pronto para retirar' : 'Avisar: saiu para entrega'}
                    </button>
                  )}
                  <div className="flex gap-3">
                    <button onClick={() => { setCancelReason(''); setCancelPrompt({ orderId: selectedOrder.id, warning: 'O estoque baixado volta e o lançamento financeiro é removido.' }) }} className="btn-secondary flex-1 text-red-600" disabled={saving}>Cancelar</button>
                    {selectedOrder.status === 'confirmed' ? (
                      <button onClick={() => advance(selectedOrder, 'preparing')} className="btn-secondary flex-1" disabled={saving}>Iniciar preparo</button>
                    ) : null}
                    <button onClick={() => advance(selectedOrder, 'completed')} className="btn-secondary flex-1" disabled={saving}>Concluir</button>
                  </div>
                </div>
              )}

              {selectedOrder.status === 'completed' && (
                <div className="border-t border-gray-100 pt-4">
                  {selectedOrder.customer_rating && (
                    <p className="text-sm text-gray-700 mb-3">Avaliação do cliente: {'★'.repeat(selectedOrder.customer_rating)}{'☆'.repeat(5 - selectedOrder.customer_rating)}{selectedOrder.customer_review ? ` · "${selectedOrder.customer_review}"` : ''}</p>
                  )}
                  <button onClick={() => { setCancelReason(''); setCancelPrompt({ orderId: selectedOrder.id, warning: 'Estorna um pedido já concluído: o estoque volta e o lançamento financeiro é removido.' }) }} className="btn-secondary w-full text-red-600" disabled={saving}>
                    Cancelar / estornar pedido
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {editing && selectedOrder && (
        <OrderEditPanel
          order={selectedOrder}
          onClose={() => setEditing(false)}
          onSaved={(updated) => {
            applyUpdated({ ...selectedOrder, ...updated })
            setEditing(false)
            if (autoPrintEnabled) enqueuePrint({ ...selectedOrder, ...updated })
          }}
        />
      )}

      {cancelPrompt && (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="cancel-title">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" onClick={() => setCancelPrompt(null)} />
          <div className="relative bg-white pb-safe rounded-t-3xl sm:rounded-2xl shadow-xl w-full max-w-sm p-6 animate-slide-up sm:animate-fade-in">
            <h2 id="cancel-title" className="font-display text-lg font-extrabold text-gray-900 mb-1">Cancelar pedido</h2>
            <p className="text-sm text-gray-600 mb-4">{cancelPrompt.warning}</p>
            <div className="flex flex-wrap gap-2 mb-3">
              {['Produto em falta', 'Fora da área de entrega', 'Loja fechando', 'Cliente pediu'].map((r) => (
                <button key={r} type="button" onClick={() => setCancelReason(r)} className="text-xs border border-gray-200 rounded-full px-2.5 py-1 hover:bg-gray-50">{r}</button>
              ))}
            </div>
            <label htmlFor="cancel-reason" className="block text-sm font-medium text-gray-700 mb-1">Motivo</label>
            <textarea id="cancel-reason" className="input-field" rows={3} autoFocus value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="O cliente vai ver esse motivo." />
            <div className="flex gap-3 mt-4">
              <button onClick={() => setCancelPrompt(null)} className="btn-secondary flex-1" disabled={saving}>Voltar</button>
              <button onClick={confirmCancel} className="btn-danger flex-1" disabled={saving || !cancelReason.trim()}>Cancelar pedido</button>
            </div>
          </div>
        </div>
      )}

      {/* Comanda impressa (largura do papel escolhida acima) */}
      {printOrder && (
        <div className="print-area hidden print:block" style={receiptPrintStyle(paperWidth).box}>
          <pre style={receiptPrintStyle(paperWidth).text}>
            {buildReceiptText(printOrder, { storeName: establishmentName, width: paperWidth, tableLabel: tableLabel(printOrder), courierName: courierName(printOrder) })}
          </pre>
        </div>
      )}
    </div>
  )
}
