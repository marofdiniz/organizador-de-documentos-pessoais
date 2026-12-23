import { toJpeg } from './api'

const A4 = [595.28, 841.89] as const

/** Junta PDFs e imagens em um PDF. Falha citando o arquivo, em vez de deixar algo de fora. */
export async function mergePdf(files: File[], name: string) {
  const { PDFDocument } = await import('pdf-lib')
  const out = await PDFDocument.create()
  for (const f of files) {
    try {
      if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
        const src = await PDFDocument.load(await f.arrayBuffer())
        for (const p of await out.copyPages(src, src.getPageIndices())) out.addPage(p)
      } else if (f.type.startsWith('image/')) {
        // Passa pelo canvas para respeitar a rotação gravada pela câmera.
        const { blob, width, height } = await toJpeg(f)
        const img = await out.embedJpg(await blob.arrayBuffer())
        const [w, h] = width > height ? [A4[1], A4[0]] : A4
        const k = Math.min((w - 48) / width, (h - 48) / height, 1)
        out.addPage([w, h]).drawImage(img, { x: (w - width * k) / 2, y: (h - height * k) / 2, width: width * k, height: height * k })
      } else throw new Error('tipo')
    } catch {
      throw new Error(`Não dá para juntar “${f.name}” em um PDF (formato não aceito ou arquivo protegido). Use arquivos separados ou ZIP.`)
    }
  }
  return new File([await out.save() as BlobPart], `${name}.pdf`, { type: 'application/pdf' })
}

export async function makeZip(files: File[], name: string) {
  const { zipSync } = await import('fflate')
  const entries: Record<string, Uint8Array> = {}
  for (const f of files) entries[f.name] = new Uint8Array(await f.arrayBuffer())
  return new File([zipSync(entries, { level: 0 }) as BlobPart], `${name}.zip`, { type: 'application/zip' })
}

export const canShare = (files: File[]) => files.length > 0 && !!navigator.canShare?.({ files })
export async function share(files: File[]) {
  try { await navigator.share({ files }) }
  catch (e) { if ((e as Error).name !== 'AbortError') throw new Error('O aparelho não conseguiu compartilhar. Use Baixar.') }
}
export function save(files: File[]) {
  files.forEach((f, i) => setTimeout(() => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(f)
    a.download = f.name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
  }, i * 300))
}
