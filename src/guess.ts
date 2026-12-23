import type { Kind } from '../shared'
import { fold } from './util'

const words = (s: string) => fold(s.replace(/([a-zà-ú])([A-Z])/g, '$1 $2')).replace(/[^a-z0-9]+/g, ' ').trim()
const SMALL = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'no', 'na'])
const significant = (s: string) => words(s).split(' ').filter((w) => w && !SMALL.has(w))

// Do mais específico para o mais genérico: a primeira regra que casar vence.
const TYPES: [RegExp, string, Kind?][] = [
  [/\b(cnh|habilitacao)\b/, 'CNH', 'pessoa'],
  [/\b(passaporte|passport)\b/, 'Passaporte', 'pessoa'],
  [/\bnascimento\b/, 'Certidão de nascimento', 'pessoa'],
  [/\bcasamento\b/, 'Certidão de casamento', 'pessoa'],
  [/\b(titulo( de)? eleitor|eleitor)\b/, 'Título de eleitor', 'pessoa'],
  [/\b(comprovante (de )?(residencia|endereco)|residencia)\b/, 'Comprovante de residência', 'pessoa'],
  [/\b(vacina|vacinas|vacinacao)\b/, 'Carteira de vacinação', 'pessoa'],
  [/\b(plano (de )?saude|carteirinha|convenio)\b/, 'Carteirinha do plano de saúde', 'pessoa'],
  [/\b(crlv|crlve|licenciamento)\b/, 'CRLV', 'veiculo'],
  [/\b(crv|atpv|atpve)\b/, 'CRV / ATPV-e', 'veiculo'],
  [/\bipva\b/, 'IPVA', 'veiculo'],
  [/\biptu\b/, 'IPTU', 'imovel'],
  [/\bescritura\b/, 'Escritura', 'imovel'],
  [/\bmatricula\b/, 'Matrícula', 'imovel'],
  [/\b(aluguel|locacao)\b/, 'Contrato de aluguel', 'imovel'],
  [/\bcompra e? ?venda\b/, 'Contrato de compra e venda', 'imovel'],
  [/\bseguro residencial\b/, 'Seguro residencial', 'imovel'],
  [/\b(luz|energia)\b/, 'Conta de luz', 'imovel'],
  [/\b(conta (de )?agua|agua)\b/, 'Conta de água', 'imovel'],
  [/\bplanta\b/, 'Planta', 'imovel'],
  [/\b(apolice|seguro)\b/, 'Apólice do seguro'],
  [/\b(nota fiscal|nf|nfe)\b/, 'Nota fiscal'],
  [/\b(rg|identidade)\b/, 'RG', 'pessoa'],
  [/\bcpf\b/, 'CPF', 'pessoa'],
  [/\b(manual|garantia)\b/, 'Garantia'],
  [/\bcertificado\b/, 'Certificado'],
  [/\brecibo\b/, 'Recibo'],
  [/\bcontrato\b/, 'Contrato'],
]
const typeOf = (s: string) => { const w = words(s); return TYPES.find(([re]) => re.test(w)) }

const KIND_DIRS: [RegExp, Kind][] = [
  [/^(pessoas?|pessoais|familia|familiares|(documentos|docs) (pessoais|(da )?familia))$/, 'pessoa'],
  [/^(imove(l|is)|casas|apartamentos|(documentos|docs) (dos? )?imove(l|is))$/, 'imovel'],
  [/^(carros?|veiculos?|motos?|(documentos|docs) (dos? )?(carros?|veiculos?))$/, 'veiculo'],
]
const GENERIC = /^(documentos?|docs|arquivos?|downloads?|digitaliza(dos|coes)|scans?|scanner|fotos?|imagens|pdfs?|outros|diversos|geral|backup|importantes?|antigos?|nova pasta|desktop|area de trabalho|onedrive|google drive|drive|dropbox|icloud|dcim|camera|[\d ]+)$/

const stem = (name: string) => name.replace(/\.[^.]+$/, '')
const JUNK = /\b(img|image|imagem|dsc|dscn|pxl|scan|scanned|scanner|digitalizacao|digitalizar|documento|doc|file|arquivo|foto|photo|screenshot|captura( de tela)?|whats ?app|wa|at|am|pm|frente|verso|copia|copy|novo|nova|final|pagina|pag|cam ?scanner|adobe)\b/g

export function guessTitle(path: string) {
  const parts = path.split('/')
  const name = stem(parts.pop()!)
  const byName = typeOf(name)
  if (byName) return byName[1]
  const byDir = [...parts].reverse().map(typeOf).find(Boolean)
  if (byDir) return byDir[1]
  // Nome de câmera ou scanner não diz nada: melhor pedir do que inventar.
  if (!words(name).replace(JUNK, ' ').replace(/\b\w*\d\w*\b/g, ' ').replace(/[^a-z]/g, '').trim()) return ''
  const t = name.replace(/[_]+/g, ' ').replace(/\s*\(\d+\)\s*$/, '').replace(/\s+/g, ' ').trim()
  return (t[0].toUpperCase() + t.slice(1)).slice(0, 120)
}

type Named = { key: string; name: string }
const subset = (a: string[], b: string[]) => a.length > 0 && a.every((w) => b.includes(w))
const only = <T,>(xs: T[]) => (xs.length === 1 ? xs[0] : undefined)

function byDir(dir: string, list: Named[]) {
  const d = significant(dir)
  return list.find((e) => words(e.name) === words(dir))
    ?? only(list.filter((e) => { const n = significant(e.name); return subset(d, n) || subset(n, d) }))
}
function byText(text: string, list: Named[]) {
  const t = significant(text)
  return only(list.filter((e) => subset(significant(e.name), t)))
    ?? only(list.filter((e) => { const first = significant(e.name)[0]; return first?.length >= 3 && t.includes(first) }))
}

export type NewFolder = Named & { kind: Kind }

/** Sugere a pasta de cada caminho: uma que já existe ou uma nova, tirada das subpastas. */
export function guessFolders(paths: string[], existing: Named[]) {
  const created: NewFolder[] = []
  const nested = new Set(paths.map((p) => p.split('/')).filter((p) => p.length > 2).map((p) => p[0]))
  const chosen = paths.map((path) => {
    const parts = path.split('/')
    const file = stem(parts.pop()!)
    // A pasta escolhida pelo usuário (a raiz) só conta depois das subpastas.
    const dirs = parts.length > 1 ? [...parts.slice(1), parts[0]] : parts
    const all = [...existing, ...created]
    const hint = dirs.map((d) => KIND_DIRS.find(([re]) => re.test(words(d)))?.[1]).find(Boolean)
    const names = dirs.filter((d) => words(d) && !GENERIC.test(words(d)) && !KIND_DIRS.some(([re]) => re.test(words(d))) && !typeOf(d))
    for (const d of names) { const e = byDir(d, all); if (e) return e.key }
    const e = byText(file, all)
    if (e) return e.key
    // A raiz sozinha costuma ser um nome qualquer; só vira pasta se não houver subpastas.
    const name = names.find((d) => d !== parts[0] || !nested.has(d))
    if (!name) return ''
    const w = words(name)
    const kind = hint
      ?? (/\b(casa|apartamento|apto?|sitio|chacara|terreno|sala|loja|fazenda)\b/.test(w) ? 'imovel' : undefined)
      ?? (/\b(carro|moto|onix|gol|hb20|corolla|civic|fiat|honda|toyota)\b/.test(w) ? 'veiculo' : undefined)
      ?? typeOf(file)?.[2] ?? 'pessoa'
    const folder = { key: `new:${w}`, name: name.trim().slice(0, 100), kind }
    created.push(folder)
    return folder.key
  })
  return { chosen, created }
}

const OK = /\.(pdf|jpe?g|png|webp|gif|heic|heif|docx?|xlsx?)$/i
/** Motivo para deixar o arquivo de fora; '' quando serve; null quando é lixo do sistema. */
export function rejectReason(f: { name: string; size: number }, max: number): string | null {
  if (/^(\.|~\$|thumbs\.db$|desktop\.ini$)/i.test(f.name)) return null
  if (!OK.test(f.name)) return 'tipo não aceito'
  if (!f.size) return 'está vazio'
  if (f.size > max && !/\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)) return 'passa de 25 MB'
  return ''
}
