'use client'

// Admin: como os cardápios estão vendendo (migration 071). Pedidos,
// faturamento das lojas, recompra e retenção dos fregueses, com parecer
// automático e as lojas que pedem atenção.
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Loader2, TrendingUp, TrendingDown, Minus, Repeat, Users, ShoppingBag, Receipt, Snowflake, Lightbulb, ExternalLink } from 'lucide-react'
import { formatBRL } from '@/lib/money'

interface Totals {
  orders: number; orders_prev: number; gmv: number; gmv_prev: number
  active_stores: number; active_stores_prev: number; cancelled: number; online_orders: number
  customers: number; customers_prev: number; returning_customers: number; repeat_in_period: number
  customers_90d: number; repeat_90d: number; retained: number
}
interface Week { week: string; orders: number; gmv: number; customers: number }
interface Pay { method: string; n: number; gmv: number }
interface Store {
  id: string; name: string; slug: string; subscription_status: string; plan_tier: string
  orders: number; orders_prev: number; gmv: number; customers: number
  customers_90d: number; repeat_90d: number; last_order_at: string | null
}
interface Data { days: number; totals: Totals; weekly: Week[]; payments: Pay[]; stores: Store[] }

const PAY_LABEL: Record<string, string> = {
  pix: 'Pix', dinheiro: 'Dinheiro', cash: 'Dinheiro', credit_card: 'Crédito', credito: 'Crédito',
  debit_card: 'Débito', debito: 'Débito', cartao: 'Cartão', cartao_credito: 'Crédito', cartao_debito: 'Débito',
  mercadopago: 'Pix online', mercadopago_pix: 'Pix online', misto: 'Dividido', outro: 'Não informado',
}
const n = (v: unknown) => Number(v) || 0
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null)
const change = (cur: number, prev: number) => (prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 : null)
const fmtPct = (v: number | null) => (v == null ? '—' : `${v.toLocaleString('pt-BR')}%`)
const daysSince = (iso: string | null) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000) : null)

function Delta({ value, invert = false }: { value: number | null; invert?: boolean }) {
  if (value == null) return <span className="text-xs text-gray-400">sem base anterior</span>
  const up = value > 0
  const good = invert ? !up : up
  const Icon = value === 0 ? Minus : up ? TrendingUp : TrendingDown
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${value === 0 ? 'text-gray-500' : good ? 'text-green-700' : 'text-red-600'}`}>
      <Icon size={12} aria-hidden /> {value > 0 ? '+' : ''}{value.toLocaleString('pt-BR')}% <span className="font-normal text-gray-500">vs. anterior</span>
    </span>
  )
}

function Tile({ icon, label, value, sub, hint }: { icon: React.ReactNode; label: string; value: string; sub?: React.ReactNode; hint: string }) {
  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-4" title={hint}>
      <p className="flex items-center gap-1.5 text-xs font-medium text-gray-500">{icon}{label}</p>
      <p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-gray-900">{value}</p>
      <div className="mt-0.5 min-h-[1rem]">{sub}</div>
      <p className="mt-2 text-[11px] leading-snug text-gray-500">{hint}</p>
    </div>
  )
}

export function MarketplaceMetrics() {
  const [days, setDays] = useState(30)
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<'top' | 'esfriando' | 'paradas'>('top')
  const [hover, setHover] = useState<number | null>(null)

  useEffect(() => {
    let alive = true
    setLoading(true)
    fetch(`/api/admin/marketplace?dias=${days}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Erro ao carregar métricas')
        if (alive) { setData(d); setError(null) }
      })
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [days])

  const calc = useMemo(() => {
    if (!data) return null
    const t = Object.fromEntries(Object.entries(data.totals).map(([k, v]) => [k, n(v)])) as unknown as Totals
    const ticket = t.orders ? t.gmv / t.orders : null
    const perStoreDay = t.active_stores ? Math.round((t.orders / t.active_stores / data.days) * 10) / 10 : null
    const repeat90 = pct(t.repeat_90d, t.customers_90d)
    const retention = pct(t.retained, t.customers_prev)
    const cancelRate = pct(t.cancelled, t.orders + t.cancelled)
    const onlineShare = pct(t.online_orders, t.orders)
    const returningShare = pct(t.returning_customers, t.customers)
    const stores = data.stores.map((s) => ({ ...s, orders: n(s.orders), orders_prev: n(s.orders_prev), gmv: n(s.gmv), customers: n(s.customers), customers_90d: n(s.customers_90d), repeat_90d: n(s.repeat_90d) }))
    const cooling = stores.filter((s) => s.orders_prev >= 5 && s.orders <= s.orders_prev * 0.5)
    const stopped = stores.filter((s) => (daysSince(s.last_order_at) ?? 0) >= 7).sort((a, b) => (daysSince(a.last_order_at) ?? 0) - (daysSince(b.last_order_at) ?? 0))

    // Parecer automático: o que fazer com cada número.
    const tips: string[] = []
    if (repeat90 != null && repeat90 < 25) tips.push(`Só ${fmtPct(repeat90)} dos fregueses voltaram a pedir em 90 dias. Incentive as lojas a ligar o programa de fidelidade e o cupom de volta (Completo): é o que mais traz recompra.`)
    else if (repeat90 != null) tips.push(`${fmtPct(repeat90)} dos fregueses pedem de novo em 90 dias: bom sinal. Use esses casos como prova social na venda do Completo.`)
    if (retention != null && retention < 30) tips.push(`A retenção de fregueses de um período para o outro está em ${fmtPct(retention)}. Lembretes por push e promoções do dia ajudam a puxar quem sumiu.`)
    if (cancelRate != null && cancelRate > 8) tips.push(`${fmtPct(cancelRate)} dos pedidos foram cancelados. Vale olhar quais lojas concentram os cancelamentos (horário de funcionamento, produto esgotado).`)
    if (onlineShare != null && onlineShare < 50) tips.push(`Só ${fmtPct(onlineShare)} dos pedidos vêm do cardápio online; o resto é balcão/telefone. Divulgar o link no Instagram e no WhatsApp das lojas é ganho rápido.`)
    if (cooling.length) tips.push(`${cooling.length} ${cooling.length === 1 ? 'loja caiu' : 'lojas caíram'} pela metade ou mais em pedidos. Um contato agora evita cancelamento da assinatura.`)
    if (stopped.length) tips.push(`${stopped.length} ${stopped.length === 1 ? 'loja está' : 'lojas estão'} há 7 dias ou mais sem pedido.`)

    return { t, ticket, perStoreDay, repeat90, retention, cancelRate, onlineShare, returningShare, stores, cooling, stopped, tips }
  }, [data])

  const list = !calc ? [] : view === 'top' ? calc.stores.slice(0, 15) : view === 'esfriando' ? calc.cooling : calc.stopped.slice(0, 30)
  const maxWeek = data ? Math.max(1, ...data.weekly.map((w) => n(w.orders))) : 1
  const totalPay = data ? data.payments.reduce((a, p) => a + n(p.n), 0) : 0

  return (
    <section className="card space-y-5" aria-labelledby="mk-title">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 id="mk-title" className="text-lg font-semibold text-gray-900">Como os cardápios estão vendendo</h2>
          <p className="text-sm text-gray-500">Pedidos, faturamento e fregueses de todas as lojas. Freguês = telefone em uma loja.</p>
        </div>
        <div className="segmented w-auto" role="radiogroup" aria-label="Período">
          {[7, 30, 90].map((d) => (
            <button key={d} type="button" role="radio" aria-checked={days === d} onClick={() => setDays(d)}>{d} dias</button>
          ))}
        </div>
      </div>

      {loading && !data ? (
        <div className="flex justify-center py-10"><Loader2 className="animate-spin text-primary-500" /></div>
      ) : error ? (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{error}</p>
      ) : calc && data ? (
        <div className={`space-y-5 transition-opacity ${loading ? 'opacity-60' : ''}`}>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Tile icon={<ShoppingBag size={13} />} label="Pedidos" value={calc.t.orders.toLocaleString('pt-BR')} sub={<Delta value={change(calc.t.orders, calc.t.orders_prev)} />}
              hint={`${calc.perStoreDay ?? 0} por loja ativa por dia · ${calc.t.active_stores} lojas com pedido.`} />
            <Tile icon={<Receipt size={13} />} label="Vendido pelas lojas" value={formatBRL(calc.t.gmv)} sub={<Delta value={change(calc.t.gmv, calc.t.gmv_prev)} />}
              hint={`Ticket médio ${calc.ticket != null ? formatBRL(calc.ticket) : '—'}. Sem pedidos cancelados.`} />
            <Tile icon={<Repeat size={13} />} label="Recompra em 90 dias" value={fmtPct(calc.repeat90)}
              sub={<span className="text-xs text-gray-500">{calc.t.repeat_90d} de {calc.t.customers_90d} fregueses</span>}
              hint="Fregueses que pediram 2 vezes ou mais na mesma loja nos últimos 90 dias." />
            <Tile icon={<Users size={13} />} label="Retenção de fregueses" value={fmtPct(calc.retention)}
              sub={<span className="text-xs text-gray-500">{calc.t.retained} de {calc.t.customers_prev} voltaram</span>}
              hint={`Quem pediu nos ${data.days} dias anteriores e pediu de novo agora.`} />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            {[
              ['Fregueses atendidos', calc.t.customers.toLocaleString('pt-BR'), `${fmtPct(calc.returningShare)} já tinham comprado antes`],
              ['Novos fregueses', Math.max(0, calc.t.customers - calc.t.returning_customers).toLocaleString('pt-BR'), 'primeiro pedido na loja'],
              ['Pedidos pelo cardápio', fmtPct(calc.onlineShare), 'o resto é balcão, mesa ou telefone'],
              ['Cancelamentos', fmtPct(calc.cancelRate), `${calc.t.cancelled} pedidos`],
            ].map(([label, value, hint]) => (
              <div key={label} className="rounded-xl bg-gray-50 px-3 py-2.5">
                <p className="text-xs text-gray-500">{label}</p>
                <p className="font-bold tabular-nums text-gray-900">{value}</p>
                <p className="text-[11px] text-gray-500">{hint}</p>
              </div>
            ))}
          </div>

          <div className="grid lg:grid-cols-3 gap-5">
            <figure className="lg:col-span-2">
              <figcaption className="mb-2 flex items-baseline justify-between text-sm">
                <span className="font-semibold text-gray-900">Pedidos por semana</span>
                <span className="text-xs text-gray-500 tabular-nums">
                  {hover != null ? `Semana de ${new Date(data.weekly[hover].week + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}: ${n(data.weekly[hover].orders)} pedidos · ${formatBRL(n(data.weekly[hover].gmv))} · ${n(data.weekly[hover].customers)} fregueses` : 'últimas 12 semanas'}
                </span>
              </figcaption>
              <div className="flex h-36 items-end gap-[2px] border-b border-gray-200" onMouseLeave={() => setHover(null)}>
                {data.weekly.map((w, i) => (
                  <button
                    key={w.week}
                    type="button"
                    className="group flex h-full flex-1 items-end focus:outline-none"
                    onMouseEnter={() => setHover(i)}
                    onFocus={() => setHover(i)}
                    onBlur={() => setHover(null)}
                    aria-label={`Semana de ${w.week}: ${n(w.orders)} pedidos`}
                  >
                    <span
                      className={`block w-full rounded-t-[4px] transition-colors ${hover === i ? 'bg-primary-700' : i === data.weekly.length - 1 ? 'bg-primary-300' : 'bg-primary-500'}`}
                      style={{ height: `${Math.max(n(w.orders) ? 4 : 0, (n(w.orders) / maxWeek) * 100)}%` }}
                    />
                  </button>
                ))}
              </div>
              <div className="mt-1 flex justify-between text-[11px] text-gray-400">
                <span>{new Date(data.weekly[0].week + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</span>
                <span>semana atual (parcial)</span>
              </div>
              <table className="sr-only">
                <caption>Pedidos por semana</caption>
                <thead><tr><th>Semana</th><th>Pedidos</th><th>Vendido</th><th>Fregueses</th></tr></thead>
                <tbody>{data.weekly.map((w) => <tr key={w.week}><td>{w.week}</td><td>{n(w.orders)}</td><td>{formatBRL(n(w.gmv))}</td><td>{n(w.customers)}</td></tr>)}</tbody>
              </table>
            </figure>

            <div>
              <p className="mb-2 text-sm font-semibold text-gray-900">Como os fregueses pagam</p>
              <ul className="space-y-2">
                {data.payments.slice(0, 6).map((p) => {
                  const share = totalPay ? (n(p.n) / totalPay) * 100 : 0
                  return (
                    <li key={p.method}>
                      <div className="flex justify-between text-xs"><span className="text-gray-700">{PAY_LABEL[p.method] || p.method}</span><span className="tabular-nums text-gray-500">{Math.round(share)}% · {n(p.n)}</span></div>
                      <div className="mt-0.5 h-2 rounded-full bg-gray-100"><div className="h-2 rounded-full bg-primary-500" style={{ width: `${share}%` }} /></div>
                    </li>
                  )
                })}
                {!data.payments.length && <li className="text-sm text-gray-400">Sem pedidos no período.</li>}
              </ul>
            </div>
          </div>

          {calc.tips.length > 0 && (
            <div className="rounded-2xl border border-primary-100 bg-primary-50/60 p-4">
              <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-primary-900"><Lightbulb size={15} /> Parecer</p>
              <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700">{calc.tips.map((t) => <li key={t}>{t}</li>)}</ul>
            </div>
          )}

          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-gray-900">Lojas</p>
              <div className="segmented w-auto" role="radiogroup" aria-label="Lista de lojas">
                {([['top', 'Mais pedidos'], ['esfriando', `Esfriando (${calc.cooling.length})`], ['paradas', `Sem pedido 7d+ (${calc.stopped.length})`]] as const).map(([v, label]) => (
                  <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)}>{label}</button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200 text-left text-xs text-gray-500">
                    <th className="pb-2 pr-3 font-medium">Loja</th>
                    <th className="pb-2 pr-3 font-medium text-right">Pedidos</th>
                    <th className="pb-2 pr-3 font-medium text-right">Variação</th>
                    <th className="pb-2 pr-3 font-medium text-right">Vendido</th>
                    <th className="pb-2 pr-3 font-medium text-right">Fregueses</th>
                    <th className="pb-2 pr-3 font-medium text-right">Recompra 90d</th>
                    <th className="pb-2 font-medium text-right">Último pedido</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((s) => {
                    const ch = change(s.orders, s.orders_prev)
                    const ago = daysSince(s.last_order_at)
                    return (
                      <tr key={s.id} className="border-b border-gray-100 last:border-0">
                        <td className="py-2 pr-3">
                          <Link href={`/loja/${s.slug}`} target="_blank" className="inline-flex items-center gap-1 text-gray-900 hover:text-primary-600">
                            {s.name} <ExternalLink size={11} className="text-gray-400" />
                          </Link>
                          {s.plan_tier === 'completo' && <span className="ml-1.5 badge bg-primary-100 text-primary-700">Completo</span>}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums">{s.orders}</td>
                        <td className={`py-2 pr-3 text-right tabular-nums text-xs ${ch == null ? 'text-gray-400' : ch < 0 ? 'text-red-600' : 'text-green-700'}`}>{ch == null ? 'nova' : `${ch > 0 ? '+' : ''}${ch.toLocaleString('pt-BR')}%`}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{formatBRL(s.gmv)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{s.customers}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{fmtPct(pct(s.repeat_90d, s.customers_90d))}</td>
                        <td className="py-2 text-right text-xs text-gray-500">{ago == null ? '—' : ago === 0 ? 'hoje' : `há ${ago} ${ago === 1 ? 'dia' : 'dias'}`}</td>
                      </tr>
                    )
                  })}
                  {!list.length && (
                    <tr><td colSpan={7} className="py-6 text-center text-gray-400">
                      {view === 'esfriando' ? <span className="inline-flex items-center gap-1.5"><Snowflake size={14} /> Nenhuma loja esfriando. Ótimo.</span> : 'Nada por aqui.'}
                    </td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}
