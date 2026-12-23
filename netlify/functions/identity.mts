import type { UserValidateEvent } from '@netlify/functions'
import { getDatabase } from '@netlify/database'
import { isFamily } from '../../server/api.js'

// Impede a criação de contas de quem não está na lista da família.
// A API repete essa checagem a cada pedido.
export default {
  async userValidate(event: UserValidateEvent) {
    if (!(await isFamily(getDatabase().pool, event.user.email, Netlify.env.get('OWNER_EMAIL')))) return event.deny()
  },
}
