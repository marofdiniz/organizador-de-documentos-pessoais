import type { Config, Context } from '@netlify/functions'
import { getDatabase } from '@netlify/database'
import { getStore } from '@netlify/blobs'
import { getUser } from '@netlify/identity'
import { handle } from '../../server/api.js'

export default async (req: Request, context: Context) => {
  const user = await getUser()
  // confirmedAt só vem da consulta ao Identity: sem ela (ou sem e-mail confirmado), não entra.
  const email = user?.confirmedAt ? user.email ?? null : null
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
