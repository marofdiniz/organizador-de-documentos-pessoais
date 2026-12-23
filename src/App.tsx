import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { handleAuthCallback, logout, refreshSession, getUser } from '@netlify/identity'
import type { All, Doc, Entity, Field, FileInfo, Kind, Member } from '../shared'
import { MAX_FILE } from '../shared'
import { api, ApiError, clearCache, download, upload } from './api'
import { Auth, type AuthMode } from './Auth'
import { KINDS, KIND_ORDER } from './kinds'
import { canShare, makeZip, mergePdf, save, share } from './pack'
import { Confirm, CopyField, Due, Form, Sheet } from './ui'
import { daysUntil, fold, safeName, sizeText, uniqueNames } from './util'

type Gate = { mode: AuthMode; at?: number; token?: string; note?: string }
const go = (path: string) => { history.pushState(null, '', path); dispatchEvent(new PopStateEvent('popstate')); scrollTo(0, 0) }

function Link({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  return (
    <a href={to} className={className} onClick={(e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return
      e.preventDefault(); go(to)
    }}>{children}</a>
  )
}

export function App() {
  const [data, setData] = useState<All | null>(null)
  const [gate, setGate] = useState<Gate | null>(null)
  const [error, setError] = useState('')
  const [path, setPath] = useState(location.pathname)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [sending, setSending] = useState(false)

  const load = useCallback(async (justLoggedIn = false) => {
    setError('')
    try {
      const all = await api<All>('GET', 'all')
      setData(all); setGate(null)
      setPicked((p) => new Set([...p].filter((id) => all.documents.some((d) => d.id === id))))
    } catch (e) {
      const x = e as ApiError
      if (x.status === 401) { setData(null); setGate({ mode: 'login', at: Date.now(), note: justLoggedIn ? 'Sua senha foi aceita, mas o servidor não reconheceu a sessão. Tente de novo em instantes.' : undefined }) }
      else if (x.status === 403) { setData(null); setGate({ mode: 'login', note: x.message }) }
      else setError(x.message)
    }
  }, [])

  useEffect(() => {
    const pop = () => setPath(location.pathname)
    addEventListener('popstate', pop)
    ;(async () => {
      try {
        const r = await handleAuthCallback()
        if (r?.type === 'invite') return setGate({ mode: 'invite', token: r.token })
        if (r?.type === 'recovery') return setGate({ mode: 'recovery' })
      } catch {
        if (location.hash.includes('token')) {
          history.replaceState(null, '', '/')
          return setGate({ mode: 'login', note: 'Este link expirou ou já foi usado. Entre ou peça outro.' })
        }
      }
      // Renova a sessão antes do primeiro pedido, se o token de 1 hora já venceu.
      try { if (await getUser()) await refreshSession() } catch { /* cai na tela de login */ }
      load()
    })()
    return () => removeEventListener('popstate', pop)
  }, [load])

  async function leave() {
    try { await logout() } catch { /* os cookies são limpos mesmo assim */ }
    clearCache(); setPicked(new Set()); setData(null); history.replaceState(null, '', '/'); setPath('/'); setGate({ mode: 'login' })
  }
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n })

  if (gate) return <Auth key={gate.mode + (gate.at ?? '')} initial={gate.mode} token={gate.token} note={gate.note} onDone={() => { history.replaceState(null, '', '/'); setPath('/'); load(true) }} />
  if (!data) return <main className="auth">{error ? <><p className="error" role="alert">{error}</p><button className="primary" onClick={() => load()}>Tentar de novo</button></> : <p className="muted">Abrindo a pasta…</p>}</main>

  const [, page, id] = path.split('/')
  const entity = page === 'pasta' ? data.entities.find((e) => e.id === id) : undefined
  const doc = page === 'documento' ? data.documents.find((d) => d.id === id) : undefined
  const ctx = { data, load, picked, toggle }
  return (
    <>
      <header className="top">
        <Link to="/" className="brand">Pasta da Família</Link>
        <nav>{data.me.owner && <Link to="/familia">Família</Link>}<button className="link" onClick={leave}>Sair</button></nav>
      </header>
      <main className={picked.size ? 'page with-bar' : 'page'}>
        {error && <p className="error" role="alert">{error}</p>}
        {entity ? <EntityPage key={entity.id} entity={entity} {...ctx} />
          : doc ? <DocPage key={doc.id} doc={doc} {...ctx} />
          : page === 'familia' && data.me.owner ? <Family />
          : page ? <><h1>Não encontrado</h1><p>Este item pode ter sido excluído.</p><Link to="/">Voltar ao início</Link></>
          : <Home {...ctx} />}
      </main>
      {picked.size > 0 && (
        <div className="bar" role="region" aria-label="Documentos separados para envio">
          <span>{picked.size === 1 ? '1 documento separado' : `${picked.size} documentos separados`}</span>
          <button className="link" onClick={() => setPicked(new Set())}>Limpar</button>
          <button className="primary" onClick={() => setSending(true)}>Enviar</button>
        </div>
      )}
      {sending && <Send data={data} ids={[...picked]} onClose={() => setSending(false)} />}
    </>
  )
}

type Ctx = { data: All; load: () => Promise<void>; picked: Set<string>; toggle: (id: string) => void }

function DocRow({ doc, data, picked, toggle, where }: Ctx & { doc: Doc; where?: boolean }) {
  const n = data.files.filter((f) => f.document_id === doc.id).length
  const owner = where && data.entities.find((e) => e.id === doc.entity_id)?.name
  return (
    <li className="doc">
      <Link to={`/documento/${doc.id}`} className="doc-main">
        <strong>{doc.title}</strong>
        <span className="muted">{[owner, n === 0 ? 'sem arquivo' : n === 1 ? '1 arquivo' : `${n} arquivos`].filter(Boolean).join(' · ')}</span>
        <Due date={doc.expires_on} />
      </Link>
      <label className="pick"><input type="checkbox" checked={picked.has(doc.id)} disabled={!n} onChange={() => toggle(doc.id)} aria-label={`Separar ${doc.title} para envio`} /></label>
    </li>
  )
}

function Home(ctx: Ctx) {
  const { data, load } = ctx
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState<Kind | null>(null)
  const due = useMemo(() => data.documents
    .filter((d) => d.expires_on && daysUntil(d.expires_on) <= 60)
    .sort((a, b) => a.expires_on!.localeCompare(b.expires_on!)), [data])

  const words = fold(q).split(/\s+/).filter(Boolean)
  const hit = (...s: string[]) => { const t = fold(s.join(' ')); return words.every((w) => t.includes(w)) }
  const name = (d: Doc) => data.entities.find((e) => e.id === d.entity_id)?.name ?? ''
  const docs = words.length ? data.documents.filter((d) => hit(d.title, d.notes, name(d), ...data.files.filter((f) => f.document_id === d.id).map((f) => f.name))) : []
  const fields = words.length ? data.entities.flatMap((e) => e.fields.filter((f) => hit(f.label, f.value, e.name)).map((f) => ({ ...f, e }))) : []
  const ents = words.length ? data.entities.filter((e) => hit(e.name)) : []

  return (
    <>
      <label className="search"><span className="sr">Buscar</span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar: CNH da Ana, placa, IPTU…" />
      </label>
      {words.length > 0 ? (
        <>
          {!docs.length && !fields.length && !ents.length && <p className="muted">Nada encontrado para “{q}”.</p>}
          {ents.length > 0 && <ul className="folders">{ents.map((e) => <Folder key={e.id} e={e} data={data} />)}</ul>}
          {fields.length > 0 && <section><h2>Dados rápidos</h2><div className="fields">{fields.map((f, i) => <CopyField key={i} label={f.label} value={f.value} context={f.e.name} />)}</div></section>}
          {docs.length > 0 && <section><h2>Documentos</h2><ul className="docs">{docs.map((d) => <DocRow key={d.id} doc={d} where {...ctx} />)}</ul></section>}
        </>
      ) : (
        <>
          {due.length > 0 && <section><h2>Vencimentos</h2><ul className="docs">{due.map((d) => <DocRow key={d.id} doc={d} where {...ctx} />)}</ul></section>}
          {!data.entities.length && <section><h1>Comece criando uma pasta</h1><p>Cada pessoa, imóvel ou veículo tem a sua. Dentro dela ficam os documentos e os números que você mais usa.</p></section>}
          {KIND_ORDER.map((k) => {
            const list = data.entities.filter((e) => e.kind === k)
            return list.length > 0 && <section key={k}><h2>{KINDS[k].many}</h2><ul className="folders">{list.map((e) => <Folder key={e.id} e={e} data={data} />)}</ul></section>
          })}
          <section><h2>Nova pasta</h2><div className="row">{KIND_ORDER.map((k) => <button key={k} onClick={() => setAdding(k)}>{KINDS[k].one}</button>)}</div></section>
        </>
      )}
      {adding && <EntityForm kind={adding} onClose={() => setAdding(null)} onSaved={async (id) => { await load(); go(`/pasta/${id}`) }} />}
    </>
  )
}

function Folder({ e, data }: { e: Entity; data: All }) {
  const n = data.documents.filter((d) => d.entity_id === e.id).length
  return <li className={`folder ${e.kind}`}><Link to={`/pasta/${e.id}`}><strong>{e.name}</strong><span className="muted">{n === 1 ? '1 documento' : `${n} documentos`}</span></Link></li>
}

function EntityForm({ kind, entity, onClose, onSaved }: { kind: Kind; entity?: Entity; onClose: () => void; onSaved: (id: string) => Promise<void> }) {
  const k = KINDS[kind]
  const [fields, setFields] = useState<Field[]>(() => {
    const own = entity?.fields ?? []
    return [...own, ...k.fields.filter((l) => !own.some((f) => f.label === l)).map((label) => ({ label, value: '' }))]
  })
  const set = (i: number, p: Partial<Field>) => setFields((fs) => fs.map((f, j) => (j === i ? { ...f, ...p } : f)))
  return (
    <Sheet title={entity ? 'Editar pasta' : `Nova pasta: ${k.one.toLowerCase()}`} onClose={onClose}>
      <Form action="Salvar pasta" onSubmit={async (f) => {
        const r = await api(entity ? 'PUT' : 'POST', entity ? `entities/${entity.id}` : 'entities', { kind, name: f.get('name'), fields })
        await onSaved(r.id); onClose()
      }}>
        <label>Nome<input name="name" required maxLength={100} defaultValue={entity?.name} placeholder={k.example} autoComplete="off" /></label>
        <fieldset><legend>Dados rápidos</legend>
          <p className="muted">Para copiar com um toque. Deixe em branco o que não quiser guardar.</p>
          {fields.map((f, i) => (
            <div className="pair" key={i}>
              <input aria-label="Nome do dado" value={f.label} maxLength={60} placeholder="Nome do dado" onChange={(e) => set(i, { label: e.target.value })} />
              <input aria-label={f.label || 'Valor'} value={f.value} maxLength={300} autoComplete="off" onChange={(e) => set(i, { value: e.target.value })} />
            </div>
          ))}
          <button type="button" className="link" onClick={() => setFields([...fields, { label: '', value: '' }])}>Adicionar outro dado</button>
        </fieldset>
      </Form>
    </Sheet>
  )
}

function EntityPage({ entity, ...ctx }: Ctx & { entity: Entity }) {
  const { data, load } = ctx
  const [open, setOpen] = useState<'edit' | 'doc' | 'delete' | null>(null)
  const docs = data.documents.filter((d) => d.entity_id === entity.id)
  const close = () => setOpen(null)
  return (
    <>
      <Link to="/" className="back">Início</Link>
      <div className="title"><h1>{entity.name}</h1><button onClick={() => setOpen('edit')}>Editar</button></div>
      <section><h2>Dados rápidos</h2>
        {entity.fields.length ? <div className="fields">{entity.fields.map((f, i) => <CopyField key={i} {...f} />)}</div>
          : <p className="muted">Nenhum ainda. Use Editar para guardar números como {KINDS[entity.kind].fields.slice(0, 2).join(' e ')}.</p>}
      </section>
      <section><div className="title"><h2>Documentos</h2><button className="primary" onClick={() => setOpen('doc')}>Adicionar documento</button></div>
        {docs.length ? <ul className="docs">{docs.map((d) => <DocRow key={d.id} doc={d} {...ctx} />)}</ul> : <p className="muted">Nenhum documento nesta pasta.</p>}
      </section>
      <button className="link delete" onClick={() => setOpen('delete')}>Excluir pasta</button>
      {open === 'edit' && <EntityForm kind={entity.kind} entity={entity} onClose={close} onSaved={load} />}
      {open === 'doc' && <DocForm data={data} entity={entity} onClose={close} onSaved={async (id) => { await load(); go(`/documento/${id}`) }} />}
      {open === 'delete' && <Confirm title={`Excluir ${entity.name}?`} action="Excluir pasta" onClose={close}
        text={docs.length ? `${docs.length === 1 ? 'O documento desta pasta será apagado' : `Os ${docs.length} documentos desta pasta serão apagados`} para toda a família. Não dá para desfazer.` : 'A pasta e os dados rápidos serão apagados para toda a família.'}
        onConfirm={async () => { await api('DELETE', `entities/${entity.id}`); go('/'); await load() }} />}
    </>
  )
}

const ACCEPT = 'image/*,application/pdf,.doc,.docx,.xls,.xlsx'
const picks = (f: FormData) => (f.getAll('files') as File[]).filter((x) => x.size > 0)
/** Envia um por um e devolve os que falharam, para nenhum sumir em silêncio. */
async function sendAll(id: string, files: File[]) {
  const failed: string[] = []
  for (const f of files) {
    // Fotos grandes ainda serão reduzidas; o servidor confere o limite final.
    if (f.size > MAX_FILE && !f.type.startsWith('image/')) { failed.push(`${f.name}: passa de 25 MB.`); continue }
    try { await upload(id, f) } catch (e) { failed.push(`${f.name}: ${(e as Error).message}`) }
  }
  return failed
}

function DocForm({ data, entity, doc, onClose, onSaved }: { data: All; entity: Entity; doc?: Doc; onClose: () => void; onSaved: (id: string) => Promise<void> }) {
  // Se o documento foi criado mas um arquivo falhou, tentar de novo não pode duplicar o documento.
  const [made, setMade] = useState<string | undefined>(doc?.id)
  return (
    <Sheet title={doc ? 'Editar documento' : 'Novo documento'} onClose={() => { if (made && !doc) onSaved(made); onClose() }}>
      <Form action="Salvar documento" onSubmit={async (f) => {
        const input = { entity_id: f.get('entity') ?? entity.id, title: f.get('title'), expires_on: f.get('expires'), notes: f.get('notes') }
        const { id } = await api(made ? 'PUT' : 'POST', made ? `documents/${made}` : 'documents', input)
        setMade(id)
        const failed = doc ? [] : await sendAll(id, picks(f))
        if (failed.length) throw new Error(`O documento foi criado, mas faltou enviar: ${failed.join(' ')} Feche e envie de novo pela tela do documento.`)
        await onSaved(id); onClose()
      }}>
        <label>Nome do documento
          <input name="title" required maxLength={120} defaultValue={doc?.title} list="doc-names" placeholder={`Ex.: ${KINDS[entity.kind].docs[0]}`} autoComplete="off" />
          <datalist id="doc-names">{KINDS[entity.kind].docs.map((d) => <option key={d} value={d} />)}</datalist>
        </label>
        {!doc && <label>Fotos ou PDFs<input name="files" type="file" multiple accept={ACCEPT} /><small className="muted">Frente e verso podem ir juntos. Até 25 MB por arquivo.</small></label>}
        <label>Vencimento (opcional)<input name="expires" type="date" defaultValue={doc?.expires_on ?? ''} /><small className="muted">Aparece na tela inicial a partir de 60 dias antes.</small></label>
        {doc && <label>Pasta<select name="entity" defaultValue={doc.entity_id}>{data.entities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>}
        <label>Observações (opcional)<textarea name="notes" rows={2} maxLength={2000} defaultValue={doc?.notes} /></label>
      </Form>
    </Sheet>
  )
}

function useFiles(files: FileInfo[]) {
  const key = files.map((f) => f.id).join()
  const [state, setState] = useState<{ files: File[] | null; error: string }>({ files: null, error: '' })
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let live = true
    setState({ files: null, error: '' })
    ;(async () => {
      try {
        const out: File[] = []
        for (const f of files) out.push(await download(f))
        if (live) setState({ files: out, error: '' })
      } catch (e) { if (live) setState({ files: null, error: (e as Error).message }) }
    })()
    return () => { live = false }
  }, [key, tries]) // eslint-disable-line
  return { ...state, retry: () => setTries((t) => t + 1) }
}

function Preview({ file }: { file: File }) {
  const [url, setUrl] = useState('')
  const [broken, setBroken] = useState(false)
  // Só imagens comuns e PDF abrem no navegador; outros tipos (ex.: SVG, HTML) só podem ser baixados.
  const image = /^image\/(jpeg|png|webp|gif|heic|heif)$/.test(file.type), pdf = file.type === 'application/pdf'
  useEffect(() => { const u = URL.createObjectURL(file); setUrl(u); return () => URL.revokeObjectURL(u) }, [file])
  if (!url || (!image && !pdf)) return null
  return (
    <a className="preview" href={url} target="_blank" rel="noreferrer">
      {image && !broken ? <img src={url} alt={file.name} onError={() => setBroken(true)} /> : <span>{pdf ? 'Abrir PDF' : 'Abrir imagem'}</span>}
    </a>
  )
}

function ShareButtons({ files }: { files: File[] | null }) {
  const [error, setError] = useState('')
  const shareable = !!files && canShare(files)
  return (
    <>
      <div className="row">
        {(!files || shareable) && <button className="primary" disabled={!files} onClick={() => share(files!).catch((e) => setError(e.message))}>{files ? 'Compartilhar' : 'Preparando…'}</button>}
        <button className={files && !shareable ? 'primary' : ''} disabled={!files} onClick={() => save(files!)}>Baixar</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
}

function DocPage({ doc, ...ctx }: Ctx & { doc: Doc }) {
  const { data, load, picked, toggle } = ctx
  const [open, setOpen] = useState<'edit' | 'delete' | FileInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const entity = data.entities.find((e) => e.id === doc.entity_id)!
  const infos = data.files.filter((f) => f.document_id === doc.id)
  const { files, error: loadError, retry } = useFiles(infos)
  const close = () => setOpen(null)
  return (
    <>
      <Link to={`/pasta/${entity.id}`} className="back">{entity.name}</Link>
      <div className="title"><h1>{doc.title}</h1><button onClick={() => setOpen('edit')}>Editar</button></div>
      <Due date={doc.expires_on} />
      {doc.notes && <p className="notes">{doc.notes}</p>}
      {infos.length > 0 && (loadError
        ? <p className="error" role="alert">{loadError} <button className="link" onClick={retry}>Tentar de novo</button></p>
        : <ShareButtons files={files} />)}
      <section><h2>Arquivos</h2>
        {!infos.length && <p className="muted">Nenhum arquivo ainda.</p>}
        <ul className="files">{infos.map((f, i) => (
          <li key={f.id}>
            {files?.[i] && <Preview file={files[i]} />}
            <div className="file-foot"><span>{f.name}<small className="muted"> {sizeText(f.size)}</small></span><button className="link delete" onClick={() => setOpen(f)}>Excluir</button></div>
          </li>
        ))}</ul>
        {error && <p className="error" role="alert">{error}</p>}
        <label className={`button ${busy ? 'busy' : ''}`}>{busy ? 'Enviando…' : 'Adicionar fotos ou PDFs'}
          <input className="sr" type="file" multiple accept={ACCEPT} disabled={busy} onChange={async (e) => {
            const input = e.currentTarget, list = [...(input.files ?? [])]
            if (!list.length) return
            setBusy(true); setError('')
            const failed = await sendAll(doc.id, list)
            if (failed.length) setError(`Não foi enviado: ${failed.join(' ')}`)
            input.value = ''
            await load(); setBusy(false)
          }} />
        </label>
      </section>
      {infos.length > 0 && <label className="check"><input type="checkbox" checked={picked.has(doc.id)} onChange={() => toggle(doc.id)} />Separar para enviar com outros documentos</label>}
      <button className="link delete" onClick={() => setOpen('delete')}>Excluir documento</button>
      {open === 'edit' && <DocForm data={data} entity={entity} doc={doc} onClose={close} onSaved={load} />}
      {open === 'delete' && <Confirm title={`Excluir ${doc.title}?`} action="Excluir documento" text="O documento e seus arquivos serão apagados para toda a família. Não dá para desfazer." onClose={close}
        onConfirm={async () => { await api('DELETE', `documents/${doc.id}`); go(`/pasta/${entity.id}`); await load() }} />}
      {open && typeof open === 'object' && <Confirm title="Excluir arquivo?" action="Excluir arquivo" text={`“${open.name}” será apagado para toda a família. Não dá para desfazer.`} onClose={close}
        onConfirm={async () => { await api('DELETE', `files/${open.id}`); await load(); close() }} />}
    </>
  )
}

type Format = 'pdf' | 'files' | 'zip'
function Send({ data, ids, onClose }: { data: All; ids: string[]; onClose: () => void }) {
  const list = useMemo(() => ids.map((id) => data.documents.find((d) => d.id === id)).filter((d): d is Doc => !!d), [data, ids.join()]) // eslint-disable-line
  const infos = list.flatMap((d) => data.files.filter((f) => f.document_id === d.id))
  const { files, error: loadError, retry } = useFiles(infos)
  const [format, setFormat] = useState<Format>('pdf')
  const [name, setName] = useState('Documentos')
  const [out, setOut] = useState<File[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    setOut(null); setError('')
    if (!files) return
    let live = true
    const t = setTimeout(async () => {
      try {
        // Nomeia pelo documento e pela pasta, para quem recebe entender o que é.
        const names = uniqueNames(infos.map((f) => {
          const d = list.find((x) => x.id === f.document_id)!
          const e = data.entities.find((x) => x.id === d.entity_id)
          return safeName(`${d.title} - ${e?.name ?? ''}`) + (f.name.match(/\.\w{1,5}$/)?.[0].toLowerCase() ?? '')
        }))
        const named = files.map((f, i) => new File([f], names[i], { type: f.type }))
        const base = safeName(name)
        const r = format === 'pdf' ? [await mergePdf(files, base)] : format === 'zip' ? [await makeZip(named, base)] : named
        if (live) setOut(r)
      } catch (e) { if (live) setError((e as Error).message) }
    }, 300)
    return () => { live = false; clearTimeout(t) }
  }, [files, format, name]) // eslint-disable-line

  const opts: [Format, string, string][] = [
    ['pdf', 'Um PDF só', 'Junta tudo na ordem da lista. Se houver PDF com assinatura digital, ela deixa de valer: prefira separados.'],
    ['files', 'Arquivos separados', 'Um arquivo por foto ou PDF, como foram guardados.'],
    ['zip', 'ZIP', 'Bom para e-mail. Alguns celulares só permitem baixar.'],
  ]
  return (
    <Sheet title="Enviar documentos" onClose={onClose}>
      <div className="stack">
        <ol className="list">{list.map((d) => <li key={d.id}>{d.title} <span className="muted">· {data.entities.find((e) => e.id === d.entity_id)?.name}</span></li>)}</ol>
        <fieldset><legend>Formato</legend>{opts.map(([v, t, h]) => (
          <label className="check" key={v}><input type="radio" name="format" checked={format === v} onChange={() => setFormat(v)} /><span>{t}<small className="muted">{h}</small></span></label>
        ))}</fieldset>
        {format !== 'files' && <label>Nome do arquivo<input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>}
        {loadError && <p className="error" role="alert">{loadError} <button className="link" onClick={retry}>Tentar de novo</button></p>}
        {error ? <p className="error" role="alert">{error}</p> : !loadError && <ShareButtons files={out} />}
        {out && <p className="muted">{sizeText(out.reduce((s, f) => s + f.size, 0))} no total</p>}
      </div>
    </Sheet>
  )
}

function Family() {
  const [members, setMembers] = useState<Member[] | null>(null)
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState<Member | null>(null)
  const [round, setRound] = useState(0)
  const load = useCallback(async () => {
    try { setMembers(await api('GET', 'members')); setError('') } catch (e) { setError((e as Error).message) }
  }, [])
  useEffect(() => { load() }, [load])
  return (
    <>
      <Link to="/" className="back">Início</Link>
      <h1>Família</h1>
      <p>Quem está aqui vê, edita e exclui todos os documentos. Depois de adicionar, peça para a pessoa abrir este site e usar “Criar conta” com o mesmo e-mail.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="docs">{members?.map((m) => (
        <li className="doc" key={m.email}><div className="doc-main"><strong>{m.name || m.email}</strong>{m.name && <span className="muted">{m.email}</span>}</div><button className="link delete" onClick={() => setRemoving(m)}>Remover</button></li>
      ))}</ul>
      {members?.length === 0 && <p className="muted">Por enquanto, só você tem acesso.</p>}
      <section><h2>Adicionar pessoa</h2>
        <Form key={round} action="Adicionar" onSubmit={async (f) => { await api('POST', 'members', { name: f.get('name'), email: f.get('email') }); await load(); setRound((r) => r + 1) }}>
          <label>Nome<input name="name" maxLength={100} autoComplete="off" /></label>
          <label>E-mail<input name="email" type="email" required autoComplete="off" /></label>
        </Form>
      </section>
      {removing && <Confirm title={`Remover ${removing.name || removing.email}?`} action="Remover acesso" text="A pessoa perde o acesso na hora. Os documentos continuam aqui." onClose={() => setRemoving(null)}
        onConfirm={async () => { await api('DELETE', `members/${encodeURIComponent(removing.email)}`); await load(); setRemoving(null) }} />}
    </>
  )
}
