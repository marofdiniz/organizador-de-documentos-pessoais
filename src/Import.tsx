import { useEffect, useMemo, useRef, useState } from 'react'
import { MAX_FILE, type All, type Kind } from '../shared'
import { api, ApiError, upload } from './api'
import { guessFolders, guessTitle, rejectReason, type NewFolder } from './guess'
import { KINDS, KIND_ORDER } from './kinds'
import { guard, Link } from './nav'
import { expand, type Picked } from './pick'
import { fold } from './util'

const IPHONE = /iPhone|iPad/.test(navigator.userAgent)

type Row = { key: string; file: File; path: string; folder: string; title: string; expires: string; include: boolean; error: string }
const base = (n: string) => fold(n.replace(/\.[^.]+$/, ''))
const same = (a: string, b: string) => fold(a.trim()) === fold(b.trim())

function Thumb({ file }: { file: File }) {
  const [url, setUrl] = useState('')
  const [broken, setBroken] = useState(false)
  useEffect(() => { const u = URL.createObjectURL(file); setUrl(u); return () => URL.revokeObjectURL(u) }, [file])
  const pdf = file.type === 'application/pdf', image = /^image\/(jpeg|png|webp|gif|heic|heif)$/.test(file.type)
  if (!url || (!pdf && !image)) return <span className="thumb muted">{file.name.split('.').pop()?.toUpperCase()}</span>
  return (
    <a className="thumb" href={url} target="_blank" rel="noreferrer" aria-label={`Abrir ${file.name}`}>
      {image && !broken ? <img src={url} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} /> : pdf ? 'Abrir PDF' : 'Abrir'}
    </a>
  )
}

export function Import({ data, load }: { data: All; load: () => Promise<void> }) {
  const [rows, setRows] = useState<Row[]>([])
  const [folders, setFolders] = useState<NewFolder[]>([])
  const [skipped, setSkipped] = useState<string[]>([])
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [saved, setSaved] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reading, setReading] = useState(false)
  // O que já foi criado nesta importação: tentar de novo não pode duplicar.
  const made = useRef({ folders: new Map<string, string>(), docs: new Map<string, string>() })
  const seq = useRef(0)
  const dirInput = useRef<HTMLInputElement>(null)
  const hasDir = 'webkitdirectory' in document.createElement('input')
  useEffect(() => { dirInput.current?.setAttribute('webkitdirectory', '') }, [])

  const busy = !!progress
  useEffect(() => {
    guard.message = busy ? 'A importação ainda está em andamento. Sair mesmo assim?' : rows.length ? 'Os arquivos desta lista ainda não foram salvos. Sair mesmo assim?' : ''
    const stop = (e: BeforeUnloadEvent) => { if (guard.message) e.preventDefault() }
    addEventListener('beforeunload', stop)
    return () => { guard.message = ''; removeEventListener('beforeunload', stop) }
  }, [busy, rows.length])

  /** Documento do app com a mesma pasta e o mesmo nome. */
  const existingDoc = (r: Row) => data.documents.find((d) => d.entity_id === r.folder && same(d.title, r.title))
  const alreadyIn = (r: Row) => { const d = existingDoc(r); return !!d && data.files.some((f) => f.document_id === d.id && base(f.name) === base(r.file.name)) }

  async function choose(input: HTMLInputElement) {
    const list = [...(input.files ?? [])]
    setError(''); setNotice(''); setSaved(0); setReading(true)
    try { add(await expand(list)) }
    catch (e) { setError((e as Error).message) }
    finally { input.value = ''; setReading(false) }
  }

  function add(list: Picked[]) {
    const out: string[] = []
    let files: Picked[] = []
    let listed = 0
    for (const x of list) {
      // Pastas ocultas (ex.: .git) também ficam de fora.
      const why = /(^|\/)\./.test(x.path) ? null : rejectReason(x.file, MAX_FILE)
      if (why) out.push(`${x.path}: ${why}`)
      else if (why === '') {
        if (rows.some((r) => r.path === x.path && r.file.size === x.file.size)) listed++
        else files.push(x)
      }
    }
    files = files.sort((a, b) => a.path.localeCompare(b.path, 'pt-BR', { numeric: true }))
    const known = [...data.entities.map((e) => ({ key: e.id, name: e.name })), ...folders]
    const g = guessFolders(files.map((x) => x.path), known)
    const fresh = files.map(({ file, path }, i) => {
      const r: Row = { key: String(++seq.current), file, path, folder: g.chosen[i], title: guessTitle(path), expires: '', include: true, error: '' }
      return { ...r, include: !alreadyIn(r) }
    })
    setFolders([...folders, ...g.created])
    setRows([...rows, ...fresh])
    setSkipped(out)
    // Nunca deixar a escolha sem resposta.
    if (!list.length) setNotice(`O aparelho não entregou nenhum arquivo. A pasta pode estar vazia ou ainda não ter sido baixada.${IPHONE ? ' No iPhone, use o ZIP, como explicado acima.' : ''}`)
    else if (!fresh.length) setNotice(listed ? 'Estes arquivos já estão na lista.' : 'Nenhum documento aceito nesta seleção. O app aceita fotos, PDF, Word e Excel.')
    else if (fresh.every((r) => !r.include)) setNotice('Estes arquivos parecem já estar no app, por isso vieram desmarcados. Marque os que quiser importar de novo.')
  }

  const set = (key: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p, error: p.error ?? '' } : r)))
  const setFolder = (key: string, p: Partial<NewFolder>) => setFolders((fs) => fs.map((f) => (f.key === key ? { ...f, ...p } : f)))
  const active = rows.filter((r) => r.include)
  const used = folders.filter((f) => active.some((r) => r.folder === f.key))
  const missing = active.filter((r) => !r.folder || !r.title.trim()).length
  const docCount = useMemo(() => new Set(active.map((r) => `${r.folder}|${fold(r.title.trim())}`)).size, [rows]) // eslint-disable-line

  async function run() {
    if (used.some((f) => !f.name.trim())) return setError('Dê um nome a cada pasta nova.')
    setError(''); setNotice(''); setSaved(0); setProgress({ done: 0, total: active.length })
    let ok = 0
    const done = new Set<string>()
    for (const [i, r] of active.entries()) {
      try {
        const nf = folders.find((f) => f.key === r.folder)
        let entity = nf ? made.current.folders.get(nf.key) : r.folder
        if (!entity) {
          entity = (await api('POST', 'entities', { kind: nf!.kind, name: nf!.name, fields: [] })).id as string
          made.current.folders.set(nf!.key, entity)
        }
        const k = `${entity}|${fold(r.title.trim())}`
        let doc = made.current.docs.get(k) ?? existingDoc(r)?.id
        if (!doc) {
          const expires = active.find((x) => x.folder === r.folder && same(x.title, r.title) && x.expires)?.expires ?? ''
          doc = (await api('POST', 'documents', { entity_id: entity, title: r.title, expires_on: expires, notes: '' })).id as string
        }
        made.current.docs.set(k, doc)
        await upload(doc, r.file)
        ok++; done.add(r.key)
      } catch (e) {
        const x = e as ApiError
        set(r.key, { error: e instanceof ApiError ? x.message : 'Não foi possível ler este arquivo. Se estiver no iCloud, abra o app Arquivos e baixe-o primeiro.' })
        // Sem internet ou sem sessão, os próximos falhariam igual.
        if (x.status === 0 || x.status === 401) { setError(`${x.message} O que já foi enviado está salvo; o resto continua na lista.`); break }
      }
      setProgress({ done: i + 1, total: active.length })
    }
    await load()
    // Pastas recém-criadas passam a ser pastas comuns; as linhas que sobraram apontam para elas.
    const ids = made.current.folders
    setFolders((fs) => fs.filter((f) => !ids.has(f.key)))
    setRows((rs) => rs.filter((r) => !done.has(r.key)).map((r) => ({ ...r, folder: ids.get(r.folder) ?? r.folder })))
    setSaved(ok); setProgress(null)
  }

  return (
    <>
      <Link to="/" className="back">Início</Link>
      <h1>Importar vários arquivos</h1>
      <p>O app sugere a pasta e o documento pelo nome de cada arquivo. Nada é salvo antes de você conferir.</p>
      {IPHONE && <p>No iPhone, o jeito mais seguro de trazer uma pasta é em ZIP: no app Arquivos, segure o dedo na pasta e toque em <strong>Comprimir</strong>. Depois, toque em “Escolher arquivos ou ZIP” e escolha o arquivo .zip.</p>}
      <div className="row">
        <label className={`button ${busy || reading ? 'busy' : ''}`}>Escolher arquivos ou ZIP<input className="sr" type="file" multiple disabled={busy || reading} accept="image/*,application/pdf,.zip,application/zip,.doc,.docx,.xls,.xlsx" onChange={(e) => choose(e.target)} /></label>
        {hasDir && <label className={`button ${busy || reading ? 'busy' : ''}`}>Escolher uma pasta<input ref={dirInput} className="sr" type="file" multiple disabled={busy || reading} onChange={(e) => choose(e.target)} /></label>}
      </div>
      {reading && <p className="info" role="status">Lendo os arquivos…</p>}
      {notice && <p className="info" role="status">{notice}</p>}
      {saved > 0 && <p className="info" role="status">{saved === 1 ? '1 arquivo importado.' : `${saved} arquivos importados.`} {!rows.length && <Link to="/">Ver no início</Link>}</p>}
      {skipped.length > 0 && <details><summary>{skipped.length === 1 ? '1 arquivo ficou de fora' : `${skipped.length} arquivos ficaram de fora`}</summary><ul>{skipped.map((s) => <li key={s} className="muted">{s}</li>)}</ul></details>}

      {rows.length > 0 && (
        <fieldset disabled={busy} className="import">
          <section>
            <h2>Pastas novas</h2>
            {used.length > 0 && <p className="muted">Serão criadas ao importar. Corrija o nome e o tipo, se precisar.</p>}
            {folders.map((f) => (
              <div className="pair" key={f.key}>
                <input aria-label="Nome da pasta nova" value={f.name} maxLength={100} placeholder="Nome da pasta" onChange={(e) => setFolder(f.key, { name: e.target.value })} />
                <select aria-label={`Tipo da pasta ${f.name}`} value={f.kind} onChange={(e) => setFolder(f.key, { kind: e.target.value as Kind })}>{KIND_ORDER.map((k) => <option key={k} value={k}>{KINDS[k].one}</option>)}</select>
              </div>
            ))}
            <button type="button" className="link start" onClick={() => setFolders([...folders, { key: `new:+${++seq.current}`, name: '', kind: 'pessoa' }])}>Criar outra pasta</button>
          </section>
          <section>
            <h2>Arquivos</h2>
            <p className="muted">Arquivos com a mesma pasta e o mesmo nome de documento ficam juntos, como frente e verso.</p>
            <ul className="imports">{rows.map((r) => {
              const kind = folders.find((f) => f.key === r.folder)?.kind ?? data.entities.find((e) => e.id === r.folder)?.kind
              return (
                <li key={r.key} className={r.include ? '' : 'off'}>
                  <label className="check path"><input type="checkbox" checked={r.include} onChange={(e) => set(r.key, { include: e.target.checked })} /><span>{r.path}</span></label>
                  <Thumb file={r.file} />
                  <div className="import-fields">
                    <label>Pasta<select value={r.folder} disabled={!r.include} onChange={(e) => set(r.key, { folder: e.target.value })}>
                      <option value="">Escolha…</option>
                      {data.entities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                      {folders.map((f) => <option key={f.key} value={f.key}>{f.name || 'Sem nome'} (nova)</option>)}
                    </select></label>
                    <label>Documento<input value={r.title} disabled={!r.include} maxLength={120} list={`docs-${kind ?? 'outro'}`} placeholder="Que documento é?" autoComplete="off" onChange={(e) => set(r.key, { title: e.target.value })} /></label>
                    <label>Vencimento (opcional)<input type="date" value={r.expires} disabled={!r.include || !!existingDoc(r)} onChange={(e) => set(r.key, { expires: e.target.value })} /></label>
                  </div>
                  {r.error ? <p className="error" role="alert">{r.error}</p>
                    : alreadyIn(r) ? <p className="muted">Um arquivo com este nome já está em “{r.title}”.</p>
                    : existingDoc(r) ? <p className="muted">“{r.title}” já existe nesta pasta. O arquivo será adicionado a ele.</p> : null}
                </li>
              )
            })}</ul>
            {KIND_ORDER.map((k) => <datalist key={k} id={`docs-${k}`}>{KINDS[k].docs.map((d) => <option key={d} value={d} />)}</datalist>)}
          </section>
        </fieldset>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {rows.length > 0 && (
        <div className="stack">
          {missing > 0 && <p className="muted">{missing === 1 ? 'Falta escolher a pasta ou o documento de 1 arquivo.' : `Falta escolher a pasta ou o documento de ${missing} arquivos.`} Desmarque o que não quiser importar.</p>}
          {progress && <progress value={progress.done} max={progress.total} aria-label="Andamento da importação" />}
          <button className="primary" disabled={busy || !active.length || missing > 0} onClick={run}>
            {progress ? `Enviando ${Math.min(progress.done + 1, progress.total)} de ${progress.total}… Não feche esta tela` : `Importar ${active.length === 1 ? '1 arquivo' : `${active.length} arquivos`} em ${docCount === 1 ? '1 documento' : `${docCount} documentos`}`}
          </button>
        </div>
      )}
    </>
  )
}
