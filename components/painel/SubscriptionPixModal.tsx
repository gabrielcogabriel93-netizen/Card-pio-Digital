'use client'

// Pix da mensalidade (migration 067): QR Code + copia e cola, e a tela
// confirma sozinha quando o pagamento cai.
import { useEffect, useRef, useState } from 'react'
import { formatBRL } from '@/lib/money'
import { useEscapeKey } from '@/lib/useEscapeKey'
import type { PlanTier } from '@/lib/plans'
import { CheckCircle2, Copy, Loader2, X } from 'lucide-react'

interface PixCharge {
  id: string
  amount: number
  full: number
  discount: number
  reason: 'anual' | 'campanha' | null
  qr_code: string
  qr_code_base64: string
  expires_at: string
  upgrade?: boolean
  days?: number
}

interface Props {
  tier: PlanTier
  months: 1 | 12
  /** Upgrade Essencial -> Completo pagando só a diferença (migration 070). */
  upgrade?: boolean
  onClose: () => void
  onPaid: () => void
}

export function SubscriptionPixModal({ tier, months, upgrade = false, onClose, onPaid }: Props) {
  const [charge, setCharge] = useState<PixCharge | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [paid, setPaid] = useState<{ until: string | null } | null>(null)
  const started = useRef(false)
  useEscapeKey(onClose, true)

  useEffect(() => {
    if (started.current) return
    started.current = true
    fetch('/api/subscription/pix', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(upgrade ? { upgrade: true } : { tier, months }) })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Não foi possível gerar o Pix.')
        setCharge(d)
      })
      .catch((e) => setError(e.message))
  }, [tier, months, upgrade])

  // Confere a cada 5 s enquanto a janela está aberta.
  useEffect(() => {
    if (!charge || paid) return
    const t = setInterval(async () => {
      if (document.visibilityState !== 'visible') return
      const r = await fetch(`/api/subscription/pix?id=${charge.id}`).catch(() => null)
      const d = r && r.ok ? await r.json().catch(() => null) : null
      if (d?.status === 'approved') {
        setPaid({ until: d.period_end || null })
        onPaid()
      } else if (d?.status === 'rejected' || d?.status === 'cancelled') {
        setError('O pagamento não foi concluído. Gere um novo Pix.')
      }
    }, 5000)
    return () => clearInterval(t)
  }, [charge, paid, onPaid])

  const copy = () => {
    if (!charge) return
    navigator.clipboard.writeText(charge.qr_code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2500) }, () => {})
  }

  const planName = tier === 'completo' ? 'Completo' : 'Essencial'

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="pix-title">
      <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative bg-white pb-safe rounded-t-3xl sm:rounded-t-3xl sm:rounded-2xl shadow-xl w-full sm:max-w-sm max-h-[94vh] overflow-y-auto p-6 animate-slide-up sm:animate-fade-in">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            <h2 id="pix-title" className="font-display text-lg font-extrabold text-gray-900">{upgrade ? 'Upgrade para o Completo' : 'Pagar com Pix'}</h2>
            <p className="text-sm text-gray-600">{upgrade ? 'Você paga só a diferença até o vencimento' : <>Plano {planName} · {months === 12 ? '12 meses' : '1 mês'}</>}</p>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-gray-100" aria-label="Fechar"><X size={20} /></button>
        </div>

        {paid ? (
          <div className="text-center py-6">
            <CheckCircle2 size={48} className="mx-auto text-green-600" />
            <p className="font-semibold text-gray-900 mt-3">Pagamento confirmado!</p>
            <p className="text-sm text-gray-600 mt-1">{upgrade ? 'Pronto! O plano Completo já está liberado. A próxima mensalidade sai pelo valor do Completo.' : paid.until ? `Sua assinatura está em dia até ${new Date(paid.until).toLocaleDateString('pt-BR')}.` : 'Sua assinatura está em dia.'}</p>
            <button type="button" onClick={onClose} className="btn-primary w-full mt-5">Pronto</button>
          </div>
        ) : error ? (
          <div className="space-y-3">
            <p className="text-sm text-red-700 bg-red-50 rounded-lg p-3">{error}</p>
            <button type="button" onClick={onClose} className="btn-secondary w-full">Fechar</button>
          </div>
        ) : !charge ? (
          <p className="text-sm text-gray-600 flex items-center gap-2 py-10 justify-center"><Loader2 size={18} className="animate-spin" /> Gerando o Pix…</p>
        ) : (
          <div className="space-y-3">
            <div className="text-center">
              {charge.discount > 0 && <p className="text-sm text-gray-500 line-through">{formatBRL(charge.full)}</p>}
              <p className="text-3xl font-extrabold text-gray-900">{formatBRL(charge.amount)}</p>
              {charge.reason === 'anual' && <p className="text-xs text-green-700 font-semibold">12 meses pelo preço de 10 · economia de {formatBRL(charge.discount)}</p>}
              {charge.reason === 'campanha' && <p className="text-xs text-green-700 font-semibold">Desconto da sua campanha aplicado</p>}
              {charge.upgrade && <p className="text-xs text-green-700 font-semibold">Diferença dos {charge.days} {charge.days === 1 ? 'dia que falta' : 'dias que faltam'} até o vencimento</p>}
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element -- QR em base64 do Mercado Pago */}
            <img src={`data:image/png;base64,${charge.qr_code_base64}`} alt="QR Code do Pix" className="w-56 h-56 mx-auto rounded-lg border border-gray-100" />
            <button type="button" onClick={copy} className="btn-primary w-full"><Copy size={16} /> {copied ? 'Código copiado!' : 'Copiar código Pix (copia e cola)'}</button>
            <ol className="text-xs text-gray-600 space-y-1 list-decimal pl-4">
              <li>Abra o app do seu banco e escolha Pix → Pagar com QR Code ou Copia e Cola.</li>
              <li>Pague o valor acima. O recebedor aparece como Mercado Pago.</li>
              <li>Pode deixar esta tela aberta: ela confirma sozinha em alguns segundos.</li>
            </ol>
            <p className="text-xs text-gray-500 flex items-center gap-1.5 justify-center"><Loader2 size={12} className="animate-spin" /> Aguardando o pagamento…</p>
            <p className="text-[11px] text-gray-400 text-center">Código válido até {new Date(charge.expires_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}.</p>
          </div>
        )}
      </div>
    </div>
  )
}
