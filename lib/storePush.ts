// Notificação no celular do LOJISTA (aparelhos registrados em
// push_subscriptions, os mesmos do aviso de pedido novo). Só servidor.
import type { SupabaseClient } from '@supabase/supabase-js'
import { getWebPush } from './webpush'
import { logError } from './logger'

export async function sendStorePush(admin: SupabaseClient, establishmentId: string, message: { title: string; body: string; url: string }): Promise<number> {
  const { data: subs, error } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('establishment_id', establishmentId)
  if (error || !subs?.length) return 0
  const webpush = getWebPush()
  const payload = JSON.stringify(message)
  const stale: string[] = []
  let sent = 0
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload)
      sent++
    } catch (err) {
      const code = (err as { statusCode?: number })?.statusCode
      if (code === 404 || code === 410) stale.push(s.id)
      else logError('push:loja', 'erro ao enviar aviso ao lojista', err, establishmentId)
    }
  }))
  if (stale.length) await admin.from('push_subscriptions').delete().in('id', stale)
  return sent
}
