// Migration 066: editar pedido pelo painel.
import { createDb, as } from './harness.mjs'
import assert from 'node:assert/strict'

const OWNER = '00000000-0000-0000-0000-0000000000a1'
const OTHER = '00000000-0000-0000-0000-0000000000b2'
const EST = '10000000-0000-0000-0000-000000000001'
const EST2 = '10000000-0000-0000-0000-000000000002'
const P = '30000000-0000-0000-0000-000000000001'
const Q = '30000000-0000-0000-0000-000000000002'
const P2 = '30000000-0000-0000-0000-000000000009'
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
  INSERT INTO establishments (id, owner_id, name, slug, whatsapp_number, delivery_fee, order_tracking_enabled) VALUES
    ('${EST}', '${OWNER}', 'Mega', 'mega', '11999999999', 6, true),
    ('${EST2}', '${OTHER}', 'Outra', 'outra', '11888888888', 0, true);
  INSERT INTO products (id, establishment_id, name, price, track_stock, stock_qty) VALUES
    ('${P}', '${EST}', 'Pizza', 40, true, 10),
    ('${Q}', '${EST}', 'Refri', 8, true, 10),
    ('${P2}', '${EST2}', 'Lanche', 20, false, 0);
  INSERT INTO delivery_neighborhoods (id, establishment_id, name, fee, is_active) VALUES ('${NB}', '${EST}', 'Centro', 4, true);
  INSERT INTO coupons (establishment_id, code, discount_type, discount_value, is_active) VALUES ('${EST}', 'DEZ', 'percent', 10, true);
`)
const owner = (sql, p) => as(db, 'authenticated', OWNER, sql, p)
const other = (sql, p) => as(db, 'authenticated', OTHER, sql, p)
const item = (id, name, price, qty) => ({ product_id: id, product_name: name, quantity: qty, unit_price: price, total_price: price * qty, variations: [] })
const sale = async (payload) => (await owner(`SELECT balcao_sale($1::jsonb) id`, [JSON.stringify({ establishment_id: EST, payment_method: 'dinheiro', items: [item(P, 'Pizza', 40, 1)], ...payload })])).rows[0].id
const edit = (id, changes) => owner(`SELECT * FROM edit_order($1, $2::jsonb)`, [id, JSON.stringify(changes)]).then((r) => r.rows[0])
const row = async (id) => (await db.query('SELECT * FROM orders WHERE id = $1', [id])).rows[0]
const stock = async (id) => (await db.query('SELECT stock_qty FROM products WHERE id = $1', [id])).rows[0].stock_qty
const income = async (id) => Number((await db.query(`SELECT amount FROM financial_entries WHERE order_id = $1 AND type = 'income'`, [id])).rows[0]?.amount)
const delivery = { order_type: 'delivery', customer_name: 'Ana', customer_phone: '21977776666', delivery_address: { street: 'Rua A', number: '1', neighborhood: 'Pinhão' } }

await test('muda quantidade e põe item: total, estoque e Financeiro acompanham', async () => {
  const id = await sale(delivery)                         // 40 + 6 de taxa, estoque da pizza 10 -> 9
  assert.equal(await stock(P), 9)
  const o = await edit(id, { items: [{ keep: 0, quantity: 2 }, item(Q, 'Refri', 8, 1)], summary: 'Pizza 1 → 2; + 1 Refri' })
  assert.deepEqual([Number(o.subtotal), Number(o.shipping_fee), Number(o.total), o.edit_count], [88, 6, 94, 1])
  assert.equal(o.items[1].added_by_store, true)
  assert.equal(await stock(P), 8)
  assert.equal(await stock(Q), 9)
  assert.equal(await income(id), 94)
  const edits = (await db.query(`SELECT * FROM get_order_edits($1)`, [id])).rows
  assert.equal(edits.length, 1)
  assert.equal(edits[0].summary, 'Pizza 1 → 2; + 1 Refri')
  assert.deepEqual([Number(edits[0].old_total), Number(edits[0].new_total)], [46, 94])
})

await test('troca endereço e taxa; motoboy já avisado fica marcado para reenvio', async () => {
  await owner(`INSERT INTO couriers (establishment_id, name, is_default) VALUES ($1, 'Carlos', true)`, [EST])
  const id = await sale(delivery)
  await owner(`SELECT * FROM mark_courier_sent($1)`, [id])
  const o = await edit(id, { delivery_address: { street: 'Rua Nova', number: '22', neighborhood_id: NB }, shipping_fee: 4 })
  assert.equal(o.delivery_address.neighborhood, 'Centro')
  assert.deepEqual([Number(o.shipping_fee), Number(o.total), o.courier_resend], [4, 44, true])
  assert.equal(Number(o.courier_fee), 4)
})

await test('desconto do cupom é recalculado no novo subtotal', async () => {
  const id = await sale({})
  await db.exec(`UPDATE orders SET status = 'preparing', discount_source = 'coupon', coupon_code = 'DEZ', discount = 4, total = 36 WHERE id = '${id}'`)
  const o = await edit(id, { items: [{ keep: 0, quantity: 3 }] })
  assert.deepEqual([Number(o.subtotal), Number(o.discount), Number(o.total)], [120, 12, 108])
})

await test('troco que ficou menor que o total e divisão que não fecha são limpos', async () => {
  const id = await sale({ ...delivery, change_for: 50 })
  const o = await edit(id, { items: [{ keep: 0, quantity: 2 }] })
  assert.equal(o.change_for, null)
  const id2 = await sale({ payment_splits: [{ method: 'pix', amount: 20 }, { method: 'dinheiro', amount: 20 }] })
  await db.exec(`UPDATE orders SET status = 'preparing' WHERE id = '${id2}'`)
  const o2 = await edit(id2, { items: [{ keep: 0, quantity: 2 }] })
  assert.equal(o2.payment_splits, null)
})

await test('não edita pedido que saiu, concluído, aguardando Pix, vazio ou sem mudança', async () => {
  await db.exec(`UPDATE products SET stock_qty = 100`)
  const done = await sale({})                                            // balcão retirada já sai concluído
  await rejects(edit(done, { notes: 'x' }), /não dá mais para editar/)
  const out = await sale(delivery)
  await owner(`SELECT * FROM advance_order($1, NULL, true)`, [out])
  await rejects(edit(out, { notes: 'x' }), /não dá mais para editar/)
  const pix = await sale(delivery)
  await db.exec(`UPDATE orders SET payment_method = 'mercadopago_pix', payment_status = 'pending' WHERE id = '${pix}'`)
  await rejects(edit(pix, { notes: 'x' }), /aguarda o Pix automático/)
  const ok = await sale(delivery)
  await rejects(edit(ok, { items: [] }), /pelo menos um item/)
  await rejects(edit(ok, { items: [{ keep: 5, quantity: 1 }] }), /não foi encontrado/)
  await rejects(edit(ok, { items: [{ keep: 0, quantity: 1 }] }), /Nenhuma alteração/)
  await rejects(edit(ok, { items: [item(P2, 'Lanche', 20, 1)] }), /não é desta loja/)
})

await test('só o dono edita e vê o histórico no painel', async () => {
  const id = await sale(delivery)
  await rejects(other(`SELECT * FROM edit_order($1, '{"notes":"x"}'::jsonb)`, [id]), /não encontrado/)
  await edit(id, { notes: 'sem cebola' })
  assert.equal((await row(id)).notes, 'sem cebola')
  assert.equal((await other(`SELECT count(*)::int n FROM order_edits`)).rows[0].n, 0)
  assert.ok((await owner(`SELECT count(*)::int n FROM order_edits`)).rows[0].n >= 1)
})

console.log(results.join('\n'))
console.log(`\n${passed}/${results.length} testes de editar pedido passaram`)
if (passed !== results.length) process.exit(1)
