// Migration 063: vencimento no fim do dia local, carência de 3 dias e bloqueio às 10h.
import { createDb, as } from './harness.mjs'
import assert from 'node:assert/strict'

const OWNER = '00000000-0000-0000-0000-0000000000a1'
const EST = '10000000-0000-0000-0000-000000000001'
const results = []
let passed = 0
async function test(name, fn) {
  try { await fn(); passed++; results.push(`  ok  ${name}`) } catch (e) { results.push(`FALHA ${name}\n      ${e.message}`) }
}

const db = await createDb()
await db.exec(`
  INSERT INTO auth.users VALUES ('${OWNER}', 'dono@x.com');
  INSERT INTO platform_settings (id, billing_enabled, monthly_price) VALUES (true, true, 49.9) ON CONFLICT (id) DO UPDATE SET billing_enabled = true;
  INSERT INTO establishments (id, owner_id, name, slug, whatsapp_number) VALUES ('${EST}', '${OWNER}', 'Loja', 'loja', '11999999999');
  UPDATE establishments SET created_at = now() - interval '40 days', subscription_status = 'trial', timezone = 'America/Sao_Paulo' WHERE id = '${EST}';
`)
const blocked = async () => (await db.query(`SELECT establishment_is_blocked($1) b`, [EST])).rows[0].b
const status = async () => (await as(db, 'authenticated', OWNER, `SELECT * FROM get_my_subscription_status()`)).rows[0]
// Ajustes como servidor: limpa a sessão "logada" deixada pela consulta do dono (senão a
// proteção do banco ignora o dono mudando o próprio prazo, que é o comportamento certo).
const admin = (sql) => db.exec(`SELECT set_config('request.jwt.claim.sub', '', false); SELECT set_config('request.jwt.claim.role', '', false); ${sql}`)
const setTrial = (sql) => admin(`UPDATE establishments SET trial_ends_at = ${sql} WHERE id = '${EST}'`)

await test('vence hoje à noite: ainda vende, sem carência, faixa sabe o vencimento', async () => {
  await setTrial(`now() + interval '1 hour'`)
  assert.equal(await blocked(), false)
  const s = await status()
  assert.equal(s.blocked, false)
  assert.equal(s.in_grace, false)
  assert.ok(s.due_at && s.blocks_at)
  assert.equal(s.auto_renew, false)
})

await test('venceu há 2 dias: em carência, loja continua vendendo', async () => {
  await setTrial(`now() - interval '2 days'`)
  assert.equal(await blocked(), false)
  const s = await status()
  assert.equal(s.in_grace, true)
  assert.ok(new Date(s.blocks_at) > new Date())
})

await test('venceu há 6 dias: bloqueada', async () => {
  await setTrial(`now() - interval '6 days'`)
  assert.equal(await blocked(), true)
  assert.equal((await status()).blocked, true)
})

await test('bloqueio cai às 10h (horário da loja) do 4º dia depois do vencimento', async () => {
  const r = (await db.query(`SELECT subscription_block_at('2026-11-30T00:00:00Z', 'America/Sao_Paulo') b`)).rows[0].b
  assert.equal(new Date(r).toISOString(), '2026-12-03T13:00:00.000Z')
})

await test('cadastro sem teste grátis (campanha que cobra) não tem carência', async () => {
  await admin(`UPDATE establishments SET created_at = now() - interval '2 hours', trial_ends_at = now() - interval '2 hours' WHERE id = '${EST}'`)
  assert.equal(await blocked(), true)
})

await test('isenta e cobrança desligada nunca bloqueiam; assinatura ativa usa o período', async () => {
  await admin(`UPDATE establishments SET subscription_status = 'exempt' WHERE id = '${EST}'`)
  assert.equal(await blocked(), false)
  await admin(`UPDATE establishments SET subscription_status = 'active', created_at = now() - interval '90 days', current_period_end = now() - interval '1 day' WHERE id = '${EST}'`)
  assert.equal(await blocked(), false)
  assert.equal((await status()).in_grace, true)
  await admin(`UPDATE platform_settings SET billing_enabled = false`)
  await admin(`UPDATE establishments SET current_period_end = now() - interval '30 days' WHERE id = '${EST}'`)
  assert.equal(await blocked(), false)
})

console.log(results.join('\n'))
console.log(`\n${passed}/${results.length} testes de vencimento passaram`)
if (passed !== results.length) process.exit(1)
