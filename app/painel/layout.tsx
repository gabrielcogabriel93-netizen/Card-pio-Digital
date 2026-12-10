'use client'

import { useState, useEffect, useMemo, useCallback } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { log, logError } from '@/lib/logger'
import { SubscriptionPaywall } from '@/components/SubscriptionPaywall'
import { subscriptionNotice, type SubscriptionNotice } from '@/lib/subscriptionDeadline'
import { SubscriptionProvider } from '@/contexts/SubscriptionContext'
import { BrandLockup, Logo } from '@/components/Logo'
import { ThemeSwitcher } from '@/components/ThemeProvider'
import type { PlanTier } from '@/lib/plans'
import { NpsPrompt } from '@/components/painel/NpsPrompt'
import { navigationGroups, bottomNavItems, currentNavItem, isActivePath, type NavItem } from '@/components/painel/navigation'
import { LogOut, X, ShieldCheck, ExternalLink, LayoutGrid, Search, ChevronRight, UserRound } from 'lucide-react'

type SubscriptionState = {
  blocked: boolean
  reason: 'trial_expired' | 'subscription_expired' | 'choose_plan' | null
  monthlyPrice: number
  planTier: PlanTier
  hasCompletoAccess: boolean
}

export default function PainelLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const [moreOpen, setMoreOpen] = useState(false)
  const [userName, setUserName] = useState<string>('')
  const [establishmentId, setEstablishmentId] = useState<string>('')
  const [establishmentName, setEstablishmentName] = useState<string>('')
  const [establishmentSlug, setEstablishmentSlug] = useState<string>('')
  // null = ainda checando; depois disso, sempre um objeto (mesmo que
  // blocked: false) — só assim dá pra distinguir "ainda carregando" de
  // "confirmado que está liberado", evitando um flash do paywall.
  const [subscription, setSubscription] = useState<SubscriptionState | null>(null)
  // Só true pro e-mail do dono da plataforma (PLATFORM_ADMIN_EMAILS) —
  // checado no servidor, aqui só decide se mostra o atalho no menu.
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false)
  const [dueNotice, setDueNotice] = useState<SubscriptionNotice | null>(null)
  // Falha passageira ao carregar a loja (rede/login renovando): mostra um
  // aviso com "Tentar de novo" em vez de mandar para "Completar cadastro".
  const [loadError, setLoadError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  // Pedidos aguardando resposta: número no ícone de Pedidos.
  const [pendingCount, setPendingCount] = useState(0)

  const hasCompletoAccess = subscription?.hasCompletoAccess ?? true
  const current = currentNavItem(pathname)
  const pageTitle = !current || current.href === '/painel' ? establishmentName || 'Início' : current.short || current.name

  // Aviso de loja aberta: com o painel aberto, confere a cada 5 minutos
  // se a loja acabou de abrir (o banco garante um envio por dia). Assim
  // funciona mesmo se o agendador estiver parado.
  useEffect(() => {
    const check = () => fetch('/api/store/open-push', { method: 'POST' }).catch(() => {})
    check()
    const t = setInterval(check, 5 * 60_000)
    return () => clearInterval(t)
  }, [])

  // O menu inferior ocupa o rodapé no celular: avisos flutuantes de outras
  // partes do app (ex.: "nova versão") sobem para não ficar atrás dele.
  useEffect(() => {
    document.documentElement.classList.add('has-bottom-nav')
    return () => document.documentElement.classList.remove('has-bottom-nav')
  }, [])

  // Troca de página fecha a tela "Mais".
  useEffect(() => {
    setMoreOpen(false)
  }, [pathname])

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

        // Buscar a loja (com uma nova tentativa: logo depois de renovar o
        // login o banco pode recusar por segundos).
        const fetchEst = () => supabase
          .from('establishments')
          .select('id, name, slug, onboarding_completed, created_at')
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
          setEstablishmentId(est.id)
          setEstablishmentName(est.name)
          setEstablishmentSlug(est.slug)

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
            // transitória nossa (fail-open, nunca fail-closed).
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

  // Contador de pedidos aguardando: a cada 30s com o app visível e a
  // cada troca de tela. Só leitura (count), sem baixar os pedidos.
  const refreshPending = useCallback(async () => {
    if (!establishmentId || document.visibilityState !== 'visible') return
    try {
      const supabase = createClient()
      const { count } = await supabase
        .from('orders')
        .select('id', { count: 'exact', head: true })
        .eq('establishment_id', establishmentId)
        .eq('status', 'pending')
      if (typeof count === 'number') setPendingCount(count)
    } catch {
      // contador é só um extra: falha silenciosa
    }
  }, [establishmentId])

  useEffect(() => {
    refreshPending()
    const t = setInterval(refreshPending, 30_000)
    document.addEventListener('visibilitychange', refreshPending)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', refreshPending)
    }
  }, [refreshPending, pathname])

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

  const showLock = (item: NavItem) => !!item.requiresCompleto && !!subscription && !subscription.hasCompletoAccess
  const storeHref = establishmentSlug ? `/loja/${establishmentSlug}` : null

  return (
    <div className="min-h-screen bg-gray-50">
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[300] btn-primary">
        Pular para o conteúdo
      </a>

      {/* Menu lateral (computador) */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 z-40 w-[264px] flex-col border-r border-gray-200 bg-white">
        <div className="px-5 pt-5 pb-4">
          <Link href="/painel" className="block" aria-label="Início">
            <BrandLockup size={34} textClassName="text-xl text-ink" />
          </Link>
          {establishmentName && <p className="mt-2 text-sm font-medium text-gray-500 truncate">{establishmentName}</p>}
        </div>

        <nav className="flex-1 overflow-y-auto px-3 pb-3" aria-label="Menu do painel">
          {storeHref && (
            <a
              href={storeHref}
              target="_blank"
              rel="noopener noreferrer"
              className="mb-4 flex items-center justify-between gap-2 rounded-xl bg-primary-500 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-primary-500/20 hover:bg-primary-600 transition"
            >
              Ver minha loja <ExternalLink size={15} aria-hidden="true" />
            </a>
          )}
          {navigationGroups.map((group) => (
            <div key={group.title || 'top'} className="mb-3">
              {group.title && <p className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-gray-400">{group.title}</p>}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const active = current?.href === item.href
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={`group flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                        active ? 'bg-primary-50 text-primary-700' : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                      }`}
                    >
                      <item.icon size={18} className={active ? 'text-primary-600' : 'text-gray-400 group-hover:text-gray-600'} aria-hidden="true" />
                      <span className="flex-1 truncate">{item.name}</span>
                      {item.href === '/painel/pedidos' && pendingCount > 0 && (
                        <span className="min-w-[22px] rounded-full bg-comanda px-1.5 text-center text-xs font-bold text-[#14172B]">{pendingCount}</span>
                      )}
                      {showLock(item) && (
                        <span className="text-[10px] font-semibold bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-full flex-shrink-0">Completo</span>
                      )}
                    </Link>
                  )
                })}
              </div>
            </div>
          ))}
          {isPlatformAdmin && (
            <Link href="/admin" className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 hover:text-gray-900">
              <ShieldCheck size={18} className="text-gray-400" aria-hidden="true" />
              Painel admin
            </Link>
          )}
        </nav>

        <div className="border-t border-gray-200 p-4 space-y-3">
          <ThemeSwitcher className="[&>button>span]:sr-only [&>button]:min-h-[36px]" />
          <div className="flex items-center gap-3">
            <Link href="/painel/conta" className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-1 -m-1 hover:bg-gray-100">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-100 font-display font-bold text-primary-700">
                {userName.charAt(0).toUpperCase()}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-gray-900">{userName}</span>
                <span className="block text-xs text-gray-500">Minha conta</span>
              </span>
            </Link>
            <button onClick={handleLogout} className="icon-btn hover:bg-red-50 hover:text-red-600" aria-label="Sair" title="Sair">
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </aside>

      <div className="lg:pl-[264px]">
        {/* Barra superior flutuante (celular) */}
        <header className="sticky top-0 z-30 lg:hidden pt-safe">
          <div className="mx-3 mt-2 flex h-14 items-center gap-2 rounded-2xl border border-gray-200/70 bg-[rgb(var(--nav-bg)/0.86)] pl-2 pr-1.5 shadow-float backdrop-blur-xl">
            <Link href="/painel" aria-label="Início" className="shrink-0 rounded-xl p-1">
              <Logo size={34} />
            </Link>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate font-display text-[17px] font-bold text-gray-900">{pageTitle}</p>
              {current && current.href !== '/painel' && establishmentName && (
                <p className="truncate text-xs text-gray-500">{establishmentName}</p>
              )}
            </div>
            {storeHref && (
              <a href={storeHref} target="_blank" rel="noopener noreferrer" className="icon-btn" aria-label="Ver minha loja" title="Ver minha loja">
                <ExternalLink size={20} />
              </a>
            )}
            <Link href="/painel/conta" className="icon-btn" aria-label="Minha conta" title="Minha conta">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-100 font-display text-sm font-bold text-primary-700">
                {userName.charAt(0).toUpperCase() || <UserRound size={16} />}
              </span>
            </Link>
          </div>
        </header>

        <main id="conteudo" className="mx-auto w-full max-w-[1400px] px-4 pt-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-8 lg:pt-8 lg:pb-10">
          {loadError && (
            <div role="alert" className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-3 flex flex-col sm:flex-row sm:items-center gap-2 text-sm text-amber-900">
              <span className="flex-1">Não conseguimos carregar os dados da sua loja agora. Sua conexão pode ter oscilado.</span>
              <button onClick={() => { setLoadError(false); setReloadKey((k) => k + 1); router.refresh() }} className="btn-secondary text-sm py-1.5">
                Tentar de novo
              </button>
            </div>
          )}
          {dueNotice && pathname !== '/painel/planos' && (
            <div
              role="status"
              className={`mb-4 rounded-2xl border p-3 flex flex-col sm:flex-row sm:items-center gap-2 text-sm ${dueNotice.level === 'carencia' ? 'border-red-200 bg-red-50 text-red-900' : dueNotice.level === 'hoje' ? 'border-orange-200 bg-orange-50 text-orange-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}
            >
              <span className="flex-1">{dueNotice.text}</span>
              <Link href="/painel/planos" className="btn-primary text-sm py-1.5">Pagar agora</Link>
            </div>
          )}
          <SubscriptionProvider
            value={{
              planTier: subscription?.planTier ?? 'completo',
              hasCompletoAccess,
              monthlyPrice: subscription?.monthlyPrice ?? 49.9,
            }}
          >
            <NpsPrompt />
            {children}
          </SubscriptionProvider>
        </main>
      </div>

      <BottomNav
        items={bottomNavItems(hasCompletoAccess)}
        pathname={pathname}
        pendingCount={pendingCount}
        moreOpen={moreOpen}
        onMore={() => setMoreOpen((v) => !v)}
        moreActive={!!current && !bottomNavItems(hasCompletoAccess).some((i) => i.href === current.href)}
      />

      {moreOpen && (
        <MoreSheet
          onClose={() => setMoreOpen(false)}
          pathname={pathname}
          establishmentName={establishmentName}
          userName={userName}
          storeHref={storeHref}
          isPlatformAdmin={isPlatformAdmin}
          showLock={showLock}
          onLogout={handleLogout}
        />
      )}
    </div>
  )
}

// Menu inferior fixo (celular): 4 destinos mais usados + "Mais".
function BottomNav({
  items,
  pathname,
  pendingCount,
  moreOpen,
  moreActive,
  onMore,
}: {
  items: NavItem[]
  pathname: string
  pendingCount: number
  moreOpen: boolean
  moreActive: boolean
  onMore: () => void
}) {
  return (
    <nav
      aria-label="Menu principal"
      className="fixed inset-x-0 bottom-0 z-[46] lg:hidden border-t border-gray-200/80 bg-[rgb(var(--nav-bg)/0.92)] pb-safe backdrop-blur-xl"
    >
      <div className="mx-auto grid max-w-lg grid-cols-5">
        {items.map((item) => {
          const active = !moreOpen && (pathname === item.href || (item.href !== '/painel' && pathname.startsWith(item.href)))
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className="group flex min-h-[60px] flex-col items-center justify-center gap-0.5 px-1 pt-1.5 pb-1"
            >
              <span
                className={`relative flex h-8 w-14 items-center justify-center rounded-full transition-colors duration-200 ${
                  active ? 'bg-primary-100 text-primary-700' : 'text-gray-500 group-active:bg-gray-100'
                }`}
              >
                <item.icon size={22} strokeWidth={active ? 2.4 : 2} aria-hidden="true" />
                {item.href === '/painel/pedidos' && pendingCount > 0 && (
                  <span className="absolute -top-1 right-1.5 min-w-[18px] rounded-full bg-comanda px-1 text-center text-[11px] font-bold leading-[18px] text-[#14172B] ring-2 ring-[rgb(var(--nav-bg))]">
                    {pendingCount > 99 ? '99+' : pendingCount}
                    <span className="sr-only"> aguardando</span>
                  </span>
                )}
              </span>
              <span className={`text-[11px] leading-tight ${active ? 'font-bold text-primary-700' : 'font-medium text-gray-600'}`}>
                {item.short || item.name}
              </span>
            </Link>
          )
        })}
        <button
          type="button"
          onClick={onMore}
          aria-expanded={moreOpen}
          aria-haspopup="dialog"
          className="group flex min-h-[60px] flex-col items-center justify-center gap-0.5 px-1 pt-1.5 pb-1"
        >
          <span
            className={`flex h-8 w-14 items-center justify-center rounded-full transition-colors duration-200 ${
              moreOpen || moreActive ? 'bg-primary-100 text-primary-700' : 'text-gray-500 group-active:bg-gray-100'
            }`}
          >
            {moreOpen ? <X size={22} aria-hidden="true" /> : <LayoutGrid size={22} aria-hidden="true" />}
          </span>
          <span className={`text-[11px] leading-tight ${moreOpen || moreActive ? 'font-bold text-primary-700' : 'font-medium text-gray-600'}`}>Mais</span>
        </button>
      </div>
    </nav>
  )
}

// Tela "Mais" (celular): todos os módulos agrupados, busca, aparência e conta.
function MoreSheet({
  onClose,
  pathname,
  establishmentName,
  userName,
  storeHref,
  isPlatformAdmin,
  showLock,
  onLogout,
}: {
  onClose: () => void
  pathname: string
  establishmentName: string
  userName: string
  storeHref: string | null
  isPlatformAdmin: boolean
  showLock: (i: NavItem) => boolean
  onLogout: () => void
}) {
  const [query, setQuery] = useState('')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose])

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    if (!q) return navigationGroups.filter((g) => g.title)
    const match = (i: NavItem) =>
      `${i.name} ${i.description || ''}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(q)
    return navigationGroups.map((g) => ({ ...g, items: g.items.filter(match) })).filter((g) => g.items.length)
  }, [query])

  return (
    <div role="dialog" aria-modal="true" aria-label="Todos os módulos" className="fixed inset-0 z-[45] lg:hidden">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px] animate-fade-in" onClick={onClose} />
      <div className="absolute inset-x-0 bottom-0 top-[max(3rem,env(safe-area-inset-top))] flex flex-col rounded-t-3xl bg-gray-50 shadow-2xl animate-slide-up">
        <div className="flex justify-center pt-2.5" aria-hidden="true">
          <span className="h-1.5 w-10 rounded-full bg-gray-300" />
        </div>
        <div className="flex items-center gap-3 px-4 pt-2 pb-3">
          <h2 className="flex-1 font-display text-2xl font-extrabold tracking-tight text-gray-900">Menu</h2>
          <button onClick={onClose} className="icon-btn bg-gray-100" aria-label="Fechar menu">
            <X size={20} />
          </button>
        </div>
        <div className="px-4 pb-3">
          <label className="relative block">
            <span className="sr-only">Procurar no menu</span>
            <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Procurar (ex.: cupom, horário, Pix)"
              className="input-field pl-10"
            />
          </label>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(6rem+env(safe-area-inset-bottom))]">
          {!query && storeHref && (
            <a
              href={storeHref}
              target="_blank"
              rel="noopener noreferrer"
              className="mb-5 flex items-center gap-3 rounded-2xl bg-primary-500 p-4 text-white shadow-sm shadow-primary-500/30"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-medium text-white/80">Sua loja</span>
                <span className="block truncate font-display text-lg font-bold">{establishmentName || 'Ver minha loja'}</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-3 py-2 text-sm font-semibold">
                Abrir <ExternalLink size={14} aria-hidden="true" />
              </span>
            </a>
          )}

          {groups.length === 0 && (
            <div className="empty-state">
              <Search size={28} className="text-gray-300" aria-hidden="true" />
              <p className="font-medium text-gray-700">Nada encontrado para “{query}”.</p>
              <p className="text-sm">Tente outra palavra, como “pedido” ou “entrega”.</p>
            </div>
          )}

          {groups.map((group) => (
            <section key={group.title || 'top'} className="mb-5">
              {group.title && <h3 className="section-label">{group.title}</h3>}
              <div className="grid grid-cols-2 gap-2.5">
                {group.items.map((item) => {
                  const active = isActivePath(pathname, item.href)
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={onClose}
                      aria-current={active ? 'page' : undefined}
                      className={`relative flex min-h-[92px] flex-col gap-2 rounded-2xl border p-3 transition active:scale-[0.98] ${
                        active ? 'border-primary-300 bg-primary-50' : 'border-gray-200/80 bg-white'
                      }`}
                    >
                      <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${active ? 'bg-primary-500 text-white' : 'bg-primary-50 text-primary-600'}`}>
                        <item.icon size={19} aria-hidden="true" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold leading-tight text-gray-900">{item.name}</span>
                        {item.description && <span className="mt-0.5 block text-xs leading-snug text-gray-500">{item.description}</span>}
                      </span>
                      {showLock(item) && (
                        <span className="absolute right-2 top-2 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">Completo</span>
                      )}
                    </Link>
                  )
                })}
              </div>
            </section>
          ))}

          {!query && (
            <>
              <section className="mb-5">
                <h3 className="section-label">Aparência</h3>
                <ThemeSwitcher />
              </section>
              <section className="mb-5">
                <h3 className="section-label">Conta</h3>
                <div className="list-group">
                  <Link href="/painel/conta" onClick={onClose} className="list-row">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary-100 font-display font-bold text-primary-700">
                      {userName.charAt(0).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{userName}</span>
                      <span className="block text-xs text-gray-500">Link, e-mail, telefone e senha</span>
                    </span>
                    <ChevronRight size={18} className="text-gray-400" aria-hidden="true" />
                  </Link>
                  {isPlatformAdmin && (
                    <Link href="/admin" onClick={onClose} className="list-row">
                      <ShieldCheck size={20} className="text-gray-500" aria-hidden="true" />
                      <span className="flex-1 font-medium">Painel admin</span>
                      <ChevronRight size={18} className="text-gray-400" aria-hidden="true" />
                    </Link>
                  )}
                  <button onClick={onLogout} className="list-row w-full text-left text-red-600">
                    <LogOut size={20} aria-hidden="true" />
                    <span className="flex-1 font-semibold">Sair da conta</span>
                  </button>
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
