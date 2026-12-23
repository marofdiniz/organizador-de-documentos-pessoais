import { CHUNK, MAX_FILE, chunkCount, chunkSize } from '../shared.js'

export type Db = { query(sql: string, params?: unknown[]): Promise<{ rows: any[] }> }
export type Store = {
  set(key: string, data: ArrayBuffer): Promise<unknown>
  get(key: string, opts: { type: 'arrayBuffer' }): Promise<ArrayBuffer | null>
  getMetadata(key: string): Promise<unknown | null>
  delete(key: string): Promise<unknown>
}
export type Deps = {
  db: Db
  store: Store
  /** E-mail já verificado pelo Identity, ou null. */
  email: string | null
  ownerEmail: string | undefined
}

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message) }
}
const bad = (m: string) => new HttpError(400, m)

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const KINDS = ['pessoa', 'imovel', 'veiculo', 'outro']
const norm = (e: string | null | undefined) => (e ?? '').trim().toLowerCase()

/** Decide quem é da família. Sem OWNER_EMAIL configurado, ninguém entra. */
export async function isFamily(db: Db, email: string | null | undefined, ownerEmail: string | undefined) {
  const e = norm(email), owner = norm(ownerEmail)
  if (!e || !owner) return false
  if (e === owner) return true
  return (await db.query('SELECT 1 FROM members WHERE email = $1', [e])).rows.length > 0
}

function text(v: unknown, label: string, max: number, required = true): string {
  if (v == null && !required) return ''
  if (typeof v !== 'string') throw bad(`${label}: valor inválido.`)
  const t = v.trim()
  if (required && !t) throw bad(`${label}: preencha este campo.`)
  if (t.length > max) throw bad(`${label}: use no máximo ${max} caracteres.`)
  return t
}

function date(v: unknown): string | null {
  if (v == null || v === '') return null
  const d = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v + 'T00:00:00Z') : null
  if (!d || isNaN(+d) || d.toISOString().slice(0, 10) !== v) throw bad('Vencimento: data inválida.')
  return v as string
}

function entityInput(b: any) {
  if (!KINDS.includes(b.kind)) throw bad('Tipo de pasta inválido.')
  if (!Array.isArray(b.fields) || b.fields.length > 40) throw bad('Dados rápidos inválidos.')
  const fields = b.fields
    .map((f: any) => ({ label: text(f?.label, 'Nome do dado', 60, false), value: text(f?.value, 'Dado', 300, false) }))
    .filter((f: any) => f.value)
  if (fields.some((f: any) => !f.label)) throw bad('Dê um nome a cada dado rápido.')
  return [b.kind, text(b.name, 'Nome', 100), JSON.stringify(fields)]
}

async function body(req: Request): Promise<any> {
  const b = await req.json().catch(() => null)
  if (!b || typeof b !== 'object') throw bad('Pedido inválido.')
  return b
}

async function one(db: Db, sql: string, params: unknown[]) {
  const row = (await db.query(sql, params)).rows[0]
  if (!row) throw new HttpError(404, 'Não encontrado. Pode ter sido excluído por outra pessoa.')
  return row
}

const key = (id: string, n: number) => `${id}/${n}`

async function wipe(store: Store, files: { id: string; size: number }[]) {
  // Apaga o conteúdo antes do registro: se falhar, dá para tentar de novo.
  for (const f of files)
    for (let n = 0; n < chunkCount(f.size); n++) await store.delete(key(f.id, n))
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  try {
    return await route(req, deps)
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status)
    console.error(e)
    return json({ error: 'Algo falhou no servidor. Tente de novo.' }, 500)
  }
}

async function route(req: Request, { db, store, email: rawEmail, ownerEmail }: Deps): Promise<Response> {
  const url = new URL(req.url)
  const m = req.method
  if (m !== 'GET' && req.headers.get('origin') !== url.origin) throw new HttpError(403, 'Origem não permitida.')

  const email = norm(rawEmail)
  if (!email) throw new HttpError(401, 'Entre na sua conta.')
  if (!(await isFamily(db, email, ownerEmail))) throw new HttpError(403, 'Este e-mail não está na lista da família.')
  const owner = email === norm(ownerEmail)

  const [a, id, b, c] = url.pathname.replace(/^\/api\//, '').split('/')
  if (a !== 'members' && id && !UUID.test(id)) throw new HttpError(404, 'Não encontrado.')
  const is = (method: string, pattern: string) =>
    m === method && pattern === [a, id && ':id', b, c && ':n'].filter(Boolean).join('/')

  if (is('GET', 'all')) {
    const [e, d, f] = await Promise.all([
      db.query('SELECT id, kind, name, fields FROM entities ORDER BY created_at'),
      db.query('SELECT id, entity_id, title, expires_on::text, notes, created_by FROM documents ORDER BY lower(title)'),
      db.query('SELECT id, document_id, name, mime, size FROM files WHERE ready ORDER BY created_at, id'),
    ])
    return json({ me: { email, owner }, entities: e.rows, documents: d.rows, files: f.rows })
  }

  // Pastas
  if (is('POST', 'entities'))
    return json(await one(db, 'INSERT INTO entities (kind, name, fields) VALUES ($1, $2, $3) RETURNING id', entityInput(await body(req))), 201)
  if (is('PUT', 'entities/:id'))
    return json(await one(db, 'UPDATE entities SET kind = $1, name = $2, fields = $3 WHERE id = $4 RETURNING id', [...entityInput(await body(req)), id]))
  if (is('DELETE', 'entities/:id')) {
    const { rows } = await db.query('SELECT f.id, f.size FROM files f JOIN documents d ON d.id = f.document_id WHERE d.entity_id = $1', [id])
    await wipe(store, rows)
    return json(await one(db, 'DELETE FROM entities WHERE id = $1 RETURNING id', [id]))
  }

  // Documentos
  const docInput = (x: any) => {
    if (!UUID.test(x.entity_id)) throw bad('Escolha uma pasta.')
    return [x.entity_id, text(x.title, 'Nome do documento', 120), date(x.expires_on), text(x.notes, 'Observações', 2000, false)]
  }
  if (is('POST', 'documents')) {
    const v = docInput(await body(req))
    await one(db, 'SELECT id FROM entities WHERE id = $1', [v[0]])
    return json(await one(db, 'INSERT INTO documents (entity_id, title, expires_on, notes, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id', [...v, email]), 201)
  }
  if (is('PUT', 'documents/:id')) {
    const v = docInput(await body(req))
    await one(db, 'SELECT id FROM entities WHERE id = $1', [v[0]])
    return json(await one(db, 'UPDATE documents SET entity_id = $1, title = $2, expires_on = $3, notes = $4 WHERE id = $5 RETURNING id', [...v, id]))
  }
  if (is('DELETE', 'documents/:id')) {
    await wipe(store, (await db.query('SELECT id, size FROM files WHERE document_id = $1', [id])).rows)
    return json(await one(db, 'DELETE FROM documents WHERE id = $1 RETURNING id', [id]))
  }

  // Arquivos: criar registro -> enviar partes -> concluir
  if (is('POST', 'documents/:id/files')) {
    const x = await body(req)
    if (!Number.isInteger(x.size) || x.size < 1) throw bad('O arquivo está vazio.')
    if (x.size > MAX_FILE) throw bad('O arquivo passa de 25 MB.')
    await one(db, 'SELECT id FROM documents WHERE id = $1', [id])
    const mime = typeof x.mime === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(x.mime) ? x.mime : 'application/octet-stream'
    return json(await one(db, 'INSERT INTO files (document_id, name, mime, size) VALUES ($1, $2, $3, $4) RETURNING id', [id, text(x.name, 'Nome do arquivo', 200), mime, x.size]), 201)
  }
  if (a === 'files' && id && b === 'chunks' && c) {
    const f = await one(db, 'SELECT id, size, ready FROM files WHERE id = $1', [id])
    const n = /^\d{1,2}$/.test(c) ? Number(c) : -1
    if (n < 0 || n >= chunkCount(f.size)) throw new HttpError(404, 'Não encontrado.')
    if (m === 'PUT') {
      if (f.ready) throw new HttpError(409, 'Este arquivo já foi enviado.')
      const data = await req.arrayBuffer()
      if (data.byteLength > CHUNK || data.byteLength !== chunkSize(f.size, n)) throw bad('O envio chegou incompleto. Tente de novo.')
      await store.set(key(f.id, n), data)
      return json({ ok: true })
    }
    if (m === 'GET') {
      const data = f.ready ? await store.get(key(f.id, n), { type: 'arrayBuffer' }) : null
      if (!data) throw new HttpError(404, 'O conteúdo deste arquivo não foi encontrado.')
      return new Response(data, {
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': 'attachment',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, no-store',
        },
      })
    }
  }
  if (is('POST', 'files/:id/complete')) {
    const f = await one(db, 'SELECT id, size FROM files WHERE id = $1', [id])
    for (let n = 0; n < chunkCount(f.size); n++)
      if (!(await store.getMetadata(key(f.id, n)))) throw bad('O envio ficou incompleto. Tente de novo.')
    return json(await one(db, 'UPDATE files SET ready = true WHERE id = $1 RETURNING id', [id]))
  }
  if (is('DELETE', 'files/:id')) {
    const f = await one(db, 'SELECT id, size FROM files WHERE id = $1', [id])
    await wipe(store, [f])
    return json(await one(db, 'DELETE FROM files WHERE id = $1 RETURNING id', [id]))
  }

  // Família: só quem criou o app convida ou remove
  if (a === 'members' && !b) {
    if (!owner) throw new HttpError(403, 'Só quem administra o app pode mudar a lista da família.')
    if (m === 'GET' && !id) return json((await db.query('SELECT email, name FROM members ORDER BY created_at')).rows)
    if (m === 'POST' && !id) {
      const x = await body(req)
      const e = norm(text(x.email, 'E-mail', 200))
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw bad('E-mail inválido.')
      await db.query('INSERT INTO members (email, name) VALUES ($1, $2) ON CONFLICT (email) DO UPDATE SET name = excluded.name', [e, text(x.name, 'Nome', 100, false)])
      return json({ ok: true }, 201)
    }
    if (m === 'DELETE' && id) {
      await db.query('DELETE FROM members WHERE email = $1', [norm(decodeURIComponent(id))])
      return json({ ok: true })
    }
  }
  throw new HttpError(404, 'Não encontrado.')
}
