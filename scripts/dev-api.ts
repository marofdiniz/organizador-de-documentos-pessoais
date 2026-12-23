// API local com um usuário fictício: o Netlify Identity não funciona fora de um deploy.
import { createServer } from 'node:http'
import { handle } from '../server/api.js'
import { local } from './local.js'

const { pool, store } = await local()
createServer(async (req, res) => {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  const request = new Request(`http://${req.headers.host}${req.url}`, {
    method: req.method,
    headers: req.headers as Record<string, string>,
    body: chunks.length ? Buffer.concat(chunks) : undefined,
  })
  const email = 'voce@exemplo.com'
  const out = await handle(request, { db: pool, store, email, ownerEmail: email })
  res.writeHead(out.status, Object.fromEntries(out.headers))
  res.end(Buffer.from(await out.arrayBuffer()))
}).listen(8787, '127.0.0.1', () => console.log('API local em http://127.0.0.1:8787'))
