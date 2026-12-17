// Migration 069: acréscimo no cartão (regra geral da loja ou por produto).
import { createDb, as } from './harness.mjs'
import assert from 'node:assert/strict'

const OWNER = '00000000-0000-0000-0000-0000000000a1'
const EST = '10000000-0000-0000-0000-000000000001'
const P = '30000000-0000-0000-0000-000000000001'
const Q = '30000000-0000-0000-0000-000000000002'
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
  INSERT INTO auth.users VALUES ('${OWNER}', 'dono@x.com');
  INSERT INTO platform_settings (id, billing_enabled, monthly_price) VALUES (true, false, 49.9) ON CONFLICT (id) DO NOTHING;
  INSERT INTO establishments (id, owner_id, name, slug, whatsapp_number, opening_hours, order_tracking_enabled) VALUES ('${EST}', '${OWNER}', 'Mega', 'mega', '11999999999', NULL, true);
  INSERT INTO products (id, establishment_id, name, price, track_stock) VALUES
    ('${P}', '${EST}', 'Lanche', 20, false),
    ('${Q}', '${EST}', 'Refri', 8, false);
`)
const anon = (sql, p) => as(db, 'anon', null, sql, p)
const owner = (sql, p) => as(db, 'authenticated', OWNER, sql, p)
let phone = 0
const place = async (payload) => (await anon('SELECT place_order($1::jsonb) AS r', [JSON.stringify({ establishment_id: EST, customer_name: 'Ana', customer_phone: `1198888${String(++phone).padStart(4, '0')}`, order_type: 'pickup', items: [{ product_id: P, quantity: 2 }, { product_id: Q, quantity: 1 }], ...payload })])).rows[0].r
const item = (id, name, price, qty) => ({ product_id: id, product_name: name, quantity: qty, unit_price: price, total_price: price * qty, variations: [] })
const sale = async (payload) => (await owner(`SELECT balcao_sale($1::jsonb) id`, [JSON.stringify({ establishment_id: EST, payment_method: 'dinheiro', items: [item(P, 'Lanche', 20, 1)], ...payload })])).rows[0].id
const row = async (id) => (await db.query('SELECT * FROM orders WHERE id = $1', [id])).rows[0]
const income = async (id) => Number((await db.query(`SELECT amount FROM financial_entries WHERE order_id = $1 AND type = 'income'`, [id])).rows[0]?.amount)
const setStore = (sql) => db.exec(`UPDATE establishments SET ${sql} WHERE id = '${EST}'`)

await test('sem regra: cartão custa o mesmo', async () => {
  const r = await place({ payment_method: 'cartao_credito' })
  assert.deepEqual([Number(r.subtotal), Number(r.card_fee), Number(r.total)], [48, 0, 48])
})

await test('regra geral R$ 1 por item: 3 itens no crédito = + R$ 3; Pix não paga', async () => {
  await setStore(`card_fee_mode = 'fixed', card_fee_value = 1`)
  const r = await place({ payment_method: 'cartao_credito' })
  assert.deepEqual([Number(r.card_fee), Number(r.total)], [3, 51])
  const o = await row(r.order_id)
  assert.deepEqual([Number(o.card_fee), Number(o.total)], [3, 51])
  const pix = await place({ payment_method: 'pix' })
  assert.deepEqual([Number(pix.card_fee), Number(pix.total)], [0, 48])
})

await test('só no crédito: débito fica sem acréscimo', async () => {
  await setStore(`card_fee_debit = false`)
  assert.equal(Number((await place({ payment_method: 'cartao_debito' })).card_fee), 0)
  assert.equal(Number((await place({ payment_method: 'cartao_credito' })).card_fee), 3)
  await setStore(`card_fee_debit = true`)
})

await test('percentual: 5% sobre cada item', async () => {
  await setStore(`card_fee_mode = 'percent', card_fee_value = 5`)
  const r = await place({ payment_method: 'cartao_debito' })   // 2 x 1,00 + 1 x 0,40
  assert.deepEqual([Number(r.card_fee), Number(r.total)], [2.4, 50.4])
})

await test('produto com acréscimo próprio vale no lugar da regra geral (0 = sem acréscimo)', async () => {
  await setStore(`card_fee_mode = 'fixed', card_fee_value = 1`)
  await db.exec(`UPDATE products SET card_fee = 2.5 WHERE id = '${P}'; UPDATE products SET card_fee = 0 WHERE id = '${Q}'`)
  const r = await place({ payment_method: 'cartao_credito' })   // 2 x 2,50 + 1 x 0
  assert.deepEqual([Number(r.card_fee), Number(r.total)], [5, 53])
  await setStore(`card_fee_mode = 'off'`)
  assert.equal(Number((await place({ payment_method: 'cartao_credito' })).card_fee), 5)
  await db.exec(`UPDATE products SET card_fee = NULL`)
  await setStore(`card_fee_mode = 'fixed', card_fee_value = 1`)
})

await test('cardápio público mostra a regra e o acréscimo do produto', async () => {
  const e = (await anon(`SELECT card_fee_mode, card_fee_value, card_fee_credit, card_fee_debit FROM public_establishments WHERE id = $1`, [EST])).rows[0]
  assert.deepEqual([e.card_fee_mode, Number(e.card_fee_value), e.card_fee_credit, e.card_fee_debit], ['fixed', 1, true, true])
  assert.ok('card_fee' in (await anon(`SELECT * FROM public_products WHERE id = $1`, [P])).rows[0])
})

await test('balcão: cartão soma o acréscimo; pagamento dividido não', async () => {
  const o = await row(await sale({ payment_method: 'cartao_debito', items: [item(P, 'Lanche', 20, 2)] }))
  assert.deepEqual([Number(o.subtotal), Number(o.card_fee), Number(o.total)], [40, 2, 42])
  assert.equal(await income(o.id), 42)
  const s = await row(await sale({ items: [item(P, 'Lanche', 20, 2)], payment_splits: [{ method: 'cartao_credito', amount: 30 }, { method: 'dinheiro', amount: 10 }] }))
  assert.deepEqual([Number(s.card_fee), Number(s.total)], [0, 40])
})

await test('trocar a forma de pagamento põe e tira o acréscimo, e o Financeiro acompanha', async () => {
  const id = await sale({ payment_method: 'dinheiro', items: [item(P, 'Lanche', 20, 2)] })
  assert.equal(await income(id), 40)
  let o = (await owner(`SELECT * FROM set_order_payment($1, 'cartao_credito', NULL)`, [id])).rows[0]
  assert.deepEqual([Number(o.card_fee), Number(o.total)], [2, 42])
  assert.equal(await income(id), 42)
  o = (await owner(`SELECT * FROM set_order_payment($1, 'pix', NULL)`, [id])).rows[0]
  assert.deepEqual([Number(o.card_fee), Number(o.total)], [0, 40])
  o = (await owner(`SELECT * FROM set_order_payment($1, NULL, $2::jsonb)`, [id, JSON.stringify([{ method: 'cartao_debito', amount: 20 }, { method: 'pix', amount: 20 }])])).rows[0]
  assert.deepEqual([Number(o.card_fee), Number(o.total), o.payment_method], [0, 40, 'cartao_debito'])
  await owner(`SELECT * FROM set_order_payment($1, 'cartao_debito', NULL)`, [id])
  await rejects(owner(`SELECT * FROM set_order_payment($1, NULL, $2::jsonb)`, [id, JSON.stringify([{ method: 'cartao_debito', amount: 21 }, { method: 'pix', amount: 21 }])]), /total é R\$ 40,00/)
})

await test('editar pedido no cartão recalcula o acréscimo', async () => {
  const id = await sale({ payment_method: 'cartao_credito', send_to_kitchen: true, items: [item(P, 'Lanche', 20, 1)] })
  assert.equal(Number((await row(id)).total), 21)
  const o = (await owner(`SELECT * FROM edit_order($1, $2::jsonb)`, [id, JSON.stringify({ items: [{ keep: 0, quantity: 3 }] })])).rows[0]
  assert.deepEqual([Number(o.subtotal), Number(o.card_fee), Number(o.total)], [60, 3, 63])
  assert.equal(await income(id), 63)
})

await test('link do pedido mostra o acréscimo', async () => {
  const r = await place({ payment_method: 'cartao_credito' })
  const s = (await anon(`SELECT * FROM get_order_status($1)`, [r.order_id])).rows[0]
  assert.equal(Number(s.card_fee), 3)
})

await test('regra inválida é recusada', async () => {
  await rejects(setStore(`card_fee_mode = 'percent', card_fee_value = 50`), /card_fee_check/)
  await rejects(setStore(`card_fee_mode = 'xyz'`), /card_fee_check/)
})

console.log(results.join('\n'))
console.log(`\n${passed}/${results.length} testes passaram`)
if (passed !== results.length) process.exit(1)
