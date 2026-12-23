import { unzipSync } from 'fflate'
import { MAX_FILE } from '../shared'

export type Picked = { file: File; path: string }
export const MAX_ZIP = 300 * 1024 * 1024

const MIME: Record<string, string> = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}
const mimeOf = (name: string) => MIME[name.split('.').pop()!.toLowerCase()] ?? ''

/** iPhone e Mac gravam nomes em UTF-8 sem avisar no ZIP; sem isto "Imóveis" vira "ImÃ³veis". */
function zipName(raw: string) {
  let s = raw
  if ([...raw].every((c) => c.charCodeAt(0) < 256))
    try { s = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(raw, (c) => c.charCodeAt(0))) } catch { /* já estava certo */ }
  return s.replace(/\\/g, '/').normalize('NFC')
}

export function readZip(bytes: Uint8Array, zip: string): Picked[] {
  const big: string[] = []
  const entries = unzipSync(bytes, {
    filter: (e) => {
      if (e.name.endsWith('/') || e.name.startsWith('__MACOSX/')) return false
      // Não abre na memória o que seria recusado; fotos grandes ainda podem ser reduzidas.
      if (e.originalSize > MAX_FILE * 2) { big.push(zipName(e.name)); return false }
      return true
    },
  })
  if (big.length) throw new Error(`Há arquivos grandes demais no ZIP: ${big.join(', ')}. Tire-os e tente de novo.`)
  const list = Object.entries(entries).map(([raw, data]) => ({ path: zipName(raw), data }))
  // Sem uma pasta única por fora, o nome do ZIP faz esse papel.
  const roots = new Set(list.map((x) => (x.path.includes('/') ? x.path.split('/')[0] : '')))
  const prefix = roots.size === 1 && !roots.has('') ? '' : zip.replace(/\.zip$/i, '') + '/'
  return list.map(({ path, data }) => {
    const name = path.split('/').pop()!
    return { path: prefix + path, file: new File([data as BlobPart], name, { type: mimeOf(name) }) }
  })
}

/** Junta a seleção do aparelho, abrindo os ZIPs. */
export async function expand(files: File[]): Promise<Picked[]> {
  const out: Picked[] = []
  for (const f of files) {
    if (!/\.zip$/i.test(f.name)) {
      const type = f.type || mimeOf(f.name)
      out.push({ path: (f.webkitRelativePath || f.name).normalize('NFC'), file: type === f.type ? f : new File([f], f.name, { type }) })
      continue
    }
    if (f.size > MAX_ZIP) throw new Error(`“${f.name}” passa de 300 MB. Divida em ZIPs menores.`)
    let bytes: Uint8Array
    try { bytes = new Uint8Array(await f.arrayBuffer()) }
    catch { throw new Error(`Não foi possível ler “${f.name}”. Se estiver no iCloud, abra o app Arquivos e baixe-o primeiro.`) }
    try { out.push(...readZip(bytes, f.name)) }
    catch (e) { throw (e as Error).message.startsWith('Há arquivos') ? e : new Error(`Não foi possível abrir “${f.name}”. O ZIP pode estar incompleto ou ter senha.`) }
  }
  return out
}
