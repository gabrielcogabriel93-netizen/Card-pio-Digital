import { endOfDayInBrazil } from '@/lib/subscriptionDeadline'
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getPlatformAdminUser } from '@/lib/platformAdmin'
import { log, logError } from '@/lib/logger'
import { addOwnerAlert } from '@/lib/ownerAlerts'

export const runtime = 'nodejs'

interface OverrideBody {
  // 'exempt' isenta de cobrança pra sempre (cortesia); 'restore' volta ao
  // fluxo normal de trial/assinatura; 'set_trial_ends_at' ajusta o prazo
  // manualmente — útil tanto pro suporte quanto pra testar o bloqueio sem
  // esperar 30 dias de verdade. 'set_plan_tier' (migration 041) muda o
  // plano manualmente, sem passar pelo checkout Stripe -- pra corrigir
  // caso a caso sem precisar mexer direto no banco.
  // Migration 070: 'activate_manual' ativa a assinatura de quem pagou por
  // fora (com registro do pagamento); 'end_subscription' encerra (vence
  // hoje com carência, ou bloqueia na hora com blockNow).
  action: 'exempt' | 'restore' | 'set_trial_ends_at' | 'set_plan_tier' | 'activate_manual' | 'end_subscription'
  trialEndsAt?: string
  planTier?: 'essencial' | 'completo'
  months?: number
  until?: string
  amount?: number
  note?: string
  blockNow?: boolean
}

const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v)

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const adminUser = await getPlatformAdminUser()
  if (!adminUser) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 403 })
  }

  let body: OverrideBody
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 })
  }

  const admin = createAdminClient()

  try {
    if (body.action === 'exempt') {
      const { error } = await admin.from('establishments').update({ subscription_status: 'exempt' }).eq('id', params.id)
      if (error) throw error
    } else if (body.action === 'restore') {
      const { error } = await admin.from('establishments').update({ subscription_status: 'trial' }).eq('id', params.id)
      if (error) throw error
    } else if (body.action === 'set_trial_ends_at') {
      if (!body.trialEndsAt) {
        return NextResponse.json({ error: 'trialEndsAt é obrigatório' }, { status: 400 })
      }
      // Data escolhida (AAAA-MM-DD) vale até 23h59 desse dia em Brasília; antes virava
      // meia-noite UTC, que é 21h do dia anterior (incidente de 29/11).
      const trialEndsAt = isDay(body.trialEndsAt) ? endOfDayInBrazil(body.trialEndsAt) : body.trialEndsAt
      const { error } = await admin.from('establishments').update({ trial_ends_at: trialEndsAt }).eq('id', params.id)
      if (error) throw error
    } else if (body.action === 'set_plan_tier') {
      if (body.planTier !== 'essencial' && body.planTier !== 'completo') {
        return NextResponse.json({ error: 'planTier inválido' }, { status: 400 })
      }
      const { error } = await admin.from('establishments').update({ plan_tier: body.planTier }).eq('id', params.id)
      if (error) throw error
    } else if (body.action === 'activate_manual') {
      if (body.planTier !== 'essencial' && body.planTier !== 'completo') {
        return NextResponse.json({ error: 'planTier inválido' }, { status: 400 })
      }
      const amount = Number(body.amount ?? 0)
      if (!Number.isFinite(amount) || amount < 0 || amount > 10000) {
        return NextResponse.json({ error: 'Valor inválido' }, { status: 400 })
      }
      const until = body.until ? (isDay(body.until) ? endOfDayInBrazil(body.until) : body.until) : null
      const { data, error } = await admin.rpc('admin_activate_subscription', {
        p_establishment_id: params.id,
        p_tier: body.planTier,
        p_months: Number(body.months) === 12 ? 12 : 1,
        p_until: until,
        p_amount: amount,
        p_note: (body.note || `Pago por fora · ${adminUser.email}`).slice(0, 200),
      })
      if (error) {
        if (/does not exist|function/i.test(error.message)) {
          return NextResponse.json({ error: 'Rode a migration 070 no Supabase para usar a ativação manual.' }, { status: 503 })
        }
        return NextResponse.json({ error: error.message }, { status: 400 })
      }
      log('api:admin:establishments:override', 'assinatura ativada manualmente', { admin: adminUser.email, establishmentId: params.id, result: data })
    } else if (body.action === 'end_subscription') {
      const { error } = await admin.rpc('admin_end_subscription', { p_establishment_id: params.id, p_block_now: !!body.blockNow })
      if (error) {
        if (/does not exist|function/i.test(error.message)) {
          return NextResponse.json({ error: 'Rode a migration 070 no Supabase para encerrar assinaturas pelo painel.' }, { status: 503 })
        }
        return NextResponse.json({ error: error.message }, { status: 400 })
      }
    } else {
      return NextResponse.json({ error: 'Ação desconhecida' }, { status: 400 })
    }

    log('api:admin:establishments:override', 'override aplicado', { admin: adminUser.email, establishmentId: params.id, action: body.action })
    await addOwnerAlert(admin, { kind: 'admin', title: 'Ajuste manual em uma loja', body: `${body.action} por ${adminUser.email}`, url: '/admin' })
    return NextResponse.json({ ok: true })
  } catch (err) {
    logError('api:admin:establishments:override', 'erro ao aplicar override', err)
    return NextResponse.json({ error: 'Erro ao aplicar alteração' }, { status: 500 })
  }
}
