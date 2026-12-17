'use client'

// Admin: ativar a assinatura de quem pagou por fora (transferência,
// dinheiro, Pix direto) e encerrar/bloquear quando precisar (migration 070).
import { useState } from 'react'
import { Loader2, X, CheckCircle2, Ban } from 'lucide-react'
import { toast, confirmDialog } from '@/components/Feedback'
import { useEscapeKey } from '@/lib/useEscapeKey'
import { COMPLETO_MONTHLY_PRICE, ANNUAL_MONTHS_PAID } from '@/lib/plans'
import { formatBRL } from '@/lib/money'

export interface ManualSubscriptionTarget {
  id: string
  name: string
  subscriptionStatus: 'trial' | 'active' | 'exempt'
  planTier: 'essencial' | 'completo'
  currentPeriodEnd: string | null
  trialEndsAt: string | null
}

interface Props {
  target: ManualSubscriptionTarget
  essencialPrice: number
  onClose: () => void
  onDone: () => void
}

type Period = '1' | '12' | 'date'

export function ManualSubscriptionModal({ target, essencialPrice, onClose, onDone }: Props) {
  useEscapeKey(onClose, true)
  const [tier, setTier] = useState<'essencial' | 'completo'>(target.planTier)
  const [period, setPeriod] = useState<Period>('1')
  const [until, setUntil] = useState(() => new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10))
  const suggested = (t: 'essencial' | 'completo', p: Period) => {
    const monthly = t === 'completo' ? COMPLETO_MONTHLY_PRICE : essencialPrice
    return p === '12' ? monthly * ANNUAL_MONTHS_PAID : monthly
  }
  const [amount, setAmount] = useState(() => suggested(target.planTier, '1').toFixed(2).replace('.', ','))
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<null | 'activate' | 'end' | 'block'>(null)

  const pick = (t: 'essencial' | 'completo', p: Period) => {
    setTier(t)
    setPeriod(p)
    setAmount(suggested(t, p).toFixed(2).replace('.', ','))
  }

  const call = async (body: Record<string, unknown>) => {
    const res = await fetch(`/api/admin/establishments/${target.id}/override`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || 'Não foi possível salvar.')
  }

  const activate = async () => {
    const value = Number(amount.replace(/\./g, '').replace(',', '.'))
    if (!Number.isFinite(value) || value < 0) return toast('Informe o valor recebido (pode ser 0).')
    if (period === 'date' && !until) return toast('Escolha a data de vencimento.')
    setBusy('activate')
    try {
      await call({
        action: 'activate_manual',
        planTier: tier,
        months: period === '12' ? 12 : 1,
        until: period === 'date' ? until : undefined,
        amount: value,
        note: note.trim() || undefined,
      })
      toast.success(`Assinatura ${tier === 'completo' ? 'Completo' : 'Essencial'} ativada para ${target.name}.`)
      onDone()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusy(null)
    }
  }

  const end = async (blockNow: boolean) => {
    const ok = await confirmDialog(blockNow
      ? `Bloquear ${target.name} AGORA? O cardápio para de receber pedidos e o painel fica bloqueado até um novo pagamento.`
      : `Encerrar a assinatura de ${target.name}? Ela vence hoje e, depois dos 3 dias de carência, bloqueia sozinha se ninguém pagar.`)
    if (!ok) return
    setBusy(blockNow ? 'block' : 'end')
    try {
      await call({ action: 'end_subscription', blockNow })
      toast.success(blockNow ? 'Loja bloqueada.' : 'Assinatura encerrada: vence hoje.')
      onDone()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusy(null)
    }
  }

  const due = target.subscriptionStatus === 'active' ? target.currentPeriodEnd : target.trialEndsAt
  const dueText = due ? new Date(due).toLocaleDateString('pt-BR') : 'sem prazo'

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="manual-sub-title">
      <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative bg-white pb-safe rounded-t-3xl sm:rounded-2xl shadow-xl w-full sm:max-w-md max-h-[92dvh] overflow-y-auto p-6 animate-slide-up sm:animate-fade-in">
        <div className="flex items-start justify-between gap-3 mb-1">
          <div>
            <h2 id="manual-sub-title" className="font-display text-lg font-extrabold text-gray-900">Assinatura manual</h2>
            <p className="text-sm text-gray-600">{target.name} · {target.subscriptionStatus === 'active' ? 'assinante' : target.subscriptionStatus === 'exempt' ? 'isenta' : 'em teste'} até {dueText}</p>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-gray-100" aria-label="Fechar"><X size={20} /></button>
        </div>

        <p className="text-xs text-gray-500 mb-4">Para quem pagou por fora. Fica registrado no histórico da loja, entra nos relatórios de receita e gera a comissão do divulgador, igual a um Pix.</p>

        <p className="text-sm font-medium text-gray-700 mb-1.5">Plano</p>
        <div className="grid grid-cols-2 gap-2 mb-4" role="radiogroup" aria-label="Plano">
          {(['essencial', 'completo'] as const).map((t) => (
            <button key={t} type="button" role="radio" aria-checked={tier === t} onClick={() => pick(t, period)}
              className={`rounded-xl border-2 px-3 py-2 text-left ${tier === t ? 'border-primary-500 bg-primary-50' : 'border-gray-200'}`}>
              <span className="block font-semibold text-gray-900">{t === 'completo' ? 'Completo' : 'Essencial'}</span>
              <span className="text-xs text-gray-500">{formatBRL(t === 'completo' ? COMPLETO_MONTHLY_PRICE : essencialPrice)}/mês</span>
            </button>
          ))}
        </div>

        <p className="text-sm font-medium text-gray-700 mb-1.5">Período pago</p>
        <div className="segmented mb-2" role="radiogroup" aria-label="Período">
          {([['1', '1 mês'], ['12', '12 meses'], ['date', 'Até uma data']] as const).map(([v, label]) => (
            <button key={v} type="button" role="radio" aria-checked={period === v} onClick={() => pick(tier, v)}>{label}</button>
          ))}
        </div>
        {period === 'date' ? (
          <input type="date" className="input-field mb-1" value={until} onChange={(e) => setUntil(e.target.value)} aria-label="Vence em" />
        ) : (
          <p className="text-xs text-gray-500 mb-1">Soma ao vencimento atual se ainda estiver em dia; senão conta a partir de hoje.</p>
        )}

        <div className="grid grid-cols-2 gap-3 mt-3">
          <label className="block">
            <span className="block text-sm font-medium text-gray-700 mb-1">Valor recebido (R$)</span>
            <input className="input-field" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label className="block">
            <span className="block text-sm font-medium text-gray-700 mb-1">Observação</span>
            <input className="input-field" maxLength={120} placeholder="Ex.: Pix direto" value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        </div>
        <p className="text-[11px] text-gray-500 mt-1">Cortesia? Coloque 0: ativa sem contar receita nem comissão.</p>

        <button type="button" onClick={activate} disabled={!!busy} className="btn-primary w-full mt-4">
          {busy === 'activate' ? <Loader2 size={18} className="animate-spin" /> : <><CheckCircle2 size={18} /> Ativar assinatura</>}
        </button>

        {target.subscriptionStatus !== 'exempt' && (
          <div className="mt-5 border-t border-gray-100 pt-4">
            <p className="text-sm font-medium text-gray-700 mb-2">Desativar</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => end(false)} disabled={!!busy} className="btn-secondary text-sm">
                {busy === 'end' ? <Loader2 size={16} className="animate-spin" /> : 'Vencer hoje'}
              </button>
              <button type="button" onClick={() => end(true)} disabled={!!busy} className="btn-secondary text-sm !text-red-600">
                {busy === 'block' ? <Loader2 size={16} className="animate-spin" /> : <><Ban size={16} /> Bloquear agora</>}
              </button>
            </div>
            <p className="text-[11px] text-gray-500 mt-1.5">&quot;Vencer hoje&quot; dá os 3 dias de carência de sempre. &quot;Bloquear agora&quot; corta na hora.</p>
          </div>
        )}
      </div>
    </div>
  )
}
