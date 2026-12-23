export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Dias até a data (AAAA-MM-DD), pelo calendário do aparelho. */
export function daysUntil(iso: string, now = new Date()) {
  const [y, m, d] = iso.split('-').map(Number)
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5)
}
export const brDate = (iso: string) => iso.split('-').reverse().join('/')
export function dueText(iso: string, now?: Date) {
  const n = daysUntil(iso, now)
  if (n === 0) return 'Vence hoje'
  if (n === 1) return 'Vence amanhã'
  if (n === -1) return 'Venceu ontem'
  if (n < 0) return n > -60 ? `Venceu há ${-n} dias` : `Venceu em ${brDate(iso)}`
  return n <= 60 ? `Vence em ${n} dias` : `Vence em ${brDate(iso)}`
}
export const dueTone = (iso: string) => { const n = daysUntil(iso); return n < 0 ? 'late' : n <= 60 ? 'soon' : 'ok' }

export const sizeText = (b: number) =>
  b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`

export const safeName = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').trim() || 'documento'

/** Evita nomes repetidos dentro de um pacote: "CNH.pdf", "CNH (2).pdf". */
export function uniqueNames(names: string[]) {
  const used = new Set<string>()
  return names.map((name) => {
    const dot = name.lastIndexOf('.')
    const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
    let out = name
    for (let i = 2; used.has(out.toLowerCase()); i++) out = `${base} (${i})${ext}`
    used.add(out.toLowerCase())
    return out
  })
}
