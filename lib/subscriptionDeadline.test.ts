import { describe, it, expect } from 'vitest'
import { endOfDayInBrazil, subscriptionDeadline, subscriptionNotice, zonedTime } from './subscriptionDeadline'

describe('vencimento com carência', () => {
  it('caso real da Mega Massa: "dia 30/11" gravado à meia-noite UTC vira 29/11 em Brasília; bloqueio só em 03/12 às 10h', () => {
    const d = subscriptionDeadline({ billingEnabled: true, status: 'trial', trialEndsAt: '2026-11-30T00:00:00Z', currentPeriodEnd: null, createdAt: '2026-10-31T12:00:00Z' })!
    expect(d.hasGrace).toBe(true)
    expect(d.blocksAt.toISOString()).toBe('2026-12-03T13:00:00.000Z')
  })

  it('data escolhida no admin vale até 23h59 desse dia em Brasília', () => {
    expect(endOfDayInBrazil('2026-11-30')).toBe('2026-12-01T02:59:59.000Z')
    const d = subscriptionDeadline({ billingEnabled: true, status: 'trial', trialEndsAt: endOfDayInBrazil('2026-11-30'), currentPeriodEnd: null, createdAt: '2026-10-31T12:00:00Z' })!
    expect(d.blocksAt.toISOString()).toBe('2026-12-04T13:00:00.000Z')
  })

  it('cadastro sem teste grátis não tem carência; isenta, sem cobrança ou sem prazo não bloqueiam', () => {
    const d = subscriptionDeadline({ billingEnabled: true, status: 'trial', trialEndsAt: '2026-12-01T15:00:00Z', currentPeriodEnd: null, createdAt: '2026-12-01T15:00:00Z' })!
    expect(d.hasGrace).toBe(false)
    expect(d.blocksAt.toISOString()).toBe('2026-12-01T15:00:00.000Z')
    expect(subscriptionDeadline({ billingEnabled: true, status: 'exempt', trialEndsAt: null, currentPeriodEnd: null })).toBeNull()
    expect(subscriptionDeadline({ billingEnabled: false, status: 'trial', trialEndsAt: '2026-01-01T00:00:00Z', currentPeriodEnd: null })).toBeNull()
  })

  it('assinatura ativa usa o fim do período pago', () => {
    const d = subscriptionDeadline({ billingEnabled: true, status: 'active', trialEndsAt: '2026-01-01T00:00:00Z', currentPeriodEnd: '2026-12-10T15:00:00Z', createdAt: '2026-01-01T00:00:00Z' })!
    expect(d.blocksAt.toISOString()).toBe(zonedTime('2026-12-14', 10, 0).toISOString())
  })
})

describe('faixa de aviso do painel', () => {
  const row = { billing_enabled: true, blocked: false, status: 'active', due_at: '2026-12-10T15:00:00Z', blocks_at: '2026-12-14T13:00:00Z', in_grace: false, timezone: 'America/Sao_Paulo', auto_renew: false }
  it('7, 3 e 1 dia antes, e no dia', () => {
    expect(subscriptionNotice(row, new Date('2026-12-01T12:00:00Z'))).toBeNull()
    expect(subscriptionNotice(row, new Date('2026-12-03T12:00:00Z'))).toMatchObject({ level: 'aviso', days: 7, kind: 'd7' })
    expect(subscriptionNotice(row, new Date('2026-12-08T12:00:00Z'))).toMatchObject({ days: 2, kind: 'd3' })
    expect(subscriptionNotice(row, new Date('2026-12-09T12:00:00Z'))!.text).toMatch(/Sua mensalidade vence amanhã \(10\/12\)/)
    expect(subscriptionNotice(row, new Date('2026-12-10T20:00:00Z'))).toMatchObject({ level: 'hoje', kind: 'd0' })
  })
  it('carência diz até quando a loja vende', () => {
    const n = subscriptionNotice({ ...row, in_grace: true }, new Date('2026-12-12T12:00:00Z'))!
    expect(n.level).toBe('carencia')
    expect(n.days).toBe(2)
    expect(n.text).toBe('Sua mensalidade venceu em 10/12. A loja continua recebendo pedidos até 14/12 às 10h. Pague agora para não parar.')
  })
  it('cartão que renova sozinho, isenta ou já bloqueada: sem faixa', () => {
    const now = new Date('2026-12-09T12:00:00Z')
    expect(subscriptionNotice({ ...row, auto_renew: true }, now)).toBeNull()
    expect(subscriptionNotice({ ...row, status: 'exempt' }, now)).toBeNull()
    expect(subscriptionNotice({ ...row, blocked: true }, now)).toBeNull()
  })
})
