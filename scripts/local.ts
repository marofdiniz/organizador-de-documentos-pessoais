// Banco e armazenamento locais, usados nos testes e no `npm run dev`. Não vai para produção.
import { NetlifyDB } from '@netlify/database-dev'
import pg from 'pg'
import type { Store } from '../server/api.js'

export async function local() {
  const dev = new NetlifyDB()
  const connectionString = await dev.start()
  await dev.applyMigrations('./netlify/database/migrations')
  const pool = new pg.Pool({ connectionString, max: 1 })
  const blobs = new Map<string, ArrayBuffer>()
  const store: Store = {
    set: async (k, v) => blobs.set(k, v),
    get: async (k) => blobs.get(k) ?? null,
    getMetadata: async (k) => (blobs.has(k) ? {} : null),
    delete: async (k) => blobs.delete(k),
  }
  return { pool, blobs, store, stop: async () => { await pool.end(); await dev.stop() } }
}
