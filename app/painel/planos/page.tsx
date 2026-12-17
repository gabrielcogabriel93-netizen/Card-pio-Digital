'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { logError } from '@/lib/logger'
import { discountText } from '@/lib/offer'
import { COMPLETO_MONTHLY_PRICE, ESSENCIAL_FEATURES, COMPLETO_FEATURES, ANNUAL_MONTHS_PAID, type PlanTier } from '@/lib/plans'
import { SubscriptionPixModal } from '@/components/painel/SubscriptionPixModal'
import { upgradePrice } from '@/lib/subscriptionPricing'
import { Heart, CheckCircle2, Copy, X, Gift, Sparkles, MessageCircle, Loader2, Clock, CreditCard, Layers, QrCode, Receipt, Rocket, ArrowUpRight } from 'lucide-react'

// Contato pra quem quiser saber mais sobre os planos pagos que ainda
// estão em preparação — nenhum checkout de verdade acontece aqui, só
// o CTA de contato (não há credencial de gateway de pagamento). Mesmo
// número já usado na doação Pix acima.
const CONTACT_WHATSAPP = '5521972652314'

// Chave PIX (telefone) para doações. Formato E.164 (+55 + DDD + número) —
// é o que a maioria dos apps de banco espera ao colar uma chave "celular".
const PIX_PHONE_DISPLAY = '(21) 97265-2314'
const PIX_PHONE_KEY = '+5521972652314'

interface SubscriptionInfo {
  blocked: boolean
  status: 'trial' | 'active' | 'exempt'
  trialEndsAt: string | null
  currentPeriodEnd: string | null
  monthlyPrice: number
  billingEnabled: boolean
  planTier: PlanTier
  hasCompletoAccess: boolean
  // Migration 063: renovação automática no cartão e carência.
  autoRenew: boolean
  inGrace: boolean
  blocksAt: string | null
}

interface PaymentRow { id: string; amount: number; months: number; plan_tier: string | null; paid_at: string | null; period_end: string | null; kind?: string | null; method?: string | null }

export default function PlanosPage() {
  const [showDonateModal, setShowDonateModal] = useState(false)
  const [copied, setCopied] = useState(false)
  const [subscription, setSubscription] = useState<SubscriptionInfo | null>(null)
  const [loadingSub, setLoadingSub] = useState(true)
  const [startingCheckout, setStartingCheckout] = useState(false)
  const [checkoutError, setCheckoutError] = useState<string | null>(null)
  const [openingPortal, setOpeningPortal] = useState(false)
  const [returnMessage, setReturnMessage] = useState<string | null>(null)
  // Campanha pela qual a loja entrou (migration 059): desconto no 1º pagamento.
  const [months, setMonths] = useState<1 | 12>(1)
  const [pixFor, setPixFor] = useState<PlanTier | null>(null)
  const [upgradeOpen, setUpgradeOpen] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [history, setHistory] = useState<PaymentRow[]>([])
  const [campaign, setCampaign] = useState<{ name: string; discount_percent: number; discount_months: number } | null>(null)

  useEffect(() => {
    createClient().rpc('get_my_signup_campaign').then(({ data }) => setCampaign((data as any) || null), () => {})
  }, [])

  useEffect(() => {
    const status = new URLSearchParams(window.location.search).get('assinatura')
    if (status === 'sucesso') setReturnMessage('Pagamento recebido! Sua assinatura é ativada em instantes.')
    else if (status === 'alterada') setReturnMessage('Plano alterado. A diferença proporcional aparece na próxima fatura.')
    else if (status === 'cancelada') setReturnMessage('Você saiu do pagamento antes de concluir. Nada foi cobrado.')
  }, [])

  const openPortal = async () => {
    setOpeningPortal(true)
    try {
      const res = await fetch('/api/subscription/portal', { method: 'POST' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Erro ao abrir o portal')
      window.location.href = data.url
    } catch (err: any) {
      setCheckoutError(err.message)
      setOpeningPortal(false)
    }
  }

  useEffect(() => {
    const loadSubscription = async () => {
      try {
        const supabase = createClient()
        const { data, error } = await supabase.rpc('get_my_subscription_status')
        if (error) throw error
        const row = data?.[0]
        if (row) {
          setSubscription({
            blocked: !!row.blocked,
            status: row.status,
            trialEndsAt: row.trial_ends_at,
            currentPeriodEnd: row.current_period_end,
            monthlyPrice: Number(row.monthly_price),
            billingEnabled: !!row.billing_enabled,
            planTier: row.plan_tier === 'completo' ? 'completo' : 'essencial',
            hasCompletoAccess: !!row.completo_access,
            autoRenew: !!row.auto_renew,
            inGrace: !!row.in_grace,
            blocksAt: row.blocks_at || null,
          })
        }
      } catch (err) {
        logError('painel:planos', 'erro ao carregar status da assinatura', err)
      } finally {
        setLoadingSub(false)
      }
    }
    loadSubscription()
    // Pagamentos por Pix (migration 067); sem a migration, a lista só fica vazia.
    createClient().from('subscription_payments').select('*').eq('status', 'approved').order('paid_at', { ascending: false }).limit(12)
      .then(({ data }) => setHistory((data as PaymentRow[]) || []), () => {})
  }, [reloadKey])

  const handleAssinar = async (tier: PlanTier) => {
    setStartingCheckout(true)
    setCheckoutError(null)
    try {
      const response = await fetch('/api/subscription/create-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tier }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Erro ao iniciar assinatura')
      window.location.href = data.url
    } catch (err: any) {
      logError('painel:planos', 'erro ao iniciar checkout da assinatura', err)
      setCheckoutError(err.message || 'Erro ao iniciar assinatura')
      setStartingCheckout(false)
    }
  }

  const handleCopyPix = () => {
    navigator.clipboard.writeText(PIX_PHONE_KEY)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const formatCurrency = (value: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value)

  const formatDate = (value: string | null) =>
    value ? new Date(value).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : null

  // Upgrade Essencial -> Completo no meio do período (migration 070): quem
  // paga no Pix acerta só a diferença dos dias que faltam; no cartão, a
  // Stripe já cobra o proporcional na troca de plano.
  const canUpgrade = !!subscription && subscription.billingEnabled && subscription.status === 'active'
    && subscription.planTier === 'essencial' && !subscription.inGrace
  const upgradeQuote = canUpgrade && !subscription?.autoRenew
    ? upgradePrice({
        essencialMonthly: subscription!.monthlyPrice,
        completoMonthly: COMPLETO_MONTHLY_PRICE,
        periodEnd: subscription!.currentPeriodEnd,
        annual: history.find((p) => p.kind !== 'upgrade')?.months === 12,
      })
    : null
  const extraPerMonth = COMPLETO_MONTHLY_PRICE - (subscription?.monthlyPrice ?? 49.9)

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="page-title">Planos</h1>
        <p className="page-subtitle">Sua assinatura e como apoiar o projeto.</p>
      </div>

      {/* Status atual */}
      <div className="card">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <Sparkles size={20} className="text-primary-500" />
            <h2 className="text-lg font-semibold text-gray-900">Seu plano</h2>
          </div>
          {loadingSub ? (
            <Loader2 size={16} className="animate-spin text-gray-400" />
          ) : !subscription || !subscription.billingEnabled ? (
            <span className="badge bg-primary-100 text-primary-700">Acesso liberado</span>
          ) : subscription.status === 'exempt' ? (
            <span className="badge bg-purple-100 text-purple-700">Isento</span>
          ) : subscription.status === 'active' ? (
            <span className="badge bg-green-100 text-green-700">Assinante</span>
          ) : (
            <span className="badge bg-blue-100 text-blue-700">Período de teste</span>
          )}
        </div>

        {!loadingSub && subscription && (
          !subscription.billingEnabled ? (
            <p className="text-gray-600 text-sm">
              Todas as funcionalidades dos dois planos estão liberadas para você, sem cobrança no momento.
            </p>
          ) : subscription.status === 'exempt' ? (
            <p className="text-gray-600 text-sm">
              Sua conta tem acesso liberado por cortesia, sem cobrança da mensalidade.
            </p>
          ) : subscription.status === 'active' ? (
            <p className="text-gray-600 text-sm">
              Plano {subscription.planTier === 'completo' ? 'Completo' : 'Essencial'}
              {formatDate(subscription.currentPeriodEnd) && (subscription.autoRenew
                ? <> — renova sozinho no cartão em {formatDate(subscription.currentPeriodEnd)}.</>
                : subscription.inGrace
                  ? <> — venceu em {formatDate(subscription.currentPeriodEnd)}. Pague com Pix até {formatDate(subscription.blocksAt)} para não parar de receber pedidos.</>
                  : <> — em dia até {formatDate(subscription.currentPeriodEnd)}. Para continuar, pague com Pix até essa data (a gente avisa antes).</>
              )}
            </p>
          ) : (
            <p className="text-gray-600 text-sm">
              {formatDate(subscription.trialEndsAt) ? (
                <>Seu período de teste grátis termina em {formatDate(subscription.trialEndsAt)}, com tudo
                liberado até lá. Depois disso, escolha um dos planos abaixo pra continuar usando o painel.</>
              ) : (
                <>Você ainda está no período de teste, sem prazo definido, com tudo liberado.</>
              )}
            </p>
          )
        )}
      </div>

      {canUpgrade && (upgradeQuote || subscription?.autoRenew) && (
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-primary-600 to-primary-800 p-5 text-white shadow-lg">
          <div className="absolute -right-6 -top-6 h-28 w-28 rounded-full bg-comanda/30 blur-2xl" aria-hidden />
          <div className="relative flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="flex-1">
              <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-comanda"><Rocket size={14} /> Upgrade sem pagar duas vezes</p>
              <p className="mt-1 font-display text-xl font-extrabold leading-tight">Libere o Completo hoje e pague só a diferença</p>
              <p className="mt-1 text-sm text-white/80">
                {upgradeQuote
                  ? <>São {upgradeQuote.days} {upgradeQuote.days === 1 ? 'dia' : 'dias'} até o seu vencimento: o upgrade sai por <strong className="text-white">{formatCurrency(upgradeQuote.amount)}</strong>, não {formatCurrency(COMPLETO_MONTHLY_PRICE)}. O vencimento continua o mesmo e, a partir da próxima, a mensalidade é {formatCurrency(COMPLETO_MONTHLY_PRICE)}.</>
                  : <>Na troca de plano o cartão cobra só o proporcional dos dias que faltam. A partir da próxima fatura, {formatCurrency(COMPLETO_MONTHLY_PRICE)}/mês.</>}
              </p>
            </div>
            <button
              type="button"
              onClick={() => (upgradeQuote ? setUpgradeOpen(true) : handleAssinar('completo'))}
              disabled={startingCheckout}
              className="flex-shrink-0 inline-flex items-center justify-center gap-2 rounded-xl bg-comanda px-5 py-3 font-bold text-[#14172B] shadow hover:bg-comanda/90 transition-colors"
            >
              {startingCheckout ? <Loader2 size={18} className="animate-spin" /> : <>Fazer upgrade{upgradeQuote ? ` por ${formatCurrency(upgradeQuote.amount)}` : ''} <ArrowUpRight size={18} /></>}
            </button>
          </div>
        </div>
      )}

      {campaign && discountText({ discountPercent: campaign.discount_percent, discountMonths: campaign.discount_months }) && subscription?.status !== 'active' && (
        <div className="rounded-xl border border-primary-200 bg-primary-50 p-3 text-sm text-primary-900">
          Você entrou pela campanha <strong>{campaign.name}</strong>: {discountText({ discountPercent: campaign.discount_percent, discountMonths: campaign.discount_months })}, aplicado na hora do pagamento.
        </div>
      )}

      {returnMessage && (
        <div className="bg-primary-50 text-primary-800 p-3 rounded-lg text-sm">{returnMessage}</div>
      )}

      {subscription?.autoRenew && (
        <div className="card flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="font-semibold text-gray-900">Cartão, faturas e cancelamento</p>
            <p className="text-sm text-gray-600">Troque o cartão, baixe notas e cancele quando quiser, sem falar com ninguém.</p>
          </div>
          <button onClick={openPortal} disabled={openingPortal} className="btn-secondary flex-shrink-0">
            {openingPortal ? <Loader2 size={18} className="animate-spin" /> : <><CreditCard size={18} /> Gerenciar assinatura</>}
          </button>
        </div>
      )}

      {checkoutError && (
        <div className="bg-red-50 text-red-600 p-3 rounded-lg text-sm">{checkoutError}</div>
      )}

      {/* Mensal ou anual */}
      {subscription?.billingEnabled && subscription.status !== 'exempt' && !subscription.autoRenew && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-xl border border-gray-200 p-1 bg-white" role="radiogroup" aria-label="Período">
            {([1, 12] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={months === m} onClick={() => setMonths(m)} className={`px-4 py-1.5 rounded-lg text-sm font-semibold ${months === m ? 'bg-primary-500 text-white' : 'text-gray-700'}`}>
                {m === 1 ? 'Mensal' : 'Anual'}
              </button>
            ))}
          </div>
          <span className="text-sm text-green-700 font-semibold">Anual no Pix: 12 meses pelo preço de {ANNUAL_MONTHS_PAID}</span>
        </div>
      )}

      {/* Dois planos */}
      <div className="grid sm:grid-cols-2 gap-4">
        {(
          [
            { tier: 'essencial' as PlanTier, name: 'Essencial', price: subscription?.monthlyPrice ?? 49.9, features: ESSENCIAL_FEATURES },
            { tier: 'completo' as PlanTier, name: 'Completo', price: COMPLETO_MONTHLY_PRICE, features: COMPLETO_FEATURES },
          ]
        ).map((plan) => {
          // "Plano atual" só para quem já paga: no teste grátis todo mundo
          // nasce com plan_tier 'essencial', e o botão de assinar sumia.
          const isCurrent = subscription?.status === 'active' && subscription.planTier === plan.tier
          return (
            <div
              key={plan.tier}
              className={plan.tier === 'completo'
                ? 'card relative border-2 border-primary-500 shadow-xl shadow-primary-500/15 ring-4 ring-primary-500/10 sm:-translate-y-1 order-first sm:order-none'
                : 'card'}
            >
              {plan.tier === 'completo' && (
                <span className="absolute -top-3 left-4 inline-flex items-center gap-1 rounded-full bg-comanda px-3 py-0.5 text-xs font-extrabold text-[#14172B] shadow">
                  <Sparkles size={12} /> Mais vendas · o mais escolhido
                </span>
              )}
              <div className={`flex items-center justify-between mb-1 ${plan.tier === 'completo' ? 'mt-1' : ''}`}>
                <h3 className="font-semibold text-gray-900 flex items-center gap-1.5">
                  {plan.tier === 'completo' && <Layers size={16} className="text-primary-600" />}
                  {plan.name}
                </h3>
                {isCurrent && <span className="badge bg-primary-100 text-primary-700">Plano atual</span>}
              </div>
              {months === 12 && !subscription?.autoRenew ? (
                <div className="mb-3">
                  <p className="text-2xl font-bold text-gray-900">{formatCurrency(plan.price * ANNUAL_MONTHS_PAID)}<span className="text-sm font-normal text-gray-500">/ano</span></p>
                  <p className="text-xs text-green-700">equivale a {formatCurrency((plan.price * ANNUAL_MONTHS_PAID) / 12)}/mês · <span className="line-through text-gray-400">{formatCurrency(plan.price * 12)}</span></p>
                </div>
              ) : (
                <p className="text-2xl font-bold text-gray-900 mb-3">
                  {formatCurrency(plan.price)}<span className="text-sm font-normal text-gray-500">/mês</span>
                </p>
              )}
              {plan.tier === 'completo' && extraPerMonth > 0 && (
                <p className="-mt-2 mb-3 text-xs font-semibold text-primary-700">
                  Só {formatCurrency(extraPerMonth)} a mais que o Essencial: menos de {formatCurrency(Math.ceil((extraPerMonth / 30) * 100) / 100)} por dia pra vender mais com promoções, cupons e fidelidade.
                </p>
              )}
              <div className="space-y-1.5 mb-4">
                {plan.features.map((feature) => (
                  <div key={feature} className="flex items-center gap-2 text-sm text-gray-700">
                    <CheckCircle2 size={15} className="text-primary-500 flex-shrink-0" />
                    {feature}
                  </div>
                ))}
              </div>
              {subscription?.billingEnabled && subscription.status !== 'exempt' && (
                <div className="space-y-2">
                  {plan.tier === 'completo' && upgradeQuote && (
                    <button onClick={() => setUpgradeOpen(true)} className="btn-primary w-full">
                      <Rocket size={18} /> Upgrade agora por {formatCurrency(upgradeQuote.amount)}
                    </button>
                  )}
                  {!subscription.autoRenew && !(plan.tier === 'completo' && upgradeQuote) && (
                    <button onClick={() => setPixFor(plan.tier)} className={plan.tier === 'completo' || isCurrent ? 'btn-primary w-full' : 'btn-secondary w-full'}>
                      <QrCode size={18} />
                      {isCurrent ? (months === 12 ? 'Renovar por 12 meses com Pix' : 'Renovar 1 mês com Pix') : `Pagar o ${plan.name} com Pix`}
                    </button>
                  )}
                  {months === 1 && !isCurrent && (
                    <button onClick={() => handleAssinar(plan.tier)} className={subscription.autoRenew ? 'btn-primary w-full' : 'btn-secondary w-full text-sm'} disabled={startingCheckout}>
                      {startingCheckout ? <Loader2 size={16} className="animate-spin" /> : <><CreditCard size={16} /> {subscription.autoRenew ? `Mudar para o ${plan.name}` : 'Ou assinar no cartão (renova sozinho)'}</>}
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      <p className="text-gray-500 text-xs flex items-center gap-1.5">
        <Clock size={14} className="text-gray-400 flex-shrink-0" />
        Pague com Pix (mensal ou anual, sem renovação automática: avisamos antes de vencer) ou no cartão
        (renova sozinho, checkout seguro da Stripe). Sem fidelidade. Passou do vencimento, você ainda tem 3 dias
        de carência antes do cardápio parar de receber pedidos. Separada da comissão de {formatCurrency(1)} por pedido pago automaticamente pelo Mercado Pago
        no seu cardápio, que continua valendo do mesmo jeito.
      </p>

      {history.length > 0 && (
        <div className="card">
          <h2 className="font-semibold text-gray-900 flex items-center gap-2 mb-3"><Receipt size={18} className="text-primary-500" /> Pagamentos</h2>
          <ul className="divide-y divide-gray-100 text-sm">
            {history.map((p) => (
              <li key={p.id} className="py-2 flex justify-between gap-3">
                <span className="text-gray-700">{formatDate(p.paid_at)} · {p.kind === 'upgrade' ? 'Upgrade para o Completo' : <>{p.plan_tier === 'completo' ? 'Completo' : 'Essencial'} · {p.months === 12 ? '12 meses' : '1 mês'}{p.kind === 'manual' ? ' · registrado pela equipe' : ''}</>}{p.period_end ? ` · até ${formatDate(p.period_end)}` : ''}</span>
                <span className="font-medium tabular-nums">{formatCurrency(Number(p.amount))}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {upgradeOpen && (
        <SubscriptionPixModal tier="completo" months={1} upgrade onClose={() => setUpgradeOpen(false)} onPaid={() => setReloadKey((k) => k + 1)} />
      )}

      {pixFor && (
        <SubscriptionPixModal tier={pixFor} months={months} onClose={() => setPixFor(null)} onPaid={() => setReloadKey((k) => k + 1)} />
      )}

      <a
        href={`https://wa.me/${CONTACT_WHATSAPP}?text=${encodeURIComponent('Olá! Tenho uma dúvida sobre a assinatura do Freguês.')}`}
        target="_blank"
        rel="noopener noreferrer"
        className="btn-secondary inline-flex"
      >
        <MessageCircle size={18} />
        Falar no WhatsApp
      </a>

      {/* Doação */}
      <div className="card bg-gradient-to-br from-primary-50 to-white border-primary-100">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 bg-primary-100 rounded-full flex items-center justify-center flex-shrink-0">
            <Heart size={22} className="text-primary-600" />
          </div>
          <div className="flex-1">
            <h2 className="text-lg font-semibold text-gray-900 mb-1">Gostou do sistema?</h2>
            <p className="text-gray-600 text-sm mb-4">
              Se o Freguês está te ajudando a vender mais, uma doação (de qualquer valor) nos incentiva a continuar trazendo
              melhorias — e até outros sistemas — para você.
            </p>
            <button onClick={() => setShowDonateModal(true)} className="btn-primary">
              <Gift size={18} />
              Fazer uma doação
            </button>
          </div>
        </div>
      </div>

      {/* Modal de doação */}
      {showDonateModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" onClick={() => setShowDonateModal(false)} />
          <div className="relative bg-white pb-safe rounded-t-3xl sm:rounded-2xl shadow-xl w-full max-w-sm max-h-[92dvh] sm:max-h-[90vh] overflow-y-auto p-6 animate-slide-up sm:animate-fade-in">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-gray-900">Doar via PIX</h2>
              <button onClick={() => setShowDonateModal(false)} className="p-1 hover:bg-gray-100 rounded" aria-label="Fechar">
                <X size={20} />
              </button>
            </div>

            <p className="text-sm text-gray-600 mb-4">
              Muito obrigado por considerar apoiar o projeto! A chave PIX é um número de celular:
            </p>

            <div className="bg-gray-50 rounded-lg p-4 text-center mb-4">
              <p className="text-xs text-gray-500 mb-1">Chave PIX (celular)</p>
              <p className="text-xl font-bold text-gray-900">{PIX_PHONE_DISPLAY}</p>
            </div>

            <button onClick={handleCopyPix} className="btn-secondary w-full mb-2">
              <Copy size={16} />
              {copied ? 'Chave copiada!' : 'Copiar chave PIX'}
            </button>

            <p className="text-xs text-gray-400 text-center">
              Abra o app do seu banco, escolha &quot;Pix&quot; → &quot;Chave celular&quot; e cole a chave copiada.
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
