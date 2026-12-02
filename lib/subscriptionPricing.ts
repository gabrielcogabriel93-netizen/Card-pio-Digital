// Preço da mensalidade no Pix (migration 067): mensal ou anual (12 meses
// pelo preço de 10). O desconto da campanha de cadastro vale só no
// primeiro pagamento mensal; não acumula com o anual.
import { ANNUAL_MONTHS_PAID } from './plans'

export interface PixPriceInput {
  monthly: number
  months: 1 | 12
  campaign?: { percent: number; months: number } | null
  firstPayment: boolean
}

export interface PixPrice {
  amount: number
  full: number
  discount: number
  reason: 'anual' | 'campanha' | null
}

const r2 = (n: number) => Math.round(n * 100) / 100

export function pixPrice({ monthly, months, campaign, firstPayment }: PixPriceInput): PixPrice {
  if (months === 12) {
    const full = r2(monthly * 12)
    const amount = r2(monthly * ANNUAL_MONTHS_PAID)
    return { amount, full, discount: r2(full - amount), reason: 'anual' }
  }
  const full = r2(monthly)
  if (firstPayment && campaign && campaign.percent > 0 && campaign.months > 0) {
    const amount = r2(monthly * (1 - campaign.percent / 100))
    return { amount, full, discount: r2(full - amount), reason: 'campanha' }
  }
  return { amount: full, full, discount: 0, reason: null }
}

/** Economia do anual em meses ("2 meses grátis"). */
export const ANNUAL_FREE_MONTHS = 12 - ANNUAL_MONTHS_PAID
