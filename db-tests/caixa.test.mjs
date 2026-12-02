// Migration 065: pedido por telefone com entrega, pagamento dividido e caixa.
import { createDb, as } from './harness.mjs'
import assert from 'node:assert/strict'

const OWNER = '00000000-0000-0000-0000-0000000000a1'
const OTHER = '00000000-0000-0000-0000-0000000000b2'
const EST = '10000000-0000-0000-0000-000000000001'
const EST2 = '10000000-0000-0000-0000-000000000002'
const P = '30000000-0000-0000-0000-000000000001'
const NB = '80000000-0000-0000-0000-000000000001'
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
  INSERT INTO establishments (id, owner_id, name, slug, whatsapp_number, delivery_fee, free_shipping_threshold, order_tracking_enabled) VALUES
    ('${EST}', '${OWNER}', 'Mega', 'mega', '11999999999', 6, 100, true),
    ('${EST2}', '${OTHER}', 'Outra', 'outra', '11888888888', 0, NULL, true);
  INSERT INTO products (id, establishment_id, name, price, track_stock) VALUES ('${P}', '${EST}', 'Pizza', 40, false);
  INSERT INTO delivery_neighborhoods (id, establishment_id, name, fee, is_active) VALUES ('${NB}', '${EST}', 'Centro', 4, true);
`)
const owner = (sql, p) => as(db, 'authenticated', OWNER, sql, p)
const other = (sql, p) => as(db, 'authenticated', OTHER, sql, p)
const item = (qty) => ({ product_id: P, product_name: 'Pizza', quantity: qty, unit_price: 40, total_price: 40 * qty, variations: [] })
const sale = async (payload) => (await owner(`SELECT balcao_sale($1::jsonb) id`, [JSON.stringify({ establishment_id: EST, payment_method: 'dinheiro', items: [item(1)], ...payload })])).rows[0].id
const row = async (id) => (await db.query('SELECT * FROM orders WHERE id = $1', [id])).rows[0]
let session = null

await test('venda de balcão normal continua igual (retirada, sem taxa)', async () => {
  const o = await row(await sale({}))
  assert.deepEqual([o.order_type, Number(o.shipping_fee), Number(o.total), o.status, o.source], ['pickup', 0, 40, 'completed', 'balcao'])
})

await test('pedido por telefone com entrega: taxa do bairro, cliente salvo, motoboy padrão, entra na fila', async () => {
  await owner(`INSERT INTO couriers (establishment_id, name, is_default) VALUES ($1, 'Carlos', true)`, [EST])
  const id = await sale({ order_type: 'delivery', customer_name: 'Dona Maria', customer_phone: '(21) 98888-7777', delivery_address: { street: 'Rua A', number: '10', neighborhood_id: NB, reference: 'casa azul' } })
  const o = await row(id)
  assert.deepEqual([o.order_type, Number(o.shipping_fee), Number(o.total), o.status], ['delivery', 4, 44, 'preparing'])
  assert.equal(o.delivery_address.neighborhood, 'Centro')
  assert.ok(o.courier_id)
  const c = (await db.query(`SELECT id, name FROM customers WHERE establishment_id = $1 AND phone = '21988887777'`, [EST])).rows[0]
  assert.equal(c.name, 'Dona Maria')
  assert.equal((await db.query(`SELECT count(*)::int n FROM customer_addresses WHERE customer_id = $1`, [c.id])).rows[0].n, 1)
})

await test('entrega por telefone: taxa geral, frete grátis acima do valor e taxa digitada na hora', async () => {
  assert.equal(Number((await row(await sale({ order_type: 'delivery', delivery_address: { street: 'Rua B', number: '2', neighborhood: 'Pinhão' } }))).shipping_fee), 6)
  assert.equal(Number((await row(await sale({ order_type: 'delivery', items: [item(3)], delivery_address: { street: 'Rua B', number: '2', neighborhood: 'Pinhão' } }))).shipping_fee), 0)
  assert.equal(Number((await row(await sale({ order_type: 'delivery', shipping_fee: 9, delivery_address: { street: 'Rua B', number: '2', neighborhood: 'Pinhão' } }))).shipping_fee), 9)
  await rejects(sale({ order_type: 'delivery', delivery_address: { street: '', number: '' } }), /rua e número/)
})

await test('pagamento dividido precisa fechar o total', async () => {
  const id = await sale({ payment_splits: [{ method: 'pix', amount: 25 }, { method: 'dinheiro', amount: 15 }] })
  const o = await row(id)
  assert.equal(o.payment_method, 'pix')
  assert.equal(o.payment_splits.length, 2)
  await rejects(sale({ payment_splits: [{ method: 'pix', amount: 10 }, { method: 'dinheiro', amount: 10 }] }), /somam R\$ 20,00, mas o total é R\$ 40,00/)
})

await test('caixa: abre, vende, sangria/suprimento, repasse do caixa e fecha com diferença', async () => {
  session = (await owner(`SELECT * FROM open_cash_session(100)`)).rows[0]
  await rejects(owner(`SELECT * FROM open_cash_session(50)`), /Já existe um caixa aberto/)
  await sale({ payment_method: 'dinheiro' })                                            // 40 dinheiro
  await sale({ payment_method: 'cartao_debito' })                                       // 40 débito
  await sale({ payment_splits: [{ method: 'pix', amount: 30 }, { method: 'dinheiro', amount: 10 }] }) // 30 pix + 10 dinheiro
  await owner(`SELECT * FROM add_cash_movement('sangria', 20, 'banco')`)
  await owner(`SELECT * FROM add_cash_movement('suprimento', 5, 'troco')`)
  const sum = (await owner(`SELECT cash_session_summary($1) s`, [session.id])).rows[0].s
  assert.equal(Number(sum.by_method.dinheiro), 50)
  assert.equal(Number(sum.by_method.pix), 30)
  assert.equal(Number(sum.by_method.cartao_debito), 40)
  assert.equal(Number(sum.cash_expected), 100 + 50 + 5 - 20)
  const closed = (await owner(`SELECT * FROM close_cash_session($1, $2::jsonb, 'ok')`, [session.id, JSON.stringify({ dinheiro: 135, pix: 30, cartao_debito: 30 })])).rows[0]
  assert.ok(closed.closed_at)
  assert.equal(Number(closed.difference), -10)
  await rejects(owner(`SELECT * FROM close_cash_session($1, '{}'::jsonb)`, [session.id]), /já foi fechado/)
})

await test('caixa e pagamento só do dono', async () => {
  await rejects(other(`SELECT cash_session_summary($1)`, [session.id]), /não encontrado/)
  assert.equal((await other(`SELECT count(*)::int n FROM cash_sessions`)).rows[0].n, 0)
  const id = await sale({})
  await rejects(other(`SELECT set_order_payment($1, 'pix', NULL)`, [id]), /./)
  const o = (await owner(`SELECT * FROM set_order_payment($1, NULL, $2::jsonb)`, [id, JSON.stringify([{ method: 'cartao_credito', amount: 20 }, { method: 'pix', amount: 20 }])])).rows[0]
  assert.equal(o.payment_splits.length, 2)
})

console.log(results.join('\n'))
console.log(`\n${passed}/${results.length} testes de caixa e pedido por telefone passaram`)
if (passed !== results.length) process.exit(1)
