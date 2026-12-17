import { NextRequest, NextResponse } from 'next/server'
import { createClient as createServerSupabaseClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createPlatformPixPayment, getPlatformAccessToken } from '@/lib/mercadoPago'
import { settleSubscriptionPix } from '@/lib/subscriptionPix'
import { pixPrice, upgradePrice } from '@/lib/subscriptionPricing'
import { COMPLETO_MONTHLY_PRICE, type PlanTier } from '@/lib/plans'
import { getBaseUrl } from '@/lib/baseUrl'
import { logError } from '@/lib/logger'

export const runtime = 'nodejs'

const PIX_VALID_MS = 23 * 3_600_000

// Mensalidade por Pix (migration 067). Sempre a loja de quem está logado;
// o valor sai daqui (plano + meses + campanha), nunca do navegador.
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}))
    const tier: PlanTier = body?.tier === 'completo' ? 'completo' : 'essencial'
    const months: 1 | 12 = Number(body?.months) === 12 ? 12 : 1
    const upgrade = body?.upgrade === true

    const supabase = await createServerSupabaseClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })

    const admin = createAdminClient()
    const { data: est } = await admin
      .from('establishments')
      .select('id, name, subscription_status, plan_tier, current_period_end, stripe_subscription_id, signup_campaign')
      .eq('owner_id', user.id)
      .maybeSingle()
    if (!est) return NextResponse.json({ error: 'Estabelecimento não encontrado' }, { status: 404 })
    if (est.subscription_status === 'exempt') return NextResponse.json({ error: 'Sua loja é isenta de mensalidade.' }, { status: 400 })

    const { data: settings } = await admin.from('platform_settings').select('billing_enabled, monthly_price').eq('id', true).single()
    if (!settings?.billing_enabled) return NextResponse.json({ error: 'A cobrança da plataforma não está ativa no momento.' }, { status: 400 })

    // Quem já tem renovação automática no cartão não paga duas vezes.
    if (est.stripe_subscription_id && est.subscription_status === 'active' && est.current_period_end && new Date(est.current_period_end) > new Date()) {
      return NextResponse.json({ error: 'Sua assinatura já renova sozinha no cartão. Para trocar para Pix, cancele a renovação em "Gerenciar cartão" e pague quando vencer.' }, { status: 400 })
    }

    if (upgrade) return upgradePix({ admin, est, settings, user })

    const { count: paidBefore } = await admin.from('subscription_payments').select('id', { count: 'exact', head: true }).eq('establishment_id', est.id).eq('status', 'approved')
    let campaign: { percent: number; months: number; code: string } | null = null
    if (est.signup_campaign && !paidBefore && !est.stripe_subscription_id) {
      const { data: c } = await admin.from('signup_campaigns').select('code, discount_percent, discount_months').eq('code', est.signup_campaign).maybeSingle()
      if (c && c.discount_percent > 0 && c.discount_months > 0) campaign = { percent: c.discount_percent, months: c.discount_months, code: c.code }
    }
    const monthly = tier === 'completo' ? COMPLETO_MONTHLY_PRICE : Number(settings.monthly_price)
    const price = pixPrice({ monthly, months, campaign, firstPayment: !paidBefore && !est.stripe_subscription_id })

    // Mesmo QR se a loja abrir de novo (não cria cobrança repetida).
    const { data: open } = await admin
      .from('subscription_payments')
      .select('*')
      .eq('establishment_id', est.id).eq('status', 'pending').eq('plan_tier', tier).eq('months', months)
      .gt('expires_at', new Date(Date.now() + 10 * 60_000).toISOString())
      .order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (open && open.kind !== 'upgrade' && Number(open.amount) === price.amount && open.qr_code) {
      return NextResponse.json({ ...pick(open), full: price.full, discount: price.discount, reason: price.reason })
    }

    const token = await getPlatformAccessToken(admin)
    const ref = `assinatura:${est.id}:${Date.now()}`
    const pix = await createPlatformPixPayment({
      accessToken: token,
      amount: price.amount,
      description: `Freguês · plano ${tier === 'completo' ? 'Completo' : 'Essencial'} · ${months === 12 ? '12 meses' : '1 mês'}`,
      payerEmail: user.email || 'lojista@fregues.app',
      payerFirstName: (est.name || 'Loja').slice(0, 40),
      externalReference: ref,
      notificationUrl: `${getBaseUrl()}/api/mercadopago/webhook`,
      idempotencyKey: ref,
    })
    const expires_at = new Date(Date.now() + PIX_VALID_MS).toISOString()
    const { data: row, error } = await admin.from('subscription_payments').insert({
      establishment_id: est.id,
      mercadopago_payment_id: pix.paymentId,
      amount: price.amount,
      discount: price.discount,
      months,
      plan_tier: tier,
      method: 'pix',
      qr_code: pix.qrCode,
      qr_code_base64: pix.qrCodeBase64,
      expires_at,
      campaign_code: price.reason === 'campanha' ? campaign?.code ?? null : null,
    }).select('id, amount, months, plan_tier, qr_code, qr_code_base64, expires_at').single()
    if (error) throw error

    await admin.from('subscription_events').insert({ establishment_id: est.id, event: 'checkout_started', plan_tier: tier, amount: price.amount }).then(() => {}, () => {})
    return NextResponse.json({ ...row, amount: Number(row.amount), full: price.full, discount: price.discount, reason: price.reason })
  } catch (err: any) {
    logError('api:subscription:pix', 'erro ao gerar Pix da mensalidade', err)
    return NextResponse.json({ error: 'Não foi possível gerar o Pix agora. Tente de novo em instantes.' }, { status: 500 })
  }
}

const pick = (r: any) => ({
  id: r.id, amount: Number(r.amount), months: r.months, plan_tier: r.plan_tier,
  qr_code: r.qr_code, qr_code_base64: r.qr_code_base64, expires_at: r.expires_at,
})

// Upgrade Essencial -> Completo (migration 070): paga só a diferença dos
// dias que faltam; o vencimento continua o mesmo e a próxima mensalidade
// já sai pelo preço do Completo.
async function upgradePix({ admin, est, settings, user }: {
  admin: ReturnType<typeof createAdminClient>
  est: { id: string; name: string | null; subscription_status: string; plan_tier: string | null; current_period_end: string | null }
  settings: { monthly_price: number | string }
  user: { email?: string | null }
}) {
  if (est.subscription_status !== 'active' || est.plan_tier === 'completo') {
    return NextResponse.json({ error: 'O upgrade com diferença é para quem já assina o Essencial.' }, { status: 400 })
  }
  const { data: last } = await admin.from('subscription_payments').select('months')
    .eq('establishment_id', est.id).eq('status', 'approved').order('paid_at', { ascending: false }).limit(1).maybeSingle()
  const price = upgradePrice({
    essencialMonthly: Number(settings.monthly_price),
    completoMonthly: COMPLETO_MONTHLY_PRICE,
    periodEnd: est.current_period_end,
    annual: last?.months === 12,
  })
  if (!price) {
    return NextResponse.json({ error: 'Sua assinatura já venceu: é só pagar o Completo direto.' }, { status: 400 })
  }

  const { data: open } = await admin.from('subscription_payments').select('*')
    .eq('establishment_id', est.id).eq('status', 'pending').eq('kind', 'upgrade')
    .gt('expires_at', new Date(Date.now() + 10 * 60_000).toISOString())
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  const extra = { full: price.amount, discount: 0, reason: null, upgrade: true, days: price.days }
  if (open && Number(open.amount) === price.amount && open.qr_code) {
    return NextResponse.json({ ...pick(open), ...extra })
  }

  const token = await getPlatformAccessToken(admin)
  const ref = `assinatura:${est.id}:upgrade:${Date.now()}`
  const pix = await createPlatformPixPayment({
    accessToken: token,
    amount: price.amount,
    description: `Freguês · upgrade para o Completo (${price.days} dias)`,
    payerEmail: user.email || 'lojista@fregues.app',
    payerFirstName: (est.name || 'Loja').slice(0, 40),
    externalReference: ref,
    notificationUrl: `${getBaseUrl()}/api/mercadopago/webhook`,
    idempotencyKey: ref,
  })
  const { data: row, error } = await admin.from('subscription_payments').insert({
    establishment_id: est.id,
    mercadopago_payment_id: pix.paymentId,
    amount: price.amount,
    discount: 0,
    months: 1,
    plan_tier: 'completo',
    method: 'pix',
    kind: 'upgrade',
    qr_code: pix.qrCode,
    qr_code_base64: pix.qrCodeBase64,
    expires_at: new Date(Date.now() + PIX_VALID_MS).toISOString(),
  }).select('*').single()
  if (error) {
    if (/kind/.test(error.message || '')) {
      return NextResponse.json({ error: 'O upgrade fica disponível depois da atualização do sistema. Tente mais tarde.' }, { status: 503 })
    }
    throw error
  }
  await admin.from('subscription_events').insert({ establishment_id: est.id, event: 'checkout_started', plan_tier: 'completo', amount: price.amount }).then(() => {}, () => {})
  return NextResponse.json({ ...pick(row), ...extra })
}

// Tela de Planos pergunta se o Pix já caiu (a cada poucos segundos).
export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get('id') || ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'id inválido' }, { status: 400 })
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })

  // RLS: a loja só enxerga os próprios pagamentos.
  const { data: sp } = await supabase.from('subscription_payments').select('id, status, mercadopago_payment_id, created_at, period_end').eq('id', id).maybeSingle()
  if (!sp) return NextResponse.json({ error: 'Pagamento não encontrado' }, { status: 404 })
  if (sp.status !== 'pending') return NextResponse.json({ status: sp.status, period_end: sp.period_end })

  // Webhook atrasado: confere direto no Mercado Pago depois de alguns segundos.
  if (sp.mercadopago_payment_id && Date.now() - new Date(sp.created_at).getTime() > 15_000) {
    try {
      const result = await settleSubscriptionPix(createAdminClient(), sp.mercadopago_payment_id)
      if (result !== 'pending') {
        const { data: again } = await supabase.from('subscription_payments').select('status, period_end').eq('id', id).maybeSingle()
        return NextResponse.json({ status: again?.status || result, period_end: again?.period_end || null })
      }
    } catch (err) {
      logError('api:subscription:pix', 'erro ao conferir Pix da mensalidade', err)
    }
  }
  return NextResponse.json({ status: 'pending' })
}
