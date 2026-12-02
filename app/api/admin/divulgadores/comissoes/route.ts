import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getPlatformAdminUser } from '@/lib/platformAdmin'
import { logError } from '@/lib/logger'

export const runtime = 'nodejs'

// Extrato de comissões pro admin, com filtro opcional de período
// (?from=YYYY-MM-DD&to=YYYY-MM-DD). Lê `comissoes`, que é só o espelho
// local do que a Stripe já processou (ver app/api/stripe/webhook) -- não
// existe fila de pagamento pra reprocessar aqui, a Stripe já pagou.
export async function GET(request: NextRequest) {
  const adminUser = await getPlatformAdminUser()
  if (!adminUser) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const from = searchParams.get('from')
  const to = searchParams.get('to')

  const admin = createAdminClient()

  try {
    const run = (cols: string) => {
      let query = admin.from('comissoes').select(cols).order('criado_em', { ascending: false })
      if (from) query = query.gte('criado_em', new Date(from).toISOString())
      if (to) query = query.lte('criado_em', new Date(to).toISOString())
      return query
    }
    const base = 'id, criado_em, valor_assinatura, percentual_aplicado, valor_comissao, status, divulgador_id, divulgadores(nome), establishments(name)'
    // origem/paga_em vêm da migration 067; sem ela, lê o extrato antigo.
    let { data, error } = await run(base + ', origem, paga_em')
    if (error) ({ data, error } = await run(base))
    if (error) throw error

    const rows = (data || []).map((c: any) => ({
      id: c.id,
      criadoEm: c.criado_em,
      divulgadorNome: c.divulgadores?.nome || '—',
      estabelecimentoNome: c.establishments?.name || '—',
      valorAssinatura: Number(c.valor_assinatura),
      percentualAplicado: Number(c.percentual_aplicado),
      valorComissao: Number(c.valor_comissao),
      status: c.status,
      divulgadorId: c.divulgador_id,
      origem: c.origem || 'stripe',
      pagaEm: c.paga_em || null,
    }))

    return NextResponse.json({ comissoes: rows })
  } catch (err) {
    logError('api:admin:divulgadores:comissoes', 'erro ao carregar extrato', err)
    return NextResponse.json({ error: 'Erro ao carregar extrato' }, { status: 500 })
  }
}

// Pix: a plataforma paga o divulgador por fora (fim do mês) e marca aqui.
export async function PATCH(request: NextRequest) {
  const adminUser = await getPlatformAdminUser()
  if (!adminUser) return NextResponse.json({ error: 'Não autorizado' }, { status: 403 })
  const body = await request.json().catch(() => ({}))
  const ids: string[] = Array.isArray(body?.ids) ? body.ids.filter((x: unknown) => typeof x === 'string').slice(0, 500) : []
  if (!ids.length) return NextResponse.json({ error: 'Nada para marcar' }, { status: 400 })
  const { data, error } = await createAdminClient()
    .from('comissoes')
    .update({ status: 'paga', paga_em: new Date().toISOString() })
    .in('id', ids)
    .eq('status', 'a_pagar')
    .select('id')
  if (error) {
    logError('api:admin:divulgadores:comissoes', 'erro ao marcar comissões pagas', error)
    return NextResponse.json({ error: 'Erro ao marcar como paga' }, { status: 500 })
  }
  return NextResponse.json({ updated: data?.length || 0 })
}
