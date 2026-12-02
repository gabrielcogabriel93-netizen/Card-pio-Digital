import { describe, it, expect } from 'vitest'
import { closingText, differences, salesTotal, type CashSummary } from './cashReport'

const s: CashSummary = {
  session_id: 'x', opened_at: '2026-12-02T21:00:00Z', closed_at: '2026-12-03T02:00:00Z', opening: 100,
  by_method: { dinheiro: 50, pix: 30, cartao_debito: 40, mercadopago_pix: 25 }, orders: 4, sangria: 20, suprimento: 5, courier_cash: 0, cash_expected: 135,
}

describe('caixa', () => {
  it('total vendido soma todas as formas (inclusive Pix automático)', () => {
    expect(salesTotal(s)).toBe(145)
  })
  it('diferença por forma: dinheiro compara com o esperado na gaveta', () => {
    const d = differences(s, { dinheiro: 135, pix: 30, cartao_debito: 30 })
    expect(d.rows.find((r) => r.method === 'dinheiro')).toMatchObject({ expected: 135, diff: 0 })
    expect(d.rows.find((r) => r.method === 'cartao_debito')).toMatchObject({ expected: 40, diff: -10 })
    expect(d.total).toBe(-10)
  })
  it('comprovante cabe na largura e mostra a conferência', () => {
    const t = closingText('Mega Massa', s, { dinheiro: 135, pix: 30, cartao_debito: 30 }, 32)
    for (const l of t.split('\n')) expect(l.length).toBeLessThanOrEqual(32)
    expect(t).toContain('= Esperado na gaveta')
    expect(t).toMatch(/Diferenca total\s+-R\$ 10,00|Diferenca total\s+R\$ -10,00|Diferenca total\s+-?R?\$? ?-?10,00/)
    expect(t).toContain('Pix automatico (ja na conta)'.slice(0, 18))
  })
})
