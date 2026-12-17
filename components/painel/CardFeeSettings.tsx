'use client'

import { CreditCard } from 'lucide-react'
import { cardFeeRuleText, type CardFeeMode } from '@/lib/cardFee'
import { formatBRL } from '@/lib/money'

export interface CardFeeForm {
  card_fee_mode: CardFeeMode
  card_fee_value: string
  card_fee_credit: boolean
  card_fee_debit: boolean
}

export const EMPTY_CARD_FEE: CardFeeForm = { card_fee_mode: 'off', card_fee_value: '', card_fee_credit: true, card_fee_debit: true }

export function cardFeeFormFrom(data: any): CardFeeForm {
  return {
    card_fee_mode: data?.card_fee_mode === 'fixed' || data?.card_fee_mode === 'percent' ? data.card_fee_mode : 'off',
    card_fee_value: Number(data?.card_fee_value) > 0 ? String(data.card_fee_value).replace('.', ',') : '',
    card_fee_credit: data?.card_fee_credit ?? true,
    card_fee_debit: data?.card_fee_debit ?? true,
  }
}

export function parseCardFeeValue(v: string): number {
  return Math.max(0, parseFloat(String(v || '').replace(',', '.')) || 0)
}

/** Confere o formulário; devolve a mensagem de erro ou null. */
export function cardFeeFormError(f: CardFeeForm): string | null {
  if (f.card_fee_mode === 'off') return null
  const v = parseCardFeeValue(f.card_fee_value)
  if (v <= 0) return 'Informe o valor do acréscimo no cartão, ou escolha "Sem acréscimo".'
  if (f.card_fee_mode === 'percent' && v > 30) return 'O acréscimo no cartão pode ser de no máximo 30%.'
  if (f.card_fee_mode === 'fixed' && v > 1000) return 'Acréscimo no cartão alto demais.'
  if (!f.card_fee_credit && !f.card_fee_debit) return 'Marque crédito, débito ou os dois para o acréscimo no cartão.'
  return null
}

export function cardFeeUpdate(f: CardFeeForm) {
  return {
    card_fee_mode: f.card_fee_mode,
    card_fee_value: f.card_fee_mode === 'off' ? 0 : parseCardFeeValue(f.card_fee_value),
    card_fee_credit: f.card_fee_credit,
    card_fee_debit: f.card_fee_debit,
  }
}

const MODES: { value: CardFeeMode; label: string }[] = [
  { value: 'off', label: 'Sem acréscimo' },
  { value: 'fixed', label: 'Valor (R$)' },
  { value: 'percent', label: 'Porcentagem' },
]

export default function CardFeeSettings({ value, onChange }: { value: CardFeeForm; onChange: (v: CardFeeForm) => void }) {
  const set = (patch: Partial<CardFeeForm>) => onChange({ ...value, ...patch })
  const rule = { ...value, card_fee_value: parseCardFeeValue(value.card_fee_value) }
  const text = cardFeeRuleText(rule)
  const example = value.card_fee_mode === 'percent'
    ? 20 + Math.round(20 * parseCardFeeValue(value.card_fee_value)) / 100
    : 20 + parseCardFeeValue(value.card_fee_value)

  return (
    <div className="card">
      <div className="flex items-center gap-2 mb-1">
        <CreditCard size={20} className="text-gray-400" />
        <h2 className="text-lg font-semibold text-gray-900">Acréscimo no cartão</h2>
      </div>
      <p className="text-sm text-gray-500 mb-4">
        Cobre a mais quando o cliente paga no crédito ou no débito. Vale para todos os produtos; se quiser um valor
        diferente em algum, ajuste no cadastro do produto. Pix e dinheiro continuam pelo preço normal.
      </p>

      <div className="segmented mb-4" role="radiogroup" aria-label="Tipo de acréscimo no cartão">
        {MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            role="radio"
            aria-checked={value.card_fee_mode === m.value}
            onClick={() => set({ card_fee_mode: m.value })}
          >
            <span>{m.label}</span>
          </button>
        ))}
      </div>

      {value.card_fee_mode !== 'off' && (
        <div className="space-y-4">
          <div>
            <label htmlFor="card-fee-value" className="field-label">
              {value.card_fee_mode === 'fixed' ? 'Quanto a mais por item (R$)' : 'Quanto a mais por item (%)'}
            </label>
            <div className="relative max-w-[180px]">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-500">
                {value.card_fee_mode === 'fixed' ? 'R$' : '%'}
              </span>
              <input
                id="card-fee-value"
                inputMode="decimal"
                className="input-field pl-10"
                value={value.card_fee_value}
                onChange={(e) => set({ card_fee_value: e.target.value.replace(/[^\d,.]/g, '') })}
                placeholder={value.card_fee_mode === 'fixed' ? '1,00' : '3'}
              />
            </div>
            <p className="field-hint">
              Cobrado em cada unidade: 2 lanches no cartão = 2 acréscimos.
              {parseCardFeeValue(value.card_fee_value) > 0 && <> Ex.: um item de {formatBRL(20)} sai por {formatBRL(example)} no cartão.</>}
            </p>
          </div>

          <fieldset>
            <legend className="field-label">Vale para</legend>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-sm text-gray-800">
                <input type="checkbox" className="rounded border-gray-300 text-primary-600" checked={value.card_fee_credit} onChange={(e) => set({ card_fee_credit: e.target.checked })} />
                Crédito
              </label>
              <label className="flex items-center gap-2 text-sm text-gray-800">
                <input type="checkbox" className="rounded border-gray-300 text-primary-600" checked={value.card_fee_debit} onChange={(e) => set({ card_fee_debit: e.target.checked })} />
                Débito
              </label>
            </div>
          </fieldset>

          {text && (
            <p className="text-sm rounded-xl bg-primary-50 text-primary-800 px-3 py-2">
              O cliente vê no cardápio, ao escolher o cartão: <strong>{text}</strong>. O valor aparece separado no pedido e na comanda.
            </p>
          )}
        </div>
      )}
      <p className="text-xs text-gray-500 mt-4">
        Pagamento dividido no Balcão não recebe o acréscimo automático. A lei permite preço diferente por forma de pagamento desde que o cliente seja avisado; o cardápio avisa sozinho.
      </p>
    </div>
  )
}
