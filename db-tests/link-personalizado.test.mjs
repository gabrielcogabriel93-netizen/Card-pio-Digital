// Migration 068: link personalizado (slug) com histórico e telefone do titular.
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
async function rejects(promise, re) {
  try { await promise } catch (e) { if (re && !re.test(e.message)) throw new Error(`erro inesperado: ${e.message}`); return }
  throw new Error('deveria ter falhado')
}

const db = await createDb()
await db.exec(`
  INSERT INTO auth.users VALUES ('${OWNER}', 'dono@x.com'), ('${OTHER}', 'outro@x.com');
  INSERT INTO establishments (id, owner_id, name, slug, whatsapp_number) VALUES
    ('${EST}', '${OWNER}', 'Mega', 'mega', '11999999999'),
    ('${EST2}', '${OTHER}', 'Outra', 'outra', '11888888888');
`)
const owner = (sql, p) => as(db, 'authenticated', OWNER, sql, p)
const other = (sql, p) => as(db, 'authenticated', OTHER, sql, p)
const anon = (sql, p) => as(db, 'anon', null, sql, p)
const slugOf = async (id) => (await db.query('SELECT slug FROM establishments WHERE id = $1', [id])).rows[0].slug

await test('confere o link: formato, reservado, em uso e livre', async () => {
  const check = async (s) => (await owner('SELECT check_store_slug($1) s', [s])).rows[0].s
  assert.equal(await check('ab'), 'curto')
  assert.equal(await check('Pizza Boa'), 'invalido')
  assert.equal(await check('painel'), 'reservado')
  assert.equal(await check('outra'), 'em_uso')
  assert.equal(await check('mega'), 'ok')
  assert.equal(await check('mega-lanches'), 'ok')
  await rejects(anon(`SELECT check_store_slug('x')`), /permission|denied/i)
})

await test('troca o link e o antigo redireciona para o novo', async () => {
  assert.equal((await owner(`SELECT change_store_slug('  Mega-Lanches ') s`)).rows[0].s, 'mega-lanches')
  assert.equal(await slugOf(EST), 'mega-lanches')
  assert.equal((await anon(`SELECT resolve_store_slug('mega') s`)).rows[0].s, 'mega-lanches')
  assert.equal((await anon(`SELECT resolve_store_slug('nada') s`)).rows[0].s, null)
})

await test('outra loja não pega o link antigo nem o atual', async () => {
  await rejects(other(`SELECT change_store_slug('mega')`), /outra loja/)
  await rejects(other(`SELECT change_store_slug('mega-lanches')`), /outra loja/)
  await rejects(other(`SELECT change_store_slug('admin')`), /reservado/)
  await rejects(other(`SELECT change_store_slug('com espaço')`), /minúsculas/)
  assert.equal(await slugOf(EST2), 'outra')
})

await test('cadastro novo com slug antigo de outra loja recebe unique_violation', async () => {
  await rejects(
    db.query(`INSERT INTO establishments (owner_id, name, slug, whatsapp_number) VALUES ('${OTHER}', 'Nova', 'mega', '1')`),
    /slug já usado|duplicate|unique/i
  )
})

await test('troca direta do slug pelo dono é bloqueada (precisa da função)', async () => {
  await rejects(owner(`UPDATE establishments SET slug = 'direto' WHERE id = $1`, [EST]), /Link da loja/)
  assert.equal(await slugOf(EST), 'mega-lanches')
})

await test('voltar ao link antigo funciona e limite de trocas por mês', async () => {
  assert.equal((await owner(`SELECT change_store_slug('mega') s`)).rows[0].s, 'mega')
  assert.equal((await anon(`SELECT resolve_store_slug('mega') s`)).rows[0].s, null)
  assert.equal((await anon(`SELECT resolve_store_slug('mega-lanches') s`)).rows[0].s, 'mega')
  await owner(`SELECT change_store_slug('mega-2')`)
  await owner(`SELECT change_store_slug('mega-3')`)
  await owner(`SELECT change_store_slug('mega-4')`)
  await owner(`SELECT change_store_slug('mega-5')`)
  await rejects(owner(`SELECT change_store_slug('mega-6')`), /5 vezes/)
})

await test('telefone do titular é do dono e salvo pela própria loja', async () => {
  await owner(`UPDATE establishments SET owner_phone = '21988887777' WHERE id = $1`, [EST])
  assert.equal((await db.query('SELECT owner_phone FROM establishments WHERE id = $1', [EST])).rows[0].owner_phone, '21988887777')
  const r = await other(`UPDATE establishments SET owner_phone = '0' WHERE id = $1 RETURNING id`, [EST])
  assert.equal(r.rows.length, 0)
})

console.log(results.join('\n'))
console.log(`\n${passed}/${results.length} testes de link personalizado passaram`)
if (passed !== results.length) process.exit(1)
