'use client'

// Caixa do dia (migration 065): abrir com fundo de troco, sangria e
// suprimento, resumo ao vivo por forma de pagamento e fechamento com o
// valor contado e a diferença. Comprovante para a térmica e para o WhatsApp.
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { logError } from '@/lib/logger'
import { formatBRL } from '@/lib/money'
import { toWhatsAppNumber } from '@/lib/phone'
import { COUNTED_METHODS, METHOD_LABEL, closingText, differences, expectedFor, salesTotal, type CashSummary, type CountedMethod } from '@/lib/cashReport'
import { receiptPrintStyle, type PaperWidth } from '@/lib/receipt'
import { toast } from '@/components/Feedback'
import { ArrowDownCircle, ArrowUpCircle, Calculator, CheckCircle2, Loader2, MessageCircle, Printer, Wallet } from 'lucide-react'

interface Session { id: string; opened_at: string; closed_at: string | null; opening_amount: number; expected: CashSummary | null; counted: Record<string, number> | null; difference: number | null; notes: string | null }
interface Movement { id: string; kind: 'sangria' | 'suprimento'; amount: number; reason: string | null; created_at: string }

const PAPER_KEY = 'painel:paper-width'
// "1.250,50", "100,5" e "100.50" viram número; ponto só é separador de milhar quando há vírgula.
const parse = (v: string) => {
  const t = String(v).trim().replace(/[^\d.,-]/g, '')
  const x = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t)
  return t && Number.isFinite(x) ? x : NaN
}
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })

export default function CaixaPage() {
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [store, setStore] = useState<{ id: string; name: string; whatsapp: string | null } | null>(null)
  const [open, setOpen] = useState<Session | null>(null)
  const [summary, setSummary] = useState<CashSummary | null>(null)
  const [movements, setMovements] = useState<Movement[]>([])
  const [history, setHistory] = useState<Session[]>([])
  const [opening, setOpening] = useState('')
  const [busy, setBusy] = useState(false)
  const [move, setMove] = useState<{ kind: 'sangria' | 'suprimento'; amount: string; reason: string } | null>(null)
  const [closing, setClosing] = useState<Record<CountedMethod, string> | null>(null)
  const [notes, setNotes] = useState('')
  const [closed, setClosed] = useState<Session | null>(null)
  const [paper, setPaper] = useState<PaperWidth>(80)
  const [printText, setPrintText] = useState<string | null>(null)

  const load = useCallback(async () => {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    const { data: est } = await supabase.from('establishments').select('id, name, whatsapp_number').eq('owner_id', user.id).maybeSingle()
    if (!est) return setLoading(false)
    setStore({ id: est.id, name: est.name, whatsapp: est.whatsapp_number })
    const { data: sessions, error } = await supabase.from('cash_sessions').select('*').eq('establishment_id', est.id).order('opened_at', { ascending: false }).limit(15)
    if (error) {
      if (/cash_sessions/.test(error.message)) setPending(true)
      return setLoading(false)
    }
    const cur = (sessions as Session[]).find((s) => !s.closed_at) || null
    setOpen(cur)
    setHistory((sessions as Session[]).filter((s) => s.closed_at))
    if (cur) {
      const [{ data: sum }, { data: mv }] = await Promise.all([
        supabase.rpc('cash_session_summary', { p_session_id: cur.id }),
        supabase.from('cash_movements').select('*').eq('session_id', cur.id).order('created_at', { ascending: false }),
      ])
      setSummary(sum as CashSummary)
      setMovements((mv as Movement[]) || [])
    } else {
      setSummary(null)
      setMovements([])
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    try { const p = Number(localStorage.getItem(PAPER_KEY)); if (p === 58 || p === 80) setPaper(p) } catch {}
    load().catch((err) => { logError('painel:caixa', 'erro ao carregar', err); setLoading(false) })
  }, [load])
  // Resumo ao vivo enquanto o caixa está aberto.
  useEffect(() => {
    if (!open) return
    const t = setInterval(() => { load().catch(() => {}) }, 30000)
    return () => clearInterval(t)
  }, [open, load])

  useEffect(() => {
    if (!printText) return
    const t = setTimeout(() => { window.print(); setPrintText(null) }, 80)
    return () => clearTimeout(t)
  }, [printText])

  const openCash = async () => {
    const v = opening.trim() ? parse(opening) : 0
    if (!Number.isFinite(v) || v < 0) return toast.error('Digite o fundo de troco, por exemplo 100,00.')
    setBusy(true)
    const { error } = await createClient().rpc('open_cash_session', { p_opening: v })
    setBusy(false)
    if (error) return toast.error(error.message)
    toast.success('Caixa aberto')
    setOpening('')
    setClosed(null)
    load()
  }

  const saveMove = async () => {
    if (!move) return
    const v = parse(move.amount)
    if (!Number.isFinite(v) || v <= 0) return toast.error('Digite o valor.')
    setBusy(true)
    const { error } = await createClient().rpc('add_cash_movement', { p_kind: move.kind, p_amount: v, p_reason: move.reason })
    setBusy(false)
    if (error) return toast.error(error.message)
    toast.success(move.kind === 'sangria' ? 'Sangria registrada' : 'Suprimento registrado')
    setMove(null)
    load()
  }

  const countedValues = (): Partial<Record<CountedMethod, number>> => {
    const out: Partial<Record<CountedMethod, number>> = {}
    if (!closing) return out
    for (const m of COUNTED_METHODS) if (closing[m].trim()) { const v = parse(closing[m]); if (Number.isFinite(v)) out[m] = v }
    return out
  }

  const closeCash = async () => {
    if (!open || !closing) return
    const counted = countedValues()
    if (counted.dinheiro === undefined) return toast.error('Conte o dinheiro da gaveta e digite o valor.')
    setBusy(true)
    const { data, error } = await createClient().rpc('close_cash_session', { p_session_id: open.id, p_counted: counted, p_notes: notes })
    setBusy(false)
    if (error) return toast.error(error.message)
    toast.success('Caixa fechado')
    setClosed(data as Session)
    setClosing(null)
    setNotes('')
    load()
  }

  const shareText = (s: Session) => closingText(store?.name || '', s.expected!, (s.counted as Partial<Record<CountedMethod, number>>) || null, 40)

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="animate-spin text-primary-500" /></div>
  if (pending) return <div className="space-y-4"><h1 className="page-title">Caixa</h1><p className="card text-sm text-amber-800 bg-amber-50">O caixa ainda não foi ativado no banco da plataforma (migration 065).</p></div>

  const diff = summary && closing ? differences(summary, countedValues()) : null

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="page-title">Caixa</h1>
        <p className="text-gray-600 mt-1">Abra o caixa com o fundo de troco, registre sangrias e reforços e feche no fim do dia conferindo dinheiro, Pix e cartões.</p>
      </div>

      {closed && closed.expected && (
        <section className="card border-green-200 bg-green-50 space-y-3" role="status">
          <p className="font-semibold text-green-900 flex items-center gap-2"><CheckCircle2 size={18} /> Caixa fechado às {hhmm(closed.closed_at!)}. Diferença: {formatBRL(Number(closed.difference || 0))}</p>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setPrintText(closingText(store?.name || '', closed.expected!, closed.counted as never, paper === 58 ? 32 : 48))} className="btn-secondary text-sm"><Printer size={15} /> Imprimir comprovante</button>
            {store?.whatsapp && (
              <a href={`https://wa.me/${toWhatsAppNumber(store.whatsapp)}?text=${encodeURIComponent(shareText(closed))}`} target="_blank" rel="noopener noreferrer" className="btn-secondary text-sm"><MessageCircle size={15} /> Enviar resumo para o meu WhatsApp</a>
            )}
          </div>
        </section>
      )}

      {!open ? (
        <section className="card space-y-3">
          <h2 className="font-semibold text-gray-900 flex items-center gap-2"><Wallet size={18} /> Abrir caixa</h2>
          <label htmlFor="cash-opening" className="text-sm text-gray-700">Fundo de troco (dinheiro que já está na gaveta)</label>
          <div className="flex gap-2">
            <input id="cash-opening" className="input-field max-w-[12rem]" inputMode="decimal" placeholder="Ex.: 100,00" value={opening} onChange={(e) => setOpening(e.target.value)} />
            <button onClick={openCash} disabled={busy} className="btn-primary">{busy ? <Loader2 size={16} className="animate-spin" /> : null} Abrir caixa</button>
          </div>
          <p className="text-xs text-gray-500">Os pedidos aceitos e as vendas do Balcão entram sozinhos no caixa aberto, cada um na sua forma de pagamento.</p>
        </section>
      ) : summary && (
        <>
          <section className="card space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold text-gray-900">Caixa aberto desde {hhmm(open.opened_at)}</h2>
                <p className="text-sm text-gray-600">{summary.orders} pedido(s) · {formatBRL(salesTotal(summary))} vendidos · fundo {formatBRL(Number(summary.opening))}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => setMove({ kind: 'sangria', amount: '', reason: '' })} className="btn-secondary text-sm"><ArrowUpCircle size={15} /> Sangria</button>
                <button onClick={() => setMove({ kind: 'suprimento', amount: '', reason: '' })} className="btn-secondary text-sm"><ArrowDownCircle size={15} /> Suprimento</button>
                <button onClick={() => { setClosing({ dinheiro: '', pix: '', cartao_credito: '', cartao_debito: '', outro: '' }); setClosed(null) }} className="btn-primary text-sm"><Calculator size={15} /> Fechar caixa</button>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="rounded-xl bg-green-50 p-3 col-span-2 sm:col-span-1">
                <p className="text-xs text-green-800">Dinheiro esperado na gaveta</p>
                <p className="text-2xl font-bold text-green-900 tabular-nums">{formatBRL(Number(summary.cash_expected))}</p>
                <p className="text-[11px] text-green-800">fundo + vendas{summary.suprimento ? ' + suprimentos' : ''}{summary.sangria ? ' − sangrias' : ''}{summary.courier_cash ? ' − motoboys' : ''}</p>
              </div>
              {Object.entries(summary.by_method).filter(([m]) => m !== 'dinheiro').sort((a, b) => Number(b[1]) - Number(a[1])).map(([m, v]) => (
                <div key={m} className={`rounded-xl p-3 ${m === 'nao_informado' ? 'bg-amber-50' : 'bg-gray-50'}`}>
                  <p className={`text-xs ${m === 'nao_informado' ? 'text-amber-800' : 'text-gray-600'}`}>{METHOD_LABEL[m] || m}</p>
                  <p className="text-xl font-bold tabular-nums">{formatBRL(Number(v))}</p>
                </div>
              ))}
              <div className="rounded-xl bg-gray-50 p-3">
                <p className="text-xs text-gray-600">Vendas em dinheiro</p>
                <p className="text-xl font-bold tabular-nums">{formatBRL(Number(summary.by_method.dinheiro || 0))}</p>
              </div>
            </div>
            {Number(summary.by_method.nao_informado || 0) > 0 && (
              <p className="text-xs text-amber-800">Há pedidos sem forma de pagamento. Abra o pedido em <Link href="/painel/pedidos" className="underline">Pedidos</Link> e informe como foi pago, para o caixa bater.</p>
            )}
          </section>

          {move && (
            <section className="card space-y-3" role="dialog" aria-label={move.kind === 'sangria' ? 'Sangria' : 'Suprimento'}>
              <h3 className="font-semibold text-gray-900">{move.kind === 'sangria' ? 'Sangria (tirar dinheiro da gaveta)' : 'Suprimento (colocar troco na gaveta)'}</h3>
              <div className="grid sm:grid-cols-2 gap-3">
                <input id="move-amount" className="input-field" inputMode="decimal" placeholder="Valor, ex.: 50,00" value={move.amount} onChange={(e) => setMove({ ...move, amount: e.target.value })} autoFocus />
                <input id="move-reason" className="input-field" placeholder={move.kind === 'sangria' ? 'Motivo, ex.: depósito no banco' : 'Motivo, ex.: troco'} value={move.reason} onChange={(e) => setMove({ ...move, reason: e.target.value })} />
              </div>
              <div className="flex justify-end gap-2"><button onClick={() => setMove(null)} className="btn-secondary">Cancelar</button><button onClick={saveMove} disabled={busy} className="btn-primary">Registrar</button></div>
            </section>
          )}

          {closing && (
            <section className="card space-y-4" role="dialog" aria-label="Fechar caixa">
              <h3 className="font-semibold text-gray-900">Fechar caixa: conte e digite</h3>
              <div className="space-y-2">
                {COUNTED_METHODS.filter((m) => m === 'dinheiro' || expectedFor(summary, m) !== 0).map((m) => {
                  const row = diff?.rows.find((r) => r.method === m)
                  return (
                    <div key={m} className="grid grid-cols-[minmax(0,1fr)_8rem] sm:grid-cols-[minmax(0,1fr)_8rem_7rem] gap-2 items-center">
                      <label htmlFor={`count-${m}`} className="text-sm text-gray-700">{METHOD_LABEL[m]} <span className="text-gray-400">· esperado {formatBRL(expectedFor(summary, m))}</span></label>
                      <input id={`count-${m}`} className="input-field text-sm" inputMode="decimal" placeholder="Contado" value={closing[m]} onChange={(e) => setClosing({ ...closing, [m]: e.target.value })} />
                      <span className={`text-sm tabular-nums text-right ${row?.diff == null ? 'text-gray-400' : row.diff === 0 ? 'text-green-700' : 'text-red-600 font-semibold'}`}>{row?.diff == null ? '-' : `${row.diff > 0 ? '+' : ''}${formatBRL(row.diff)}`}</span>
                    </div>
                  )
                })}
              </div>
              <p className={`text-sm font-semibold ${!diff || diff.total === 0 ? 'text-green-700' : 'text-red-600'}`}>Diferença total: {formatBRL(diff?.total || 0)}</p>
              <input id="close-notes" className="input-field" placeholder="Observação (opcional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
              <div className="flex justify-end gap-2"><button onClick={() => setClosing(null)} className="btn-secondary">Voltar</button><button onClick={closeCash} disabled={busy} className="btn-primary">{busy ? <Loader2 size={16} className="animate-spin" /> : null} Confirmar fechamento</button></div>
            </section>
          )}

          {movements.length > 0 && (
            <section className="card space-y-2">
              <h3 className="font-semibold text-gray-900">Movimentos</h3>
              <ul className="divide-y divide-gray-100 text-sm">
                {movements.map((m) => (
                  <li key={m.id} className="py-2 flex justify-between gap-2"><span>{hhmm(m.created_at)} · {m.kind === 'sangria' ? 'Sangria' : 'Suprimento'}{m.reason ? ` · ${m.reason}` : ''}</span><span className={`tabular-nums ${m.kind === 'sangria' ? 'text-red-600' : 'text-green-700'}`}>{m.kind === 'sangria' ? '−' : '+'}{formatBRL(Number(m.amount))}</span></li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {history.length > 0 && (
        <section className="card space-y-2">
          <h3 className="font-semibold text-gray-900">Caixas anteriores</h3>
          <ul className="divide-y divide-gray-100 text-sm">
            {history.map((s) => (
              <li key={s.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <span>{dayLabel(s.opened_at)} · {hhmm(s.opened_at)}–{hhmm(s.closed_at!)} · {s.expected ? formatBRL(salesTotal(s.expected)) : '-'}</span>
                <span className="flex items-center gap-2">
                  <span className={`tabular-nums ${Number(s.difference || 0) === 0 ? 'text-green-700' : 'text-red-600'}`}>dif. {formatBRL(Number(s.difference || 0))}</span>
                  {s.expected && <button onClick={() => setPrintText(closingText(store?.name || '', s.expected!, s.counted as never, paper === 58 ? 32 : 48))} className="p-1.5 rounded hover:bg-gray-100" title="Imprimir comprovante" aria-label="Imprimir comprovante"><Printer size={15} /></button>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {printText && (
        <div className="print-area hidden print:block" style={receiptPrintStyle(paper).box}>
          <pre style={receiptPrintStyle(paper).text}>{printText}</pre>
        </div>
      )}
    </div>
  )
}
