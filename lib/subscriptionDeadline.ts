// Vencimento com carência (migration 063), espelhado do banco para o admin,
// a faixa do painel e os lembretes do cron. Quem decide o bloqueio de
// verdade é sempre o banco (establishment_is_blocked).
//
// Regra: o prazo vale até o fim do dia do vencimento no horário da loja;
// depois vêm 3 dias de carência e o bloqueio só começa às 10h do dia
// seguinte. Cadastro sem teste grátis (campanha que cobra desde o início)
// não tem carência.

export const DEFAULT_TZ = 'America/Sao_Paulo'

/** Data local (AAAA-MM-DD) de um instante no fuso dado. */
export function localDateOf(instant: Date, timeZone = DEFAULT_TZ): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant)
}

/** Diferença (ms) entre o horário local do fuso e o UTC naquele instante. */
function offsetMs(instant: Date, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
  )
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second))
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000
}

/** Instante UTC de "data local às HH:MM" no fuso dado. */
export function zonedTime(date: string, hour: number, minute: number, timeZone = DEFAULT_TZ): Date {
  const [y, m, d] = date.split('-').map(Number)
  const guess = Date.UTC(y, m - 1, d, hour, minute)
  return new Date(guess - offsetMs(new Date(guess), timeZone))
}

export function addDaysToDate(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

export interface DeadlineState {
  billingEnabled: boolean
  status: string | null
  trialEndsAt: string | null
  currentPeriodEnd: string | null
  createdAt?: string | null
  timezone?: string | null
}

/** Vencimento (fim do prazo pago/teste) e o momento do bloqueio; null = nunca bloqueia. */
export function subscriptionDeadline(s: DeadlineState): { dueAt: Date; blocksAt: Date; hasGrace: boolean } | null {
  if (!s.billingEnabled || s.status === 'exempt') return null
  const end = s.status === 'active' ? s.currentPeriodEnd : s.trialEndsAt
  if (!end) return null
  const dueAt = new Date(end)
  const tz = s.timezone || DEFAULT_TZ
  if (s.status !== 'active' && s.createdAt && dueAt.getTime() - new Date(s.createdAt).getTime() < 86_400_000) {
    return { dueAt, blocksAt: dueAt, hasGrace: false }
  }
  return { dueAt, blocksAt: zonedTime(addDaysToDate(localDateOf(dueAt, tz), 4), 10, 0, tz), hasGrace: true }
}

/** O admin escolhe só a data: vale até 23h59 desse dia no horário de Brasília. */
export function endOfDayInBrazil(date: string): string {
  return new Date(zonedTime(addDaysToDate(date, 1), 0, 0, DEFAULT_TZ).getTime() - 1000).toISOString()
}

// ---------- Faixa do painel e lembretes ----------

export interface StatusRow {
  blocked?: boolean | null
  status?: string | null
  billing_enabled?: boolean | null
  due_at?: string | null
  blocks_at?: string | null
  in_grace?: boolean | null
  timezone?: string | null
  auto_renew?: boolean | null
}

export type NoticeLevel = 'aviso' | 'hoje' | 'carencia'

export interface SubscriptionNotice {
  level: NoticeLevel
  /** Dias até o vencimento (0 = hoje); na carência, dias até o bloqueio. */
  days: number
  text: string
  /** Para os lembretes: um por tipo por dia. */
  kind: 'd7' | 'd3' | 'd1' | 'd0' | 'carencia'
}

const fmtDay = (d: Date, tz: string) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: tz })

export function subscriptionNotice(row: StatusRow | null | undefined, now = new Date()): SubscriptionNotice | null {
  if (!row || !row.billing_enabled || row.blocked || !row.due_at || !row.blocks_at) return null
  if (row.status !== 'trial' && row.status !== 'active') return null
  if (row.auto_renew) return null
  const tz = row.timezone || DEFAULT_TZ
  const due = new Date(row.due_at)
  const blocks = new Date(row.blocks_at)
  const what = row.status === 'trial' ? 'Seu teste grátis' : 'Sua mensalidade'
  const today = localDateOf(now, tz)
  const dueDay = localDateOf(due, tz)

  if (row.in_grace) {
    const days = Math.max(0, Math.round((Date.parse(localDateOf(blocks, tz)) - Date.parse(today)) / 86_400_000))
    return {
      level: 'carencia', days, kind: 'carencia',
      text: `${what} venceu em ${fmtDay(due, tz)}. A loja continua recebendo pedidos até ${fmtDay(blocks, tz)} às 10h. Pague agora para não parar.`,
    }
  }
  const days = Math.round((Date.parse(dueDay) - Date.parse(today)) / 86_400_000)
  if (days < 0 || days > 7) return null
  if (days === 0) return { level: 'hoje', days, kind: 'd0', text: `${what} vence hoje (${fmtDay(due, tz)}). Pague para a loja continuar recebendo pedidos sem interrupção.` }
  const when = days === 1 ? 'vence amanhã' : `vence em ${days} dias`
  return {
    level: 'aviso', days, kind: days === 1 ? 'd1' : days <= 3 ? 'd3' : 'd7',
    text: `${what} ${when} (${fmtDay(due, tz)}). ${row.status === 'trial' ? 'Assine' : 'Pague'} para a loja continuar recebendo pedidos sem interrupção.`,
  }
}
