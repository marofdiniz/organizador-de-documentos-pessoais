import { chunkCount, CHUNK, type FileInfo } from '../shared'

export class ApiError extends Error { constructor(public status: number, m: string) { super(m) } }

async function request(method: string, path: string, body?: BodyInit) {
  let res: Response
  try { res = await fetch(`/api/${path}`, { method, body }) }
  catch { throw new ApiError(0, 'Sem conexão. Verifique a internet e tente de novo.') }
  if (!res.ok) {
    const e = await res.json().catch(() => null)
    throw new ApiError(res.status, e?.error ?? 'Algo falhou no servidor. Tente de novo.')
  }
  return res
}
export const api = async <T = any>(method: string, path: string, body?: unknown): Promise<T> =>
  (await request(method, path, body === undefined ? undefined : JSON.stringify(body))).json()

async function toCanvas(file: Blob, max: number) {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * k)
  canvas.height = Math.round(bmp.height * k)
  const g = canvas.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, canvas.width, canvas.height)
  g.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  return canvas
}
export async function toJpeg(file: Blob, max = 2800, quality = 0.88) {
  const canvas = await toCanvas(file, max)
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality))
  if (!blob) throw new Error('jpeg')
  return { blob, width: canvas.width, height: canvas.height }
}

/** Fotos grandes de celular viram JPEG menores; o resto segue como está. */
async function shrink(file: File) {
  if (!file.type.startsWith('image/') || file.size < 1.5 * 1024 * 1024) return file
  try {
    const { blob } = await toJpeg(file)
    return blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file
  } catch { return file }
}

const cache = new Map<string, Promise<File>>()

export async function upload(documentId: string, original: File) {
  const file = await shrink(original)
  const { id } = await api('POST', `documents/${documentId}/files`, { name: file.name, mime: file.type, size: file.size })
  try {
    for (let n = 0; n < chunkCount(file.size); n++)
      await request('PUT', `files/${id}/chunks/${n}`, await file.slice(n * CHUNK, (n + 1) * CHUNK).arrayBuffer())
    await api('POST', `files/${id}/complete`)
  } catch (e) {
    await api('DELETE', `files/${id}`).catch(() => {})
    throw e
  }
}

export function download(f: FileInfo): Promise<File> {
  let p = cache.get(f.id)
  if (!p) {
    p = (async () => {
      const parts: Blob[] = []
      for (let n = 0; n < chunkCount(f.size); n++) parts.push(await (await request('GET', `files/${f.id}/chunks/${n}`)).blob())
      return new File(parts, f.name, { type: f.mime })
    })()
    cache.set(f.id, p)
    p.catch(() => cache.delete(f.id))
  }
  return p
}
export const clearCache = () => cache.clear()
