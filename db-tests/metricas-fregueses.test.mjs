// Migration 071: métricas dos fregueses das lojas no Admin.
import { createDb, as } from './harness.mjs'
import assert from 'node:assert/strict'

const OWNER = '00000000-0000-0000-0000-0000000000a1'
const OTHER = '00000000-0000-0000-0000-0000000000b2'
const EST = '10000000-0000-0000-0000-000000000001'
const EST2 = '10000000-0000-0000-0000-000000000002'
const results = []
let passed = 0
async function test(name, fn) {
  try { await fn(); passed++; results.push(`  ok  ${name}`) } catch (e) { results.push(`FALHA ${name}\n      ${e.message}`) }
}

const db = await createDb()
await db.exec(`
  INSERT INTO auth.users VALUES ('${OWNER}', 'dono@x.com'), ('${OTHER}', 'outro@x.com');
  INSERT INTO establishments (id, owner_id, name, slug, whatsapp_number) VALUES
    ('${EST}', '${OWNER}', 'Mega', 'mega', '11999999999'),
    ('${EST2}', '${OTHER}', 'Outra', 'outra', '11888888888');
`)
const admin = async (sql, p) => { await db.exec(`SELECT set_config('request.jwt.claim.role', '', false), set_config('request.jwt.claim.sub', '', false)`); return db.query(sql, p) }
const order = (est, phone, total, daysAgo, status = 'completed', method = 'pix') => admin(
  `INSERT INTO orders (establishment_id, customer_name, customer_phone, items, subtotal, total, status, payment_method, created_at)
   VALUES ($1, 'C', $2, '[]', $3, $3, $4, $5, now() - make_interval(days => $6))`, [est, phone, total, status, method, daysAgo])

// Ana: pediu há 40 dias (período anterior) e 2x agora -> volta, recompra, retida.
await order(EST, '(11) 98888-0001', 50, 40)
await order(EST, '11988880001', 30, 10)
await order(EST, '+55 11 98888-0001', 20, 2, 'completed', 'dinheiro')
// Bia: nova agora. Caio: só no período anterior (não retido). Cancelado não conta.
await order(EST, '11988880002', 40, 5)
await order(EST, '11988880003', 60, 45)
await order(EST, '11988880004', 99, 3, 'cancelled')
// Mesmo telefone em outra loja = outro freguês.
await order(EST2, '11988880001', 25, 1, 'completed', 'credit_card')

const m = async (days = 30) => (await admin(`SELECT admin_marketplace_metrics($1) r`, [days])).rows[0].r

await test('totais do período e comparação com o anterior', async () => {
  const t = (await m()).totals
  assert.equal(Number(t.orders), 4)
  assert.equal(Number(t.orders_prev), 2)
  assert.equal(Number(t.gmv), 115)
  assert.equal(Number(t.cancelled), 1)
  assert.equal(Number(t.active_stores), 2)
})

await test('fregueses: novos x que voltaram, recompra e retenção', async () => {
  const t = (await m()).totals
  assert.equal(Number(t.customers), 3)
  assert.equal(Number(t.returning_customers), 1)
  assert.equal(Number(t.repeat_in_period), 1)
  assert.equal(Number(t.customers_prev), 2)
  assert.equal(Number(t.retained), 1)
  assert.equal(Number(t.customers_90d), 4)
  assert.equal(Number(t.repeat_90d), 1)
})

await test('série semanal (12 semanas), mix de pagamento e lista por loja', async () => {
  const r = await m()
  assert.equal(r.weekly.length, 12)
  assert.equal(r.weekly.reduce((a, w) => a + Number(w.orders), 0) >= 4, true)
  assert.equal(r.payments[0].method, 'pix')
  assert.equal(Number(r.payments[0].n), 2)
  const mega = r.stores.find((s) => s.slug === 'mega')
  assert.deepEqual([Number(mega.orders), Number(mega.orders_prev), Number(mega.customers), Number(mega.repeat_90d)], [3, 2, 2, 1])
})

await test('só a plataforma lê', async () => {
  await assert.rejects(as(db, 'authenticated', OWNER, `SELECT admin_marketplace_metrics(30)`), /permission denied|permissão/)
})

console.log(results.join('\n'))
console.log(`\n${passed}/${results.length} testes das métricas de fregueses passaram`)
if (passed !== results.length) process.exit(1)
