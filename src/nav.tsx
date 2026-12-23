import type { ReactNode } from 'react'

/** Enquanto houver trabalho não salvo, `message` pergunta antes de trocar de tela. */
export const guard = { message: '' }

export function go(path: string) {
  if (guard.message && !confirm(guard.message)) return
  guard.message = ''
  history.pushState(null, '', path); dispatchEvent(new PopStateEvent('popstate')); scrollTo(0, 0)
}

export function Link({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  return (
    <a href={to} className={className} onClick={(e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return
      e.preventDefault(); go(to)
    }}>{children}</a>
  )
}
