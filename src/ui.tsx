import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { dueText, dueTone } from './util'

export function Sheet({ title, onClose, children, locked }: { title: string; onClose: () => void; children: ReactNode; locked?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close() }, [])
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); if (!locked) onClose() }}>
      <header className="sheet-head"><h2>{title}</h2><button type="button" className="quiet" onClick={onClose} disabled={locked}>Fechar</button></header>
      {children}
    </dialog>
  )
}

export function Form({ action, onSubmit, children, danger }: { action: string; onSubmit: (f: FormData) => Promise<void>; children: ReactNode; danger?: boolean }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true); setError('')
    try { await onSubmit(f) } catch (x) { setError((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <form className="stack" onSubmit={submit}>
      {children}
      {error && <p className="error" role="alert">{error}</p>}
      <button className={danger ? 'danger' : 'primary'} disabled={busy}>{busy ? 'Aguarde…' : action}</button>
    </form>
  )
}

export function Confirm({ title, text, action, onConfirm, onClose }: { title: string; text: string; action: string; onConfirm: () => Promise<void>; onClose: () => void }) {
  return <Sheet title={title} onClose={onClose}><Form action={action} danger onSubmit={onConfirm}><p>{text}</p></Form></Sheet>
}

export const Due = ({ date }: { date: string | null }) => (date ? <span className={`due ${dueTone(date)}`}>{dueText(date)}</span> : null)

export function CopyField({ label, value, context }: { label: string; value: string; context?: string }) {
  const [state, setState] = useState('')
  async function copy() {
    try { await navigator.clipboard.writeText(value); setState('Copiado') }
    catch { setState('Não copiou') }
    setTimeout(() => setState(''), 1800)
  }
  return (
    <button className="field" onClick={copy} aria-label={`Copiar ${label}: ${value}`}>
      <span className="field-label">{label}{context && ` · ${context}`}</span>
      <span className="field-value">{value}</span>
      <span className="field-action" aria-live="polite">{state || 'Copiar'}</span>
    </button>
  )
}
