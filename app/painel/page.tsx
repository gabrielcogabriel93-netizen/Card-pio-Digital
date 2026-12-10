'use client'

import { useState, useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'
import { log, logError } from '@/lib/logger'
import Link from 'next/link'
import type { Order, DashboardStats, BusinessType } from '@/types'
import { paymentMethodLabel } from '@/lib/paymentMethods'
import { ShareStoreCard } from '@/components/painel/ShareStoreCard'
import { ShoppingCart, Package, AlertTriangle, ArrowRight, Clock, Bike, Store, ChefHat, Layers, Settings, Wallet, CheckCircle2, Circle, ImageIcon, Palette, ListOrdered, QrCode, Megaphone, ChevronRight, Coffee } from 'lucide-react'
import { isCustomStoreColor } from '@/lib/brand'
import { SALE_STATUSES } from '@/lib/salesReport'

const BUSINESS_TYPE_LABEL: Record<BusinessType, string> = {
  preparo: 'Com preparo',
  pronto: 'Produto pronto',
  hibrido: 'Misto (preparo + pronto)',
}
const BUSINESS_TYPE_ICON: Record<BusinessType, any> = {
  preparo: ChefHat,
  pronto: Package,
  hibrido: Layers,
}

export default function Dashboard() {
  const [stats, setStats] = useState<DashboardStats>({
    pending_orders: 0,
    today_revenue: 0,
    average_ticket: 0,
    low_stock_products: 0,
    delivery_orders_today: 0,
    pickup_orders_today: 0,
    balcao_orders_today: 0,
  })
  const [recentOrders, setRecentOrders] = useState<Order[]>([])
  const [businessType, setBusinessType] = useState<BusinessType>('preparo')
  const [trackingEnabled, setTrackingEnabled] = useState(true)
  const [loading, setLoading] = useState(true)
  const [firstName, setFirstName] = useState('')
  const [store, setStore] = useState<{ slug: string; name: string; customDomain: string | null } | null>(null)
  const [onboardingChecklist, setOnboardingChecklist] = useState({
    hasLogo: false,
    hasCustomColor: false,
    hasCategory: false,
    hasProduct: false,
    hasPix: false,
  })

  useEffect(() => {
    loadDashboard()
  }, [])

  const loadDashboard = async () => {
    log('painel:dashboard', 'carregando dashboard...')
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) {
        log('painel:dashboard', 'sem usuário logado')
        return
      }

      setFirstName(String(user.user_metadata?.name || '').trim().split(/\s+/)[0] || '')

      // Buscar estabelecimento
      const { data: est, error: estError } = await supabase
        .from('establishments')
        .select('id, name, slug, custom_domain, business_type, order_tracking_enabled, logo_url, theme_color, pix_key')
        .eq('owner_id', user.id)
        .maybeSingle()

      if (estError) logError('painel:dashboard', 'erro ao buscar estabelecimento', estError)
      // Conta ainda sem loja: o layout do painel já leva para /completar-cadastro.
      if (!est) return
      setStore({ slug: est.slug, name: est.name, customDomain: est.custom_domain })

      const [{ count: categoriesCount }, { count: productsCount }] = await Promise.all([
        supabase.from('categories').select('*', { count: 'exact', head: true }).eq('establishment_id', est.id),
        supabase.from('products').select('*', { count: 'exact', head: true }).eq('establishment_id', est.id),
      ])

      setOnboardingChecklist({
        hasLogo: !!est.logo_url,
        hasCustomColor: isCustomStoreColor(est.theme_color),
        hasCategory: (categoriesCount || 0) > 0,
        hasProduct: (productsCount || 0) > 0,
        hasPix: !!est.pix_key,
      })

      setBusinessType((est.business_type as BusinessType) || 'preparo')
      setTrackingEnabled(est.order_tracking_enabled ?? true)

      const todayStart = new Date()
      todayStart.setHours(0, 0, 0, 0)

      // Pedidos pendentes
      const { count: pendingCount } = await supabase
        .from('orders')
        .select('*', { count: 'exact', head: true })
        .eq('establishment_id', est.id)
        .eq('status', 'pending')

      // Faturamento do dia — usa financial_entries (mesma fonte do Financeiro)
      // para manter os números consistentes entre as duas telas.
      const { data: todayEntries } = await supabase
        .from('financial_entries')
        .select('amount')
        .eq('establishment_id', est.id)
        .eq('type', 'income')
        .gte('created_at', todayStart.toISOString())

      const todayRevenue = todayEntries?.reduce((sum, e) => sum + Number(e.amount), 0) || 0

      // Estoque baixo OU zerado (antes o zerado ficava de fora do alerta,
      // justamente o caso mais urgente).
      const { count: lowStock } = await supabase
        .from('products')
        .select('*', { count: 'exact', head: true })
        .eq('establishment_id', est.id)
        .eq('track_stock', true)
        .eq('is_active', true)
        .lte('stock_qty', 5)

      // Pedidos de hoje: entrega x retirada x balcão e ticket médio (só
      // pedidos aceitos, o mesmo critério dos Relatórios; lançamentos
      // manuais não entram na conta).
      const { data: todayOrders } = await supabase
        .from('orders')
        .select('source, order_type, total, status')
        .eq('establishment_id', est.id)
        .gte('created_at', todayStart.toISOString())
      const validToday = (todayOrders || []).filter((o) => (SALE_STATUSES as readonly string[]).includes(o.status))
      const averageTicket = validToday.length > 0 ? validToday.reduce((s, o) => s + Number(o.total), 0) / validToday.length : 0

      const deliveryToday = todayOrders?.filter(o => o.source === 'online' && o.order_type === 'delivery').length || 0
      const pickupToday = todayOrders?.filter(o => o.source === 'online' && o.order_type === 'pickup').length || 0
      const balcaoToday = todayOrders?.filter(o => o.source === 'balcao').length || 0

      // Últimos pedidos pendentes
      const { data: orders } = await supabase
        .from('orders')
        .select('*')
        .eq('establishment_id', est.id)
        .order('created_at', { ascending: false })
        .limit(5)

      setStats({
        pending_orders: pendingCount || 0,
        today_revenue: todayRevenue,
        average_ticket: averageTicket,
        low_stock_products: lowStock || 0,
        delivery_orders_today: deliveryToday,
        pickup_orders_today: pickupToday,
        balcao_orders_today: balcaoToday,
      })

      if (orders) {
        setRecentOrders(orders as Order[])
      }
      log('painel:dashboard', 'dashboard carregado', {
        pendingCount,
        todayRevenue,
        lowStock,
        recentOrders: orders?.length || 0,
      })
    } catch (error) {
      logError('painel:dashboard', 'erro ao carregar dashboard', error)
    } finally {
      setLoading(false)
    }
  }

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    }).format(value)
  }

  const getStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      pending: 'badge-pending',
      confirmed: 'badge-confirmed',
      preparing: 'badge-preparing',
      completed: 'badge-completed',
      cancelled: 'badge-cancelled',
    }
    return colors[status] || 'badge-pending'
  }

  const getStatusLabel = (status: string) => {
    const labels: Record<string, string> = {
      pending: 'Aguardando',
      confirmed: 'Aceito',
      preparing: 'Em preparo',
      completed: 'Concluído',
      cancelled: 'Cancelado',
    }
    return labels[status] || status
  }

  if (loading) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Carregando o resumo do dia">
        <div className="skeleton h-8 w-56" />
        <div className="skeleton h-24" />
        <div className="skeleton h-40" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-24" />)}
        </div>
      </div>
    )
  }

  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite'
  const ordersToday = stats.delivery_orders_today + stats.pickup_orders_today + stats.balcao_orders_today
  const TypeIcon = BUSINESS_TYPE_ICON[businessType]

  const steps = [
    { done: onboardingChecklist.hasLogo, label: 'Adicione a logo da loja', href: '/painel/configuracoes', icon: ImageIcon },
    { done: onboardingChecklist.hasCustomColor, label: 'Personalize a cor da marca', href: '/painel/configuracoes', icon: Palette },
    { done: onboardingChecklist.hasCategory, label: 'Crie uma categoria', href: '/painel/categorias', icon: ListOrdered },
    { done: onboardingChecklist.hasProduct, label: 'Cadastre um produto', href: '/painel/produtos', icon: Package },
    { done: onboardingChecklist.hasPix, label: 'Configure sua chave Pix', href: '/painel/configuracoes', icon: QrCode },
  ]
  const completedCount = steps.filter((st) => st.done).length

  const quickActions = [
    { href: '/painel/balcao', label: 'Venda no balcão', icon: Store },
    { href: '/painel/produtos', label: 'Produtos', icon: Package },
    { href: '/painel/caixa', label: 'Caixa', icon: Wallet },
    { href: '/painel/divulgar', label: 'Divulgar loja', icon: Megaphone },
  ]

  return (
    <div className="space-y-5 lg:space-y-6">
      {/* Saudação */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-gray-500 first-letter:uppercase">
            {new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
          <h1 className="page-title">{greeting}{firstName ? `, ${firstName}` : ''}</h1>
        </div>
        <Link
          href="/painel/configuracoes"
          className="inline-flex w-fit items-center gap-2 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50"
          title="Alterar em Configurações"
        >
          <TypeIcon size={14} className="text-primary-600" aria-hidden="true" />
          {BUSINESS_TYPE_LABEL[businessType]}
          <span className="text-gray-300" aria-hidden="true">·</span>
          {trackingEnabled ? 'Acompanhamento completo' : 'Fluxo simplificado'}
          <Settings size={13} className="text-gray-400" aria-hidden="true" />
        </Link>
      </header>

      {/* Prioridade nº 1: pedidos esperando resposta */}
      {stats.pending_orders > 0 ? (
        <Link
          href="/painel/pedidos"
          className="flex items-center gap-4 rounded-2xl bg-comanda p-4 text-[#14172B] shadow-sm transition active:scale-[0.99] sm:p-5"
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#14172B]/10">
            <ShoppingCart size={24} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-display text-xl font-extrabold leading-tight">
              {stats.pending_orders} {stats.pending_orders === 1 ? 'pedido esperando' : 'pedidos esperando'}
            </span>
            <span className="block text-sm font-medium opacity-80">O cliente está aguardando sua resposta.</span>
          </span>
          <span className="hidden items-center gap-1 rounded-xl bg-[#14172B] px-4 py-2.5 text-sm font-bold text-white sm:inline-flex">
            Responder <ArrowRight size={16} aria-hidden="true" />
          </span>
          <ChevronRight size={22} className="sm:hidden" aria-hidden="true" />
        </Link>
      ) : (
        <div className="flex items-center gap-3 rounded-2xl border border-gray-200/80 bg-white p-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-green-50 text-green-600">
            <Coffee size={20} aria-hidden="true" />
          </span>
          <p className="text-sm text-gray-600">
            <strong className="text-gray-900">Nenhum pedido esperando.</strong> Quando chegar um, ele aparece aqui e em Pedidos.
          </p>
        </div>
      )}

      {/* Resumo do dia */}
      <section aria-labelledby="resumo-dia" className="overflow-hidden rounded-3xl bg-primary-500 text-white shadow-lg shadow-primary-500/20">
        <div className="p-5 sm:p-6">
          <h2 id="resumo-dia" className="text-sm font-semibold text-white/80">Faturamento de hoje</h2>
          <p className="mt-1 font-display text-4xl font-extrabold tracking-tight tabular-nums sm:text-5xl">{formatCurrency(stats.today_revenue)}</p>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:max-w-md">
            <div className="rounded-2xl bg-white/10 p-3">
              <p className="text-xs font-medium text-white/75">Pedidos hoje</p>
              <p className="font-display text-xl font-bold tabular-nums">{ordersToday}</p>
            </div>
            <div className="rounded-2xl bg-white/10 p-3">
              <p className="text-xs font-medium text-white/75">Ticket médio</p>
              <p className="font-display text-xl font-bold tabular-nums">{formatCurrency(stats.average_ticket)}</p>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-3 divide-x divide-white/15 border-t border-white/15 bg-black/10 text-center">
          {[
            { label: 'Entrega', value: stats.delivery_orders_today, icon: Bike },
            { label: 'Retirada', value: stats.pickup_orders_today, icon: Store },
            { label: 'Balcão', value: stats.balcao_orders_today, icon: Package },
          ].map((t) => (
            <div key={t.label} className="flex flex-col items-center gap-0.5 px-2 py-3">
              <t.icon size={16} className="text-comanda" aria-hidden="true" />
              <span className="font-display text-lg font-bold tabular-nums">{t.value}</span>
              <span className="text-[11px] font-medium text-white/75">{t.label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Alerta com contexto e ação */}
      {stats.low_stock_products > 0 && (
        <div role="status" className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <AlertTriangle size={20} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-amber-900">
              {stats.low_stock_products === 1 ? '1 produto com estoque baixo ou zerado' : `${stats.low_stock_products} produtos com estoque baixo ou zerado`}
            </p>
            <p className="mt-0.5 text-sm text-amber-800">Reponha antes que o cliente encontre o item esgotado.</p>
          </div>
          <Link href="/painel/produtos" className="btn-secondary shrink-0 bg-white text-sm">Ver</Link>
        </div>
      )}

      {/* Ações rápidas */}
      <section aria-labelledby="atalhos">
        <h2 id="atalhos" className="section-label">Atalhos</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {quickActions.map((a) => (
            <Link
              key={a.href}
              href={a.href}
              className="flex min-h-[64px] items-center gap-3 rounded-2xl border border-gray-200/80 bg-white p-3 transition hover:border-primary-200 hover:bg-primary-50/50 active:scale-[0.98]"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-600">
                <a.icon size={20} aria-hidden="true" />
              </span>
              <span className="text-sm font-semibold leading-tight text-gray-900">{a.label}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* Primeiros passos — só enquanto não terminou */}
      {completedCount < steps.length && (
        <section className="card">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="section-title">Complete seu cardápio</h2>
            <span className="text-sm font-medium text-gray-500">{completedCount} de {steps.length}</span>
          </div>
          <div className="mb-3 h-2 w-full overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-valuenow={completedCount} aria-valuemin={0} aria-valuemax={steps.length}>
            <div className="h-full rounded-full bg-primary-500 transition-all" style={{ width: `${(completedCount / steps.length) * 100}%` }} />
          </div>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {steps.map((step) => (
              <Link
                key={step.label}
                href={step.href}
                className={`flex min-h-[44px] items-center gap-2.5 rounded-xl px-2.5 text-sm transition-colors ${
                  step.done ? 'text-gray-400' : 'text-gray-800 hover:bg-gray-50'
                }`}
              >
                {step.done ? <CheckCircle2 size={18} className="shrink-0 text-green-600" aria-hidden="true" /> : <Circle size={18} className="shrink-0 text-gray-300" aria-hidden="true" />}
                <step.icon size={15} className="shrink-0" aria-hidden="true" />
                <span className={step.done ? 'line-through' : 'font-medium'}>{step.label}</span>
                {step.done && <span className="sr-only">(feito)</span>}
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Pedidos recentes */}
      <section aria-labelledby="recentes">
        <div className="mb-2 flex items-center justify-between px-1">
          <h2 id="recentes" className="section-title">Pedidos recentes</h2>
          <Link href="/painel/pedidos" className="inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold text-primary-600 hover:text-primary-700">
            Ver todos <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>

        {recentOrders.length === 0 ? (
          <div className="empty-state">
            <ShoppingCart size={36} className="text-gray-300" aria-hidden="true" />
            <p className="font-semibold text-gray-700">Nenhum pedido ainda</p>
            <p className="text-sm">Compartilhe o link do seu cardápio para receber os primeiros pedidos.</p>
            <Link href="/painel/divulgar" className="btn-primary mt-2">Divulgar minha loja</Link>
          </div>
        ) : (
          <div className="list-group">
            {recentOrders.map((order) => (
              <Link key={order.id} href="/painel/pedidos" className="list-row">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-50 font-display font-bold text-primary-700">
                  {order.customer_name.charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-gray-900">{order.customer_name}</span>
                    <span className={`${getStatusColor(order.status)} shrink-0`}>{getStatusLabel(order.status)}</span>
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-gray-500">
                    <span className="inline-flex items-center gap-1">
                      <Clock size={12} aria-hidden="true" />
                      {new Date(order.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    {order.source === 'online' && (
                      <span className="inline-flex items-center gap-1">
                        {order.order_type === 'pickup' ? <Store size={12} aria-hidden="true" /> : <Bike size={12} aria-hidden="true" />}
                        {order.order_type === 'pickup' ? 'Retirada' : 'Entrega'}
                      </span>
                    )}
                    {order.source === 'balcao' && <span>Balcão</span>}
                    {order.payment_method && (
                      <span className="inline-flex items-center gap-1">
                        <Wallet size={12} aria-hidden="true" />
                        {paymentMethodLabel(order.payment_method)}
                      </span>
                    )}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-display text-sm font-bold tabular-nums text-gray-900">{formatCurrency(order.total)}</span>
                  <span className="block text-xs text-gray-500">{order.items.length} {order.items.length === 1 ? 'item' : 'itens'}</span>
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {store && <ShareStoreCard slug={store.slug} name={store.name} customDomain={store.customDomain} />}
    </div>
  )
}
