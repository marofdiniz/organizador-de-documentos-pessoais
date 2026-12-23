import { useState, type FormEvent } from 'react'
import { acceptInvite, login, requestPasswordRecovery, signup, updateUser } from '@netlify/identity'

export type AuthMode = 'login' | 'signup' | 'forgot' | 'recovery' | 'invite'

function explain(e: unknown) {
  const m = e instanceof Error ? e.message : ''
  const s = (e as { status?: number })?.status
  if (/not confirmed/i.test(m)) return 'Confirme seu e-mail primeiro: abra o link que enviamos.'
  if (/invalid|no user found|password/i.test(m) && s !== 422) return 'E-mail ou senha incorretos.'
  if (/already/i.test(m)) return 'Este e-mail já tem conta. Use Entrar.'
  if (s === 404 || /not configured|identity/i.test(m)) return 'O login ainda não foi ativado no Netlify (Project configuration > Identity).'
  if (s === 401 || s === 403 || s === 422) return 'Não foi possível criar a conta. Confira se este e-mail foi adicionado à lista da família.'
  return 'Não foi possível concluir. Tente de novo.'
}

const COPY: Record<AuthMode, [title: string, button: string]> = {
  login: ['Entrar', 'Entrar'],
  signup: ['Criar conta', 'Criar conta'],
  forgot: ['Recuperar senha', 'Enviar link'],
  recovery: ['Escolha uma nova senha', 'Salvar senha'],
  invite: ['Escolha sua senha', 'Concluir cadastro'],
}

export function Auth({ initial, token, note, onDone }: { initial: AuthMode; token?: string; note?: string; onDone: () => void }) {
  const [mode, setMode] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(note ?? '')
  const [info, setInfo] = useState('')
  const go = (m: AuthMode) => { setMode(m); setError(''); setInfo('') }

  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    const f = new FormData(ev.currentTarget)
    const email = String(f.get('email') ?? '').trim(), password = String(f.get('password') ?? '')
    setBusy(true); setError(''); setInfo('')
    try {
      if (mode === 'forgot') {
        await requestPasswordRecovery(email)
        setInfo('Se este e-mail tiver conta, o link de recuperação chega em alguns minutos.')
      } else if (mode === 'signup') {
        const u = await signup(email, password)
        if (u.confirmedAt) onDone()
        else { setMode('login'); setInfo('Conta criada. Abra o link que enviamos por e-mail e depois entre.') }
      } else {
        if (mode === 'login') await login(email, password)
        if (mode === 'recovery') await updateUser({ password })
        if (mode === 'invite') await acceptInvite(token!, password)
        onDone()
      }
    } catch (e) { setError(explain(e)) } finally { setBusy(false) }
  }

  const [title, button] = COPY[mode]
  const needsEmail = mode === 'login' || mode === 'signup' || mode === 'forgot'
  return (
    <main className="auth">
      <p className="brand">Pasta da Família</p>
      <form onSubmit={submit} className="stack">
        <h1>{title}</h1>
        {mode === 'signup' && <p className="muted">Só funciona para e-mails que já estão na lista da família.</p>}
        {needsEmail && <label>E-mail<input name="email" type="email" autoComplete="email" required /></label>}
        {mode !== 'forgot' && (
          <label>Senha
            <input name="password" type="password" required minLength={mode === 'login' ? undefined : 10} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
            {mode !== 'login' && <small className="muted">Pelo menos 10 caracteres.</small>}
          </label>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {info && <p className="info" role="status">{info}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Aguarde…' : button}</button>
      </form>
      {needsEmail && (
        <div className="row">
          {mode !== 'login' && <button className="link" onClick={() => go('login')}>Já tenho conta</button>}
          {mode !== 'signup' && <button className="link" onClick={() => go('signup')}>Criar conta</button>}
          {mode !== 'forgot' && <button className="link" onClick={() => go('forgot')}>Esqueci a senha</button>}
        </div>
      )}
    </main>
  )
}
