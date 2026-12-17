import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getPlatformAdminUser } from '@/lib/platformAdmin'
import { logError } from '@/lib/logger'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Métricas dos fregueses das lojas (migration 071): pedidos, recompra,
// retenção de clientes e lojas esfriando.
export async function GET(request: NextRequest) {
  const adminUser = await getPlatformAdminUser()
  if (!adminUser) return NextResponse.json({ error: 'Não autorizado' }, { status: 403 })
  const days = Math.min(180, Math.max(7, Number(request.nextUrl.searchParams.get('dias')) || 30))
  const { data, error } = await createAdminClient().rpc('admin_marketplace_metrics', { p_days: days })
  if (error) {
    if (/does not exist|function/i.test(error.message)) {
      return NextResponse.json({ error: 'Rode a migration 071 no Supabase para ver estas métricas.', missing: true }, { status: 503 })
    }
    logError('api:admin:marketplace', 'erro ao calcular métricas', error)
    return NextResponse.json({ error: 'Erro ao calcular métricas' }, { status: 500 })
  }
  return NextResponse.json(data)
}
