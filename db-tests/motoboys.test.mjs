// Migration 064: motoboys, atribuição automática, repasse, link do motoboy e acerto.
import { createDb, as } from './harness.mjs'
import assert from 'node:assert/strict'

const OWNER = '00000000-0000-0000-0000-0000000000a1'
const OTHER = '00000000-0000-0000-0000-0000000000b2'
const EST = '10000000-0000-0000-0000-000000000001'
const EST2 = '10000000-0000-0000-0000-000000000002'
const results = []
let passed = 0
async function test(name, fn) {
  try { await db.exec('DELETE FROM rate_limit_hits;'); await fn(); passed++; results.push(`  ok  ${name}`) } catch (e) { results.push(`FALHA ${name}\n      ${e.message}`) }
}
async function rejects(promise, re) {
  try { await promise } catch (e) { if (re && !re.test(e.message)) throw new Error(`erro inesperado: ${e.message}`); return }
  throw new Error('deveria ter falhado')
}

const db = await createDb()
await db.exec(`
  INSERT INTO auth.users VALUES ('${OWNER}', 'dono@x.com'), ('${OTHER}', 'outro@x.com');
  INSERT INTO platform_settings (id, billing_enabled, monthly_price) VALUES (true, false, 49.9) ON CONFLICT (id) DO NOTHING;
  INSERT INTO establishments (id, owner_id, name, slug, whatsapp_number, timezone) VALUES
    ('${EST}', '${OWNER}', 'Mega', 'mega', '11999999999', 'America/Sao_Paulo'),
    ('${EST2}', '${OTHER}', 'Outra', 'outra', '11888888888', 'America/Sao_Paulo');
`)
const owner = (sql, p) => as(db, 'authenticated', OWNER, sql, p)
const other = (sql, p) => as(db, 'authenticated', OTHER, sql, p)
const anon = (sql, p) => as(db, 'anon', null, sql, p)
let n = 0
const newOrder = async (o = {}) => {
  const id = `a0000000-0000-0000-0000-${String(++n).padStart(12, '0')}`
  await db.query(`INSERT INTO orders (id, establishment_id, customer_name, customer_phone, items, subtotal, shipping_fee, total, status, source, order_type, delivery_address)
    VALUES ($1, $2, 'Ana', '1197777' || lpad($7::text, 4, '0'), '[{"product_name":"Pizza","quantity":1,"total_price":50}]', 50, $3, $4, $5, 'online', $6, '{"street":"Rua A","number":"1","neighborhood":"Centro"}')`,
    [id, o.est || EST, o.fee ?? 5, 50 + (o.fee ?? 5), o.status || 'pending', o.type || 'delivery', n])
  return id
}
const row = async (id) => (await db.query('SELECT * FROM orders WHERE id = $1', [id])).rows[0]
const C = { carlos: null, joao: null }

await test('cadastro só do dono e um único motoboy padrão por loja', async () => {
  C.carlos = (await owner(`INSERT INTO couriers (establishment_id, name, whatsapp, is_default, pay_mode) VALUES ($1, 'Carlos', '21999990000', true, 'taxa') RETURNING id`, [EST])).rows[0].id
  C.joao = (await owner(`INSERT INTO couriers (establishment_id, name, pay_mode, pay_per_delivery, daily_rate) VALUES ($1, 'João', 'diaria', 2, 30) RETURNING id`, [EST])).rows[0].id
  await rejects(owner(`INSERT INTO couriers (establishment_id, name, is_default) VALUES ($1, 'Pedro', true)`, [EST]), /duplicate|unique/i)
  await rejects(other(`INSERT INTO couriers (establishment_id, name) VALUES ($1, 'Intruso')`, [EST]), /row-level security/)
  assert.equal((await other(`SELECT count(*)::int c FROM couriers`)).rows[0].c, 0)
})

await test('aceitou a entrega: motoboy padrão entra sozinho e o repasse é a taxa', async () => {
  const id = await newOrder({ fee: 7 })
  await db.exec(`UPDATE orders SET status = 'confirmed' WHERE id = '${id}'`)
  const o = await row(id)
  assert.equal(o.courier_id, C.carlos)
  assert.equal(Number(o.courier_fee), 7)
  await db.exec(`UPDATE orders SET shipping_fee = 9 WHERE id = '${id}'`)
  assert.equal(Number((await row(id)).courier_fee), 9)
})

await test('retirada não recebe motoboy; pedido já nascido aceito (telefone) recebe', async () => {
  const pick = await newOrder({ type: 'pickup' })
  await db.exec(`UPDATE orders SET status = 'confirmed' WHERE id = '${pick}'`)
  assert.equal((await row(pick)).courier_id, null)
  const tel = await newOrder({ status: 'confirmed' })
  assert.equal((await row(tel)).courier_id, C.carlos)
})

await test('trocar motoboy recalcula o repasse e pede novo envio', async () => {
  const id = await newOrder({ status: 'confirmed' })
  await owner(`SELECT mark_courier_sent($1)`, [id])
  assert.ok((await row(id)).courier_sent_at)
  await owner(`SELECT assign_order_courier($1, $2)`, [id, C.joao])
  const o = await row(id)
  assert.equal(o.courier_sent_at, null)
  assert.equal(Number(o.courier_fee), 2)
  await rejects(other(`SELECT assign_order_courier($1, $2)`, [id, C.carlos]), /./)
})

await test('link do motoboy: vê a entrega, "saí" e "entreguei" atualizam o pedido', async () => {
  const id = await newOrder({ status: 'preparing' })
  const token = (await row(id)).courier_token
  const d = (await anon(`SELECT get_courier_delivery($1) d`, [token])).rows[0].d
  assert.equal(d.customer_name, 'Ana')
  assert.equal(d.courier_name, 'Carlos')
  await anon(`SELECT courier_delivery_action($1, 'saiu')`, [token])
  assert.ok((await row(id)).dispatched_at)
  await anon(`SELECT courier_delivery_action($1, 'entregue')`, [token])
  assert.equal((await row(id)).status, 'completed')
  await rejects(anon(`SELECT get_courier_delivery($1)`, ['00000000-0000-0000-0000-000000000000']), /não encontrada/)
})

await test('link do motoboy não mexe em pedido pendente ou cancelado', async () => {
  const p = await newOrder()
  await rejects(anon(`SELECT courier_delivery_action($1, 'entregue')`, [(await row(p)).courier_token]), /ainda não aceitou/)
  const c = await newOrder({ status: 'confirmed' })
  await db.exec(`UPDATE orders SET status = 'cancelled' WHERE id = '${c}'`)
  await rejects(anon(`SELECT courier_delivery_action($1, 'saiu')`, [(await row(c)).courier_token]), /cancelado/)
})

await test('acerto: soma entregas + diária, lança no Financeiro e não paga duas vezes', async () => {
  const a = await newOrder({ status: 'confirmed' })
  const b = await newOrder({ status: 'confirmed' })
  await owner(`SELECT assign_order_courier($1, $2)`, [a, C.joao])
  await owner(`SELECT assign_order_courier($1, $2)`, [b, C.joao])
  await db.exec(`UPDATE orders SET status = 'completed' WHERE id IN ('${a}', '${b}')`)
  const today = (await db.query(`SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date d`)).rows[0].d
  const s = (await owner(`SELECT * FROM pay_courier_settlement($1, $2, $2, true)`, [C.joao, today])).rows[0]
  assert.equal(s.deliveries, 2) // a entrega trocada para o João no teste anterior não foi concluída
  assert.equal(Number(s.amount), 2 * 2 + 30)
  const fe = (await db.query(`SELECT amount, type, description FROM financial_entries WHERE id = $1`, [s.financial_entry_id])).rows[0]
  assert.deepEqual([fe.type, Number(fe.amount)], ['expense', 34])
  assert.match(fe.description, /Repasse motoboy João \(2 entregas\)/)
  await rejects(owner(`SELECT * FROM pay_courier_settlement($1, $2, $2, false)`, [C.joao, today]), /Nenhuma entrega a pagar/)
  await rejects(owner(`SELECT assign_order_courier($1, $2)`, [a, C.carlos]), /já foi pago/)
})

console.log(results.join('\n'))
console.log(`\n${passed}/${results.length} testes de motoboys passaram`)
if (passed !== results.length) process.exit(1)
