// Migration 067: mensalidade por Pix, plano anual e comissão a pagar.
import { createDb, as } from './harness.mjs'
import assert from 'node:assert/strict'

const OWNER = '00000000-0000-0000-0000-0000000000a1'
const OTHER = '00000000-0000-0000-0000-0000000000b2'
const DIV_USER = '00000000-0000-0000-0000-0000000000c3'
const EST = '10000000-0000-0000-0000-000000000001'
const EST2 = '10000000-0000-0000-0000-000000000002'
const DIV = '90000000-0000-0000-0000-000000000001'
const results = []
let passed = 0
async function test(name, fn) {
  try { await fn(); passed++; results.push(`  ok  ${name}`) } catch (e) { results.push(`FALHA ${name}\n      ${e.message}`) }
}
async function rejects(promise, re) {
  try { await promise } catch (e) { if (re && !re.test(e.message)) throw new Error(`erro inesperado: ${e.message}`); return }
  throw new Error('deveria ter falhado')
}

const db = await createDb()
await db.exec(`
  INSERT INTO auth.users VALUES ('${OWNER}', 'dono@x.com'), ('${OTHER}', 'outro@x.com'), ('${DIV_USER}', 'div@x.com');
  INSERT INTO platform_settings (id, billing_enabled, monthly_price) VALUES (true, true, 49.9) ON CONFLICT (id) DO NOTHING;
  INSERT INTO establishments (id, owner_id, name, slug, whatsapp_number) VALUES
    ('${EST}', '${OWNER}', 'Mega', 'mega', '11999999999'),
    ('${EST2}', '${OTHER}', 'Outra', 'outra', '11888888888');
`)
const admin = async (sql, p) => { await db.exec(`SELECT set_config('request.jwt.claim.role', '', false), set_config('request.jwt.claim.sub', '', false)`); return db.query(sql, p) }
const confirm = async (id, amount) => (await admin(`SELECT confirm_subscription_pix($1, $2) r`, [id, amount])).rows[0].r
const pay = (est, mp, amount, months, tier) => admin(`INSERT INTO subscription_payments (establishment_id, mercadopago_payment_id, amount, months, plan_tier) VALUES ($1, $2, $3, $4, $5)`, [est, mp, amount, months, tier])
const est = async (id) => (await admin(`SELECT * FROM establishments WHERE id = $1`, [id])).rows[0]
const days = (a, b) => Math.round((new Date(a) - new Date(b)) / 86400000)

await test('Pix no teste: soma 1 mês a partir do fim do teste e libera o plano', async () => {
  await admin(`UPDATE establishments SET subscription_status = 'trial', trial_ends_at = now() + interval '10 days' WHERE id = $1`, [EST])
  await pay(EST, 'mp1', 97, 1, 'completo')
  const r = await confirm('mp1', 97)
  assert.equal(r.status, 'approved')
  const e = await est(EST)
  assert.deepEqual([e.subscription_status, e.plan_tier], ['active', 'completo'])
  const d = days(e.current_period_end, e.trial_ends_at)
  assert.ok(d >= 28 && d <= 31, `dias: ${d}`)
})

await test('reenvio do mesmo pagamento não soma de novo; valor menor não libera', async () => {
  const before = (await est(EST)).current_period_end
  const r = await confirm('mp1', 97)
  assert.equal(r.repeated, true)
  assert.equal(String((await est(EST)).current_period_end), String(before))
  await pay(EST, 'mp2', 97, 1, 'completo')
  assert.equal((await confirm('mp2', 50)).status, 'amount_mismatch')
  assert.equal((await confirm('nao-existe', 10)).status, 'unknown')
})

await test('plano anual soma 12 meses ao vencimento atual (em dia ou na carência)', async () => {
  await admin(`UPDATE establishments SET subscription_status = 'active', current_period_end = now() - interval '2 days' WHERE id = $1`, [EST2])
  const before = (await est(EST2)).current_period_end
  await pay(EST2, 'mp3', 499, 12, 'essencial')
  await confirm('mp3', 499)
  const d = days((await est(EST2)).current_period_end, before)
  assert.ok(d >= 365 && d <= 366, `dias: ${d}`)
  // vencida há muito tempo: conta de hoje
  await admin(`UPDATE establishments SET current_period_end = now() - interval '40 days' WHERE id = $1`, [EST2])
  await pay(EST2, 'mp4', 49.9, 1, 'essencial')
  await confirm('mp4', 49.9)
  const d2 = days((await est(EST2)).current_period_end, new Date())
  assert.ok(d2 >= 27 && d2 <= 31, `dias: ${d2}`)
})

await test('loja indicada: comissão do divulgador fica a pagar', async () => {
  await admin(`INSERT INTO divulgadores (id, user_id, nome, email, codigo_afiliado, percentual_comissao) VALUES ($1, $2, 'Div', 'div@x.com', 'DIV1', 20)`, [DIV, DIV_USER])
  await admin(`INSERT INTO indicacoes (divulgador_id, estabelecimento_id) VALUES ($1, $2)`, [DIV, EST])
  await pay(EST, 'mp5', 97, 1, 'completo')
  await confirm('mp5', 97)
  const c = (await admin(`SELECT * FROM comissoes WHERE estabelecimento_id = $1`, [EST])).rows
  assert.equal(c.length, 1)
  assert.deepEqual([c[0].origem, c[0].status, Number(c[0].valor_comissao)], ['pix', 'a_pagar', 19.4])
  await confirm('mp5', 97)
  assert.equal((await admin(`SELECT count(*)::int n FROM comissoes`)).rows[0].n, 1)
})

await test('só a plataforma confirma; a loja vê só o próprio histórico', async () => {
  await rejects(as(db, 'authenticated', OWNER, `SELECT confirm_subscription_pix('mp2', 97)`), /permission denied|permissão/)
  const mine = (await as(db, 'authenticated', OWNER, `SELECT count(*)::int n FROM subscription_payments`)).rows[0].n
  const other = (await as(db, 'authenticated', OTHER, `SELECT count(*)::int n FROM subscription_payments`)).rows[0].n
  assert.deepEqual([mine, other], [3, 2])
})

console.log(results.join('\n'))
console.log(`\n${passed}/${results.length} testes de mensalidade por Pix passaram`)
if (passed !== results.length) process.exit(1)
