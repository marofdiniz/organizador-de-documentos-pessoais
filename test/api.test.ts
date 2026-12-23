import { afterAll, beforeAll, expect, test } from 'vitest'
import { handle } from '../server/api.js'
import { CHUNK } from '../shared.js'
import { local } from '../scripts/local.js'

const O = 'https://app.test'
const OWNER = 'dona@exemplo.com'
let env: Awaited<ReturnType<typeof local>>
beforeAll(async () => { env = await local() })
afterAll(() => env.stop())

async function call(method: string, path: string, body?: unknown, o: { email?: string | null; owner?: string; origin?: string } = {}) {
  const raw = body instanceof Uint8Array
  const res = await handle(
    new Request(`${O}/api/${path}`, {
      method,
      headers: { origin: o.origin ?? O },
      body: body === undefined ? undefined : raw ? (body as BodyInit) : JSON.stringify(body),
    }),
    { db: env.pool, store: env.store, email: o.email === undefined ? OWNER : o.email, ownerEmail: 'owner' in o ? o.owner : OWNER },
  )
  const isJson = res.headers.get('content-type')?.includes('json')
  return { status: res.status, data: isJson ? await res.json() : new Uint8Array(await res.arrayBuffer()) } as { status: number; data: any }
}
const entity = async () => (await call('POST', 'entities', { kind: 'pessoa', name: 'Ana', fields: [{ label: 'CPF', value: '1' }] })).data.id
const doc = async (entity_id: string) => (await call('POST', 'documents', { entity_id, title: 'CNH', expires_on: '2027-01-31' })).data.id

test('barra quem não entrou, quem não é da família e tudo se faltar OWNER_EMAIL', async () => {
  expect((await call('GET', 'all', undefined, { email: null })).status).toBe(401)
  expect((await call('GET', 'all', undefined, { email: 'x@exemplo.com' })).status).toBe(403)
  expect((await call('GET', 'all', undefined, { owner: undefined })).status).toBe(403)
  expect((await call('GET', 'all', undefined, { owner: '', email: '' })).status).toBe(401)
})

test('barra pedidos vindos de outro site', async () => {
  expect((await call('POST', 'entities', { kind: 'pessoa', name: 'X', fields: [] }, { origin: 'https://mau.test' })).status).toBe(403)
})

test('familiar entra depois de adicionado, não gerencia a lista e perde acesso ao ser removido', async () => {
  const email = 'filho@exemplo.com'
  expect((await call('POST', 'members', { email: ' Filho@Exemplo.com ', name: 'Filho' })).status).toBe(201)
  expect((await call('GET', 'all', undefined, { email })).data.me).toEqual({ email, owner: false })
  expect((await call('GET', 'members', undefined, { email })).status).toBe(403)
  expect((await call('POST', 'members', { email: 'z@z.com' }, { email })).status).toBe(403)
  await call('DELETE', `members/${encodeURIComponent(email)}`)
  expect((await call('GET', 'all', undefined, { email })).status).toBe(403)
})

test('arquivo em partes volta idêntico e só aparece depois de concluído', async () => {
  const d = await doc(await entity())
  const bytes = new Uint8Array(CHUNK + 1234).map((_, i) => i % 251)
  const f = (await call('POST', `documents/${d}/files`, { name: 'cnh.pdf', mime: 'application/pdf', size: bytes.length })).data.id
  expect((await call('PUT', `files/${f}/chunks/0`, bytes.slice(0, CHUNK))).status).toBe(200)
  expect((await call('POST', `files/${f}/complete`)).status).toBe(400)
  expect((await call('PUT', `files/${f}/chunks/1`, bytes.slice(CHUNK, CHUNK + 10))).status).toBe(400)
  expect((await call('GET', 'all')).data.files).toHaveLength(0)
  await call('PUT', `files/${f}/chunks/1`, bytes.slice(CHUNK))
  expect((await call('POST', `files/${f}/complete`)).status).toBe(200)
  const got = [(await call('GET', `files/${f}/chunks/0`)).data, (await call('GET', `files/${f}/chunks/1`)).data]
  expect(Buffer.compare(Buffer.concat(got), Buffer.from(bytes))).toBe(0)
  expect((await call('GET', `files/${f}/chunks/0`, undefined, { email: 'x@exemplo.com' })).status).toBe(403)
  expect((await call('PUT', `files/${f}/chunks/0`, bytes.slice(0, CHUNK))).status).toBe(409)
})

test('excluir a pasta apaga documentos e o conteúdo dos arquivos', async () => {
  env.blobs.clear()
  const e = await entity(), d = await doc(e)
  const f = (await call('POST', `documents/${d}/files`, { name: 'a.pdf', mime: 'application/pdf', size: 3 })).data.id
  await call('PUT', `files/${f}/chunks/0`, new Uint8Array([1, 2, 3]))
  await call('POST', `files/${f}/complete`)
  expect(env.blobs.size).toBe(1)
  expect((await call('DELETE', `entities/${e}`)).status).toBe(200)
  expect(env.blobs.size).toBe(0)
  expect((await call('GET', 'all')).data.documents.some((x: any) => x.id === d)).toBe(false)
})

test('valida datas e limites; data não muda por fuso', async () => {
  const e = await entity()
  expect((await call('POST', 'documents', { entity_id: e, title: 'X', expires_on: '2027-02-30' })).status).toBe(400)
  expect((await call('POST', 'documents', { entity_id: e, title: ' ' })).status).toBe(400)
  const d = await doc(e)
  expect((await call('GET', 'all')).data.documents.find((x: any) => x.id === d).expires_on).toBe('2027-01-31')
  expect((await call('POST', `documents/${d}/files`, { name: 'g', mime: 'a/b', size: 26 * 1024 * 1024 })).status).toBe(400)
  expect((await call('DELETE', 'documents/nao-e-uuid')).status).toBe(404)
})
