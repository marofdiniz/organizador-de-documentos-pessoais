import type { Config, Context } from '@netlify/functions'
import { getDatabase } from '@netlify/database'
import { getStore } from '@netlify/blobs'
import { handle } from '../../server/api.js'
import { sessionEmail } from '../../server/session.js'

export default async (req: Request, context: Context) => {
  let email: string | null
  try {
    email = await sessionEmail(context.cookies.get('nf_jwt'), context.site.url ?? req.url)
  } catch (e) {
    console.error(e)
    return Response.json({ error: 'Não foi possível conferir seu login agora. Tente de novo.' }, { status: 503 })
  }
  // Blobs são compartilhados entre contextos; previews usam um store próprio.
  const production = context.deploy.context === 'production'
  return handle(req, {
    db: getDatabase().pool,
    store: getStore({ name: production ? 'documentos' : 'documentos-preview', consistency: 'strong' }),
    email,
    ownerEmail: Netlify.env.get('OWNER_EMAIL'),
  })
}

export const config: Config = { path: '/api/*' }
