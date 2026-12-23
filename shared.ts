export const CHUNK = 4 * 1024 * 1024 // cabe no limite de 6 MB (base64) das Functions
export const MAX_FILE = 25 * 1024 * 1024

export type Kind = 'pessoa' | 'imovel' | 'veiculo' | 'outro'
export type Field = { label: string; value: string }
export type Entity = { id: string; kind: Kind; name: string; fields: Field[] }
export type Doc = {
  id: string; entity_id: string; title: string
  expires_on: string | null; notes: string; created_by: string
}
export type FileInfo = { id: string; document_id: string; name: string; mime: string; size: number }
export type Member = { email: string; name: string }
export type Me = { email: string; owner: boolean }
export type All = { me: Me; entities: Entity[]; documents: Doc[]; files: FileInfo[] }

export const chunkCount = (size: number) => Math.ceil(size / CHUNK)
export const chunkSize = (size: number, n: number) => Math.min(CHUNK, size - n * CHUNK)
