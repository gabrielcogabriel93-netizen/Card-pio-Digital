// Mensalidade por Pix (migration 067): confere o pagamento no Mercado Pago
// e libera a loja. Usado pelo webhook e pela tela de Planos (que pergunta
// de tempos em tempos enquanto o QR está aberto, caso o webhook atrase).
import type { SupabaseClient } from '@supabase/supabase-js'
import { getPayment, getPlatformAccessToken } from './mercadoPago'
import { sendStorePush } from './storePush'
import { log, logError } from './logger'

export type SettleResult = 'approved' | 'pending' | 'rejected' | 'cancelled' | 'unknown' | 'amount_mismatch'

export async function settleSubscriptionPix(admin: SupabaseClient, mpPaymentId: string): Promise<SettleResult> {
  const token = await getPlatformAccessToken(admin)
  const payment = await getPayment(token, mpPaymentId)

  if (payment.status === 'approved') {
    const { data, error } = await admin.rpc('confirm_subscription_pix', { p_mp_payment_id: mpPaymentId, p_amount: payment.amount })
    if (error) throw error
    const r = data as { status: string; establishment_id?: string; repeated?: boolean; period_end?: string; months?: number; upgrade?: boolean }
    if (r.status === 'amount_mismatch') {
      logError('mensalidade:pix', 'valor pago menor que a cobrança', { mpPaymentId, pago: payment.amount })
      return 'amount_mismatch'
    }
    if (r.status === 'approved' && r.establishment_id && !r.repeated) {
      log('mensalidade:pix', 'mensalidade paga por Pix', { establishmentId: r.establishment_id, months: r.months })
      const ate = r.period_end ? new Date(r.period_end).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : ''
      await sendStorePush(admin, r.establishment_id, {
        title: r.upgrade ? 'Bem-vindo ao Completo 🚀' : 'Pagamento confirmado ✅',
        body: r.upgrade
          ? 'Upgrade confirmado: todas as ferramentas do plano Completo já estão liberadas.'
          : `Sua assinatura está em dia${ate ? ` até ${ate}` : ''}. Obrigado!`,
        url: '/painel/planos',
      }).catch(() => 0)
    }
    return r.status === 'unknown' ? 'unknown' : 'approved'
  }

  if (payment.status === 'rejected' || payment.status === 'cancelled') {
    await admin.from('subscription_payments').update({ status: payment.status }).eq('mercadopago_payment_id', mpPaymentId).eq('status', 'pending')
    return payment.status
  }
  return 'pending'
}
