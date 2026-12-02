// Lembretes de vencimento (migration 063), chamados pelo cron de cada
// minuto: a partir das 9h do horário da loja, no máximo um aviso por
// tipo (7, 3, 1 dia antes, no dia) por vencimento, e um por dia na
// carência. O dono da plataforma recebe alerta no dia e na carência.
import type { SupabaseClient } from '@supabase/supabase-js'
import { DEFAULT_TZ, localDateOf, subscriptionDeadline, subscriptionNotice } from './subscriptionDeadline'
import { sendStorePush } from './storePush'
import { addOwnerAlert } from './ownerAlerts'
import { logError } from './logger'

function localHour(now: Date, tz: string): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(now))
}

export async function runSubscriptionReminders(admin: SupabaseClient, now = new Date()): Promise<number> {
  const { data: settings } = await admin.from('platform_settings').select('billing_enabled').eq('id', true).maybeSingle()
  if (!settings?.billing_enabled) return 0
  const { data: stores, error } = await admin
    .from('establishments')
    .select('id, name, created_at, subscription_status, trial_ends_at, current_period_end, timezone, stripe_subscription_id')
    .in('subscription_status', ['trial', 'active'])
  if (error) throw error

  let sent = 0
  for (const e of stores || []) {
    const tz = e.timezone || DEFAULT_TZ
    if (localHour(now, tz) < 9) continue
    const deadline = subscriptionDeadline({ billingEnabled: true, status: e.subscription_status, trialEndsAt: e.trial_ends_at, currentPeriodEnd: e.current_period_end, createdAt: e.created_at, timezone: tz })
    if (!deadline || !deadline.hasGrace) continue
    const today = localDateOf(now, tz)
    const dueDay = localDateOf(deadline.dueAt, tz)
    const notice = subscriptionNotice({
      billing_enabled: true,
      blocked: deadline.blocksAt <= now,
      status: e.subscription_status,
      due_at: deadline.dueAt.toISOString(),
      blocks_at: deadline.blocksAt.toISOString(),
      in_grace: deadline.blocksAt > now && today > dueDay,
      timezone: tz,
      auto_renew: e.subscription_status === 'active' && !!e.stripe_subscription_id,
    }, now)
    if (!notice) continue

    const refDate = notice.kind === 'carencia' ? today : dueDay
    const { data: inserted, error: insErr } = await admin
      .from('subscription_notices')
      .upsert({ establishment_id: e.id, kind: notice.kind, ref_date: refDate }, { onConflict: 'establishment_id,kind,ref_date', ignoreDuplicates: true })
      .select('establishment_id')
    if (insErr) { logError('cron:vencimento', 'erro ao registrar aviso', insErr, e.id); continue }
    if (!inserted?.length) continue // já avisado

    try {
      sent += await sendStorePush(admin, e.id, {
        title: notice.level === 'carencia' ? 'Pague para a loja não parar' : e.subscription_status === 'trial' ? 'Seu teste grátis está acabando' : 'Mensalidade do Freguês',
        body: notice.text,
        url: '/painel/planos',
      })
    } catch (err) {
      logError('cron:vencimento', 'erro ao avisar lojista', err, e.id)
    }
    if (notice.kind === 'd1' || notice.kind === 'd0' || notice.kind === 'carencia') {
      const when = notice.kind === 'carencia' ? `está em carência (bloqueia em ${notice.days} dia(s))` : notice.kind === 'd0' ? 'vence hoje' : 'vence amanhã'
      await addOwnerAlert(admin, {
        kind: 'vencimento',
        title: `${e.name} ${when}`,
        body: `${e.subscription_status === 'trial' ? 'Teste grátis' : 'Mensalidade'} sem pagamento. Vale um contato.`,
        url: '/admin',
        dedupe: `vencimento:${e.id}:${notice.kind}:${refDate}`,
      })
    }
  }
  return sent
}
