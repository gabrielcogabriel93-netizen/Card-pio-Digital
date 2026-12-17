// Migration 070: upgrade Essencial -> Completo pagando a diferença e
// assinatura ativada/encerrada manualmente pelo admin.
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
  INSERT INTO platform_settings (id, billing_enabled, monthly_price) VALUES (true, true, 49.9) ON CONFLICT (id) DO UPDATE SET billing_enabled = true;
  INSERT INTO establishments (id, owner_id, name, slug, whatsapp_number) VALUES
    ('${EST}', '${OWNER}', 'Picolé', 'picole', '11999999999'),
    ('${EST2}', '${OTHER}', 'Outra', 'outra', '11888888888');
`)
const admin = async (sql, p) => { await db.exec(`SELECT set_config('request.jwt.claim.role', '', false), set_config('request.jwt.claim.sub', '', false)`); return db.query(sql, p) }
const est = async (id) => (await admin(`SELECT * FROM establishments WHERE id = $1`, [id])).rows[0]
const blocked = async (id) => (await admin(`SELECT establishment_is_blocked($1) b`, [id])).rows[0].b
const days = (a, b) => Math.round((new Date(a) - new Date(b)) / 86400000)

await test('upgrade pago: vira Completo sem mexer no vencimento', async () => {
  await admin(`UPDATE establishments SET subscription_status = 'active', plan_tier = 'essencial', current_period_end = now() + interval '15 days' WHERE id = $1`, [EST])
  const before = (await est(EST)).current_period_end
  await admin(`INSERT INTO subscription_payments (establishment_id, mercadopago_payment_id, amount, months, plan_tier, kind) VALUES ($1, 'up1', 23.55, 1, 'completo', 'upgrade')`, [EST])
  const r = (await admin(`SELECT confirm_subscription_pix('up1', 23.55) r`)).rows[0].r
  assert.equal(r.status, 'approved')
  assert.equal(r.upgrade, true)
  const e = await est(EST)
  assert.equal(e.plan_tier, 'completo')
  assert.equal(String(e.current_period_end), String(before))
  const sp = (await admin(`SELECT * FROM subscription_payments WHERE mercadopago_payment_id = 'up1'`)).rows[0]
  assert.deepEqual([sp.status, String(sp.period_end)], ['approved', String(before)])
  assert.equal((await admin(`SELECT confirm_subscription_pix('up1', 23.55) r`)).rows[0].r.repeated, true)
})

await test('renovação normal continua somando meses', async () => {
  const before = (await est(EST)).current_period_end
  await admin(`INSERT INTO subscription_payments (establishment_id, mercadopago_payment_id, amount, months, plan_tier) VALUES ($1, 'rn1', 97, 1, 'completo')`, [EST])
  await admin(`SELECT confirm_subscription_pix('rn1', 97)`)
  const d = days((await est(EST)).current_period_end, before)
  assert.ok(d >= 28 && d <= 31, `dias: ${d}`)
})

await test('admin ativa manual: loja em teste vira assinante e o pagamento fica registrado', async () => {
  await admin(`UPDATE establishments SET subscription_status = 'trial', trial_ends_at = now() - interval '20 days' WHERE id = $1`, [EST2])
  assert.equal(await blocked(EST2), true)
  const r = (await admin(`SELECT admin_activate_subscription($1, 'completo', 1, NULL, 97, 'Pix direto') r`, [EST2])).rows[0].r
  assert.equal(r.status, 'active')
  const e = await est(EST2)
  assert.deepEqual([e.subscription_status, e.plan_tier], ['active', 'completo'])
  const d = days(e.current_period_end, new Date())
  assert.ok(d >= 27 && d <= 31, `dias: ${d}`)
  assert.equal(await blocked(EST2), false)
  const sp = (await admin(`SELECT * FROM subscription_payments WHERE establishment_id = $1`, [EST2])).rows[0]
  assert.deepEqual([sp.method, sp.kind, sp.status, Number(sp.amount), sp.note], ['manual', 'manual', 'approved', 97, 'Pix direto'])
  assert.equal((await admin(`SELECT count(*)::int n FROM subscription_events WHERE establishment_id = $1 AND event = 'paid'`, [EST2])).rows[0].n, 1)
})

await test('admin ativa 12 meses somando ao vencimento em dia; ou até uma data', async () => {
  const before = (await est(EST2)).current_period_end
  await admin(`SELECT admin_activate_subscription($1, 'essencial', 12, NULL, 499, NULL)`, [EST2])
  const d = days((await est(EST2)).current_period_end, before)
  assert.ok(d >= 365 && d <= 366, `dias: ${d}`)
  assert.equal((await est(EST2)).plan_tier, 'essencial')
  await admin(`SELECT admin_activate_subscription($1, 'completo', 1, now() + interval '45 days', 0, NULL)`, [EST2])
  const d2 = days((await est(EST2)).current_period_end, new Date())
  assert.ok(d2 >= 44 && d2 <= 45, `dias: ${d2}`)
  await rejects(admin(`SELECT admin_activate_subscription($1, 'completo', 1, now() - interval '1 day', 0, NULL)`, [EST2]), /futuro/)
  await rejects(admin(`SELECT admin_activate_subscription($1, 'ouro', 1, NULL, 0, NULL)`, [EST2]), /Plano/)
})

await test('cortesia (valor 0) não conta receita nem comissão; pago gera comissão manual', async () => {
  await admin(`INSERT INTO divulgadores (id, user_id, nome, email, codigo_afiliado, percentual_comissao) VALUES ($1, $2, 'Div', 'div@x.com', 'DIV1', 20)`, [DIV, DIV_USER])
  await admin(`INSERT INTO indicacoes (divulgador_id, estabelecimento_id) VALUES ($1, $2)`, [DIV, EST2])
  await admin(`SELECT admin_activate_subscription($1, 'completo', 1, NULL, 0, NULL)`, [EST2])
  assert.equal((await admin(`SELECT count(*)::int n FROM comissoes`)).rows[0].n, 0)
  await admin(`SELECT admin_activate_subscription($1, 'completo', 1, NULL, 97, NULL)`, [EST2])
  const c = (await admin(`SELECT * FROM comissoes`)).rows
  assert.equal(c.length, 1)
  assert.deepEqual([c[0].origem, c[0].status, Number(c[0].valor_comissao)], ['manual', 'a_pagar', 19.4])
})

await test('encerrar: vence hoje com carência; bloquear agora corta na hora', async () => {
  await admin(`SELECT admin_end_subscription($1, false)`, [EST2])
  assert.ok(Math.abs(days((await est(EST2)).current_period_end, new Date())) <= 0)
  assert.equal(await blocked(EST2), false)
  await admin(`SELECT admin_end_subscription($1, true)`, [EST2])
  assert.equal(await blocked(EST2), true)
  await admin(`UPDATE establishments SET subscription_status = 'exempt' WHERE id = $1`, [EST2])
  await rejects(admin(`SELECT admin_end_subscription($1, true)`, [EST2]), /isenta/)
})

await test('lojista não chama as funções do admin', async () => {
  await rejects(as(db, 'authenticated', OWNER, `SELECT admin_activate_subscription('${EST}', 'completo', 12, NULL, 0, NULL)`), /permission denied|permissão/)
  await rejects(as(db, 'authenticated', OWNER, `SELECT admin_end_subscription('${EST2}', true)`), /permission denied|permissão/)
})

console.log(results.join('\n'))
console.log(`\n${passed}/${results.length} testes de upgrade e assinatura manual passaram`)
if (passed !== results.length) process.exit(1)
