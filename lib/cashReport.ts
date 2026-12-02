// Caixa (migration 065): linhas do resumo por forma de pagamento,
// diferença do contado e o comprovante de fechamento (térmica e WhatsApp).
import { formatBRL } from './money'

export interface CashSummary {
  session_id: string
  opened_at: string
  closed_at: string | null
  opening: number
  by_method: Record<string, number>
  orders: number
  sangria: number
  suprimento: number
  courier_cash: number
  cash_expected: number
}

export const COUNTED_METHODS = ['dinheiro', 'pix', 'cartao_credito', 'cartao_debito', 'outro'] as const
export type CountedMethod = (typeof COUNTED_METHODS)[number]

export const METHOD_LABEL: Record<string, string> = {
  dinheiro: 'Dinheiro na gaveta',
  pix: 'Pix (manual)',
  cartao_credito: 'Cartão de crédito',
  cartao_debito: 'Cartão de débito',
  outro: 'Outros (vale etc.)',
  mercadopago_pix: 'Pix automático (já na conta)',
  nao_informado: 'Sem forma informada',
}

const n = (v: unknown) => Math.round(Number(v || 0) * 100) / 100

/** Valor esperado de cada forma conferida no fechamento. */
export function expectedFor(s: CashSummary, method: CountedMethod): number {
  return method === 'dinheiro' ? n(s.cash_expected) : n(s.by_method[method])
}

export function salesTotal(s: CashSummary): number {
  return n(Object.values(s.by_method).reduce((a, b) => a + Number(b || 0), 0))
}

export function differences(s: CashSummary, counted: Partial<Record<CountedMethod, number>>) {
  const rows = COUNTED_METHODS.filter((m) => counted[m] !== undefined || expectedFor(s, m) !== 0).map((m) => {
    const exp = expectedFor(s, m)
    const got = counted[m]
    return { method: m, label: METHOD_LABEL[m], expected: exp, counted: got ?? null, diff: got === undefined ? null : n(got - exp) }
  })
  return { rows, total: n(rows.reduce((a, r) => a + (r.diff ?? 0), 0)) }
}

const brl = (v: number) => formatBRL(n(v)).replace(/ /g, ' ')
const time = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })

/** Comprovante de fechamento em texto (térmica 32/48 colunas ou WhatsApp). */
export function closingText(storeName: string, s: CashSummary, counted: Partial<Record<CountedMethod, number>> | null, cols = 48): string {
  const line = (l: string, r: string) => l + ' '.repeat(Math.max(1, cols - l.length - r.length)) + r
  const dash = '-'.repeat(cols)
  const out = [storeName.slice(0, cols), `FECHAMENTO DE CAIXA`, `Aberto: ${time(s.opened_at)}`, s.closed_at ? `Fechado: ${time(s.closed_at)}` : 'Caixa ainda aberto', dash]
  out.push(line('Pedidos', String(s.orders)), line('Total vendido', brl(salesTotal(s))), dash)
  for (const [m, v] of Object.entries(s.by_method).sort((a, b) => Number(b[1]) - Number(a[1]))) out.push(line((METHOD_LABEL[m] || m).replace(' na gaveta', '').slice(0, cols - 14), brl(Number(v))))
  out.push(dash, 'DINHEIRO', line('Fundo de troco', brl(s.opening)), line('+ Vendas em dinheiro', brl(Number(s.by_method.dinheiro || 0))))
  if (s.suprimento) out.push(line('+ Suprimentos', brl(s.suprimento)))
  if (s.sangria) out.push(line('- Sangrias', brl(s.sangria)))
  if (s.courier_cash) out.push(line('- Motoboys pagos do caixa', brl(s.courier_cash)))
  out.push(line('= Esperado na gaveta', brl(s.cash_expected)))
  if (counted) {
    const d = differences(s, counted)
    out.push(dash, 'CONFERENCIA')
    for (const r of d.rows) if (r.counted !== null) out.push(line(r.label.replace(' na gaveta', '').slice(0, cols - 24), `${brl(r.counted)} (${r.diff! >= 0 ? '+' : ''}${brl(r.diff!)})`))
    out.push(line('Diferenca total', `${d.total >= 0 ? '+' : ''}${brl(d.total)}`))
  }
  return out.join('\n').normalize('NFD').replace(/[̀-ͯ]/g, '')
}
