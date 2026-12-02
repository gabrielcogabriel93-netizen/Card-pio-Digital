'use client'

import { useState, useEffect, useMemo } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { log, logError } from '@/lib/logger'
import { generateColorShades, themeShadesToCssVars } from '@/lib/theme'
import { SubscriptionPaywall } from '@/components/SubscriptionPaywall'
import { subscriptionNotice, type SubscriptionNotice } from '@/lib/subscriptionDeadline'
import { SubscriptionProvider } from '@/contexts/SubscriptionContext'
import { BrandLockup } from '@/components/Logo'
import type { PlanTier } from '@/lib/plans'
import { NpsPrompt } from '@/components/painel/NpsPrompt'
import {
  LayoutDashboard,
  Package,
  ListOrdered,
  ShoppingCart,
  DollarSign,
  Settings,
  LogOut,
  Menu,
  X,
  ChevronDown,
  Store,
  Tag,
  Sparkles,
  BookOpen,
  MapPin,
  TrendingUp,
  Bell,
  Pizza,
  ShieldCheck,
  Gift,
  Table2,
  Layers,
  ExternalLink,
  Megaphone,
  LifeBuoy,
  Printer,
  Bike,
  Wallet,
  Box,
  CalendarDays,
  BadgePercent,
  GalleryHorizontalEnd,
} from 'lucide-react'

// Menu agrupado pelo que o lojista quer fazer (antes eram 17 itens
// soltos, com Pedidos em oitavo). requiresCompleto: item continua sempre
// visível (nunca esconder sem explicação); só ganha um selo "Completo"
// quando a loja não tem acesso. O bloqueio de verdade acontece dentro de
// cada página (FeatureGate), não aqui.
type NavItem = { name: string; href: string; icon: any; requiresCompleto?: boolean }
const navigationGroups: { title: string | null; items: NavItem[] }[] = [
  {
    title: null,
    items: [
      { name: 'Pedidos', href: '/painel/pedidos', icon: ShoppingCart },
      { name: 'Início', href: '/painel', icon: LayoutDashboard },
    ],
  },
  {
    title: 'Vendas',
    items: [
      { name: 'Balcão / PDV', href: '/painel/balcao', icon: Store, requiresCompleto: true },
      { name: 'Caixa', href: '/painel/caixa', icon: Wallet },
      { name: 'Mesas', href: '/painel/mesas', icon: Table2, requiresCompleto: true },
      { name: 'Motoboys', href: '/painel/motoboys', icon: Bike },
    ],
  },
  {
    title: 'Cardápio',
    items: [
      { name: 'Cardápio do dia', href: '/painel/cardapio-do-dia', icon: CalendarDays },
      { name: 'Produtos', href: '/painel/produtos', icon: Package },
      { name: 'Pratos em 3D', href: '/painel/pratos-3d', icon: Box },
      { name: 'Categorias', href: '/painel/categorias', icon: ListOrdered },
      { name: 'Pizzas', href: '/painel/pizzas', icon: Pizza },
      { name: 'Combos', href: '/painel/combos', icon: Layers },
      { name: 'Bairros e entrega', href: '/painel/bairros', icon: MapPin },
    ],
  },
  {
    title: 'Clientes e divulgação',
    items: [
      { name: 'Divulgar minha loja', href: '/painel/divulgar', icon: Megaphone },
      { name: 'Sugestões de promoções', href: '/painel/promocoes', icon: BadgePercent },
      { name: 'Banners do cardápio', href: '/painel/banners', icon: GalleryHorizontalEnd },
      { name: 'Fidelidade', href: '/painel/fidelidade', icon: Gift, requiresCompleto: true },
      { name: 'Cupons', href: '/painel/cupons', icon: Tag, requiresCompleto: true },
      { name: 'Notificações', href: '/painel/notificacoes', icon: Bell },
    ],
  },
  {
    title: 'Gestão',
    items: [
      { name: 'Financeiro', href: '/painel/financeiro', icon: DollarSign },
      { name: 'Relatórios', href: '/painel/relatorios', icon: TrendingUp, requiresCompleto: true },
    ],
  },
  {
    title: 'Conta',
    items: [
      { name: 'Configurações', href: '/painel/configuracoes', icon: Settings },
      { name: 'Impressora', href: '/painel/impressora', icon: Printer },
      { name: 'Planos', href: '/painel/planos', icon: Sparkles },
      { name: 'Tutorial', href: '/painel/tutorial', icon: BookOpen },
      { name: 'Ajuda', href: '/painel/ajuda', icon: LifeBuoy },
    ],
  },
]

export default function PainelLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const router = useRouter()
  const pathname = usePathname()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [userName, setUserName] = useState<string>('')
  const [establishmentName, setEstablishmentName] = useState<string>('')
  const [establishmentSlug, setEstablishmentSlug] = useState<string>('')
  const [themeColor, setThemeColor] = useState<string | null>(null)
  // null = ainda checando; depois disso, sempre um objeto (mesmo que
  // blocked: false) — só assim dá pra distinguir "ainda carregando" de
  // "confirmado que está liberado", evitando um flash do paywall.
  const [subscription, setSubscription] = useState<{
    blocked: boolean
    reason: 'trial_expired' | 'subscription_expired' | 'choose_plan' | null
    monthlyPrice: number
    planTier: PlanTier
    hasCompletoAccess: boolean
  } | null>(null)
  // Só true pro e-mail do dono da plataforma (PLATFORM_ADMIN_EMAILS) —
  // checado no servidor, aqui só decide se mostra o atalho no menu.
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false)
  const [dueNotice, setDueNotice] = useState<SubscriptionNotice | null>(null)
  // Falha passageira ao carregar a loja (rede/login renovando): mostra um
  // aviso com "Tentar de novo" em vez de mandar para "Completar cadastro".
  const [loadError, setLoadError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  // Mesma cor de marca escolhida em Configurações, agora aplicada no
  // painel inteiro — não só no cardápio público e em /pedido/[id]. As
  // classes bg-primary-*/text-primary-* já usadas em todo o painel
  // resolvem essas variáveis (ver tailwind.config.ts), então não precisa
  // mexer em mais nada além de setar isso no elemento raiz.
  const themeStyle = useMemo(
    () => themeShadesToCssVars(generateColorShades(themeColor)) as React.CSSProperties,
    [themeColor]
  )

  // Aviso de loja aberta: com o painel aberto, confere a cada 5 minutos
  // se a loja acabou de abrir (o banco garante um envio por dia). Assim
  // funciona mesmo se o agendador estiver parado.
  useEffect(() => {
    const check = () => fetch('/api/store/open-push', { method: 'POST' }).catch(() => {})
    check()
    const t = setInterval(check, 5 * 60_000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    const getUser = async () => {
      log('painel:layout', 'carregando usuário e estabelecimento...')
      try {
        const supabase = createClient()
        const { data: { user }, error: userError } = await supabase.auth.getUser()

        if (userError) logError('painel:layout', 'erro ao obter usuário', userError)

        if (!user) {
          log('painel:layout', 'sem usuário — middleware deveria ter redirecionado antes')
          return
        }

        setUserName(user.user_metadata?.name || user.email?.split('@')[0] || 'Usuário')

        fetch('/api/admin/check')
          .then((res) => setIsPlatformAdmin(res.ok))
          .catch(() => setIsPlatformAdmin(false))

        // Buscar nome do estabelecimento (com uma nova tentativa: logo
        // depois de renovar o login o banco pode recusar por segundos).
        const fetchEst = () => supabase
          .from('establishments')
          .select('name, slug, onboarding_completed, theme_color, created_at')
          .eq('owner_id', user.id)
          .maybeSingle()
        let { data: est, error: estError } = await fetchEst()
        if (estError) {
          await new Promise((r) => setTimeout(r, 2000))
          ;({ data: est, error: estError } = await fetchEst())
        }
        if (estError) {
          logError('painel:layout', 'erro ao buscar estabelecimento', estError)
          // Erro NÃO é "não tem loja": nunca redireciona por causa dele.
          setLoadError(true)
          return
        }
        setLoadError(false)

        if (est) {
          if (!est.onboarding_completed) {
            log('painel:layout', 'onboarding não concluído -> /onboarding')
            router.push('/onboarding')
            return
          }
          log('painel:layout', 'estabelecimento carregado', { name: est.name })
          setEstablishmentName(est.name)
          setEstablishmentSlug(est.slug)
          setThemeColor(est.theme_color || null)

          // Uso do painel (aba Crescimento do admin): um registro por dia.
          try {
            const key = 'fregues_activity_day'
            const today = new Date().toDateString()
            if (localStorage.getItem(key) !== today) {
              localStorage.setItem(key, today)
              supabase.rpc('touch_owner_activity').then(() => {}, () => {})
            }
          } catch {
            // sem storage: não registra
          }

          const { data: subStatus, error: subError } = await supabase.rpc('get_my_subscription_status')
          if (subError) {
            logError('painel:layout', 'erro ao checar assinatura', subError)
            // Falha ao consultar -- não trava ninguém por uma falha
            // transitória nossa (mesmo espírito de blocked:false já
            // usado aqui: fail-open, nunca fail-closed).
            setSubscription({ blocked: false, reason: null, monthlyPrice: 49.9, planTier: 'completo', hasCompletoAccess: true })
          } else {
            const row = subStatus?.[0]
            setDueNotice(subscriptionNotice(row))
            setSubscription({
              blocked: !!row?.blocked,
              // Sem teste grátis (oferta desligada ou campanha que já cobra):
              // o prazo termina junto com o cadastro, então é "escolha o plano".
              reason: row?.status === 'active'
                ? 'subscription_expired'
                : row?.trial_ends_at && est.created_at && new Date(row.trial_ends_at).getTime() - new Date(est.created_at).getTime() < 86_400_000
                  ? 'choose_plan'
                  : 'trial_expired',
              monthlyPrice: Number(row?.monthly_price ?? 49.9),
              planTier: row?.plan_tier === 'completo' ? 'completo' : 'essencial',
              hasCompletoAccess: row?.completo_access !== false,
            })
          }
        } else {
          // Conta criada mas a loja ainda não foi configurada
          // (ex: confirmação de e-mail estava ativada no cadastro).
          log('painel:layout', 'nenhum estabelecimento -> /completar-cadastro')
          router.push('/completar-cadastro')
        }
      } catch (err) {
        logError('painel:layout', 'exceção ao carregar usuário/estabelecimento', err)
      }
    }
    getUser()
  }, [router, reloadKey])

  // Voltou para o app (celular desbloqueado, aba reaberta) depois de uma
  // falha: tenta carregar de novo sozinho.
  useEffect(() => {
    if (!loadError) return
    const onVisible = () => {
      if (document.visibilityState === 'visible') setReloadKey((k) => k + 1)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [loadError])

  const handleLogout = async () => {
    log('painel:layout', 'logout solicitado')
    try {
      const supabase = createClient()
      const { error } = await supabase.auth.signOut()
      if (error) logError('painel:layout', 'erro ao fazer logout', error)
    } catch (err) {
      logError('painel:layout', 'exceção ao fazer logout', err)
    } finally {
      router.push('/login')
      router.refresh()
    }
  }

  if (subscription?.blocked) {
    return (
      <SubscriptionPaywall
        reason={subscription.reason || 'trial_expired'}
        monthlyPrice={subscription.monthlyPrice}
        onUnlocked={() => setSubscription({ ...subscription, blocked: false })}
      />
    )
  }

  return (
    <div className="min-h-screen bg-gray-50" style={themeStyle}>
      {/* Mobile sidebar overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed top-0 left-0 z-50 h-full w-64 bg-white border-r border-gray-200 transform transition-transform duration-200 ease-in-out lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex flex-col h-full">
          {/* Logo */}
          <div className="flex items-center justify-between p-4 border-b border-gray-200">
            <Link href="/painel" className="flex flex-col gap-1 min-w-0">
              <BrandLockup size={28} textClassName="text-lg text-ink" />
              {establishmentName && <p className="text-xs text-gray-500 truncate max-w-[180px]">{establishmentName}</p>}
            </Link>
            <button
              className="lg:hidden p-1 rounded hover:bg-gray-100"
              onClick={() => setSidebarOpen(false)}
              aria-label="Fechar menu"
            >
              <X size={20} />
            </button>
          </div>

          {/* Navigation */}
          <nav className="flex-1 px-3 py-3 overflow-y-auto" aria-label="Menu do painel">
            {establishmentSlug && (
              <a
                href={`/loja/${establishmentSlug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mb-3 flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-ink text-white text-sm font-semibold hover:opacity-90"
              >
                Ver minha loja <ExternalLink size={15} />
              </a>
            )}
            {navigationGroups.map((group) => (
              <div key={group.title || 'top'} className="mb-3">
                {group.title && <p className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-gray-400">{group.title}</p>}
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const isActive = pathname === item.href || (item.href !== '/painel' && pathname.startsWith(item.href))
                    const showLockBadge = item.requiresCompleto && subscription && !subscription.hasCompletoAccess
                    return (
                      <Link
                        key={item.name}
                        href={item.href}
                        aria-current={isActive ? 'page' : undefined}
                        className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                          isActive ? 'bg-primary-50 text-primary-700' : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                        }`}
                        onClick={() => setSidebarOpen(false)}
                      >
                        <item.icon size={18} />
                        <span className="flex-1">{item.name}</span>
                        {showLockBadge && (
                          <span className="text-[10px] font-semibold bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full flex-shrink-0">Completo</span>
                        )}
                      </Link>
                    )
                  })}
                </div>
              </div>
            ))}
            {isPlatformAdmin && (
              <Link
                href="/admin"
                className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-gray-600 hover:bg-gray-100 hover:text-gray-900 transition-colors"
                onClick={() => setSidebarOpen(false)}
              >
                <ShieldCheck size={20} />
                Painel admin
              </Link>
            )}
          </nav>

          {/* User info & logout */}
          <div className="p-4 border-t border-gray-200">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-8 h-8 bg-primary-100 rounded-full flex items-center justify-center">
                <span className="text-primary-700 font-medium text-sm">
                  {userName.charAt(0).toUpperCase()}
                </span>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-900 truncate">{userName}</p>
              </div>
            </div>
            <button
              onClick={handleLogout}
              className="flex items-center gap-2 w-full px-3 py-2 text-sm text-gray-600 hover:bg-red-50 hover:text-red-600 rounded-lg transition-colors"
            >
              <LogOut size={18} />
              Sair
            </button>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <div className="lg:pl-64">
        {/* Top bar (mobile) */}
        <div className="sticky top-0 z-30 lg:hidden bg-white border-b border-gray-200 px-4 py-3">
          <div className="flex items-center justify-between">
            <button
              className="p-2 rounded-lg hover:bg-gray-100"
              onClick={() => setSidebarOpen(true)}
              aria-label="Abrir menu"
            >
              <Menu size={24} />
            </button>
            <BrandLockup size={26} textClassName="text-lg text-ink" />
            <div className="w-10" /> {/* Spacer */}
          </div>
        </div>

        {/* Page content */}
        <main className="p-4 sm:p-6 lg:p-8">
          {loadError && (
            <div role="alert" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 flex flex-col sm:flex-row sm:items-center gap-2 text-sm text-amber-900">
              <span className="flex-1">Não conseguimos carregar os dados da sua loja agora. Sua conexão pode ter oscilado.</span>
              <button onClick={() => { setLoadError(false); setReloadKey((k) => k + 1); router.refresh() }} className="btn-secondary text-sm py-1.5">
                Tentar de novo
              </button>
            </div>
          )}
          {dueNotice && pathname !== '/painel/planos' && (
            <div
              role="status"
              className={`mb-4 rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center gap-2 text-sm ${dueNotice.level === 'carencia' ? 'border-red-200 bg-red-50 text-red-900' : dueNotice.level === 'hoje' ? 'border-orange-200 bg-orange-50 text-orange-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}
            >
              <span className="flex-1">{dueNotice.text}</span>
              <Link href="/painel/planos" className="btn-primary text-sm py-1.5">Pagar agora</Link>
            </div>
          )}
          <SubscriptionProvider
            value={{
              planTier: subscription?.planTier ?? 'completo',
              hasCompletoAccess: subscription?.hasCompletoAccess ?? true,
              monthlyPrice: subscription?.monthlyPrice ?? 49.9,
            }}
          >
            <NpsPrompt />
            {children}
          </SubscriptionProvider>
        </main>
      </div>
    </div>
  )
}
