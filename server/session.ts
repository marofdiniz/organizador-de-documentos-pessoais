/**
 * E-mail confirmado do dono da sessão, conferido no Netlify Identity, ou null.
 * Não usamos getUser() da @netlify/identity: no servidor ela consulta com o token interno
 * da função, a consulta falha e a resposta vem sem a confirmação do e-mail.
 */
export async function sessionEmail(jwt: string | undefined, siteUrl: string, fetcher: typeof fetch = fetch): Promise<string | null> {
  if (!jwt) return null
  const url = new URL('/.netlify/identity/user', siteUrl)
  url.protocol = 'https:'
  const res = await fetcher(url, { headers: { Authorization: `Bearer ${jwt}` }, signal: AbortSignal.timeout(8000) })
  if (res.status >= 500) throw new Error(`Identity respondeu ${res.status}`)
  if (!res.ok) return null
  const user = await res.json()
  return user?.confirmed_at && typeof user.email === 'string' ? user.email : null
}
