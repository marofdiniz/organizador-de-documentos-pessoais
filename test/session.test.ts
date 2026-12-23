import { expect, test } from 'vitest'
import { sessionEmail } from '../server/session.js'

const reply = (status: number, body: unknown = {}) => {
  const calls: [string, any][] = []
  const f = (async (u: URL, o: any) => { calls.push([String(u), o.headers]); return Response.json(body, { status }) }) as unknown as typeof fetch
  return { f, calls }
}
test('consulta o Identity por https com o token da própria sessão', async () => {
  const { f, calls } = reply(200, { email: 'a@b.com', confirmed_at: '2026-12-23T00:00:00Z' })
  expect(await sessionEmail('jwt', 'http://app.test', f)).toBe('a@b.com')
  expect(calls).toEqual([['https://app.test/.netlify/identity/user', { Authorization: 'Bearer jwt' }]])
})
test('recusa sem sessão, com sessão inválida ou e-mail não confirmado', async () => {
  const { f, calls } = reply(200, {})
  expect(await sessionEmail(undefined, 'https://app.test', f)).toBeNull()
  expect(calls).toHaveLength(0)
  expect(await sessionEmail('x', 'https://app.test', reply(401).f)).toBeNull()
  expect(await sessionEmail('x', 'https://app.test', reply(200, { email: 'a@b.com' }).f)).toBeNull()
  await expect(sessionEmail('x', 'https://app.test', reply(502).f)).rejects.toThrow()
})
