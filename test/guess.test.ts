import { expect, test } from 'vitest'
import { guessFolders, guessTitle, rejectReason } from '../src/guess'

test('reconhece o documento pelo nome ou pela subpasta', () => {
  const t = Object.fromEntries(['Docs/Ana/CNH_frente.jpg', 'Ana/cnh-verso.jpg', 'Docs/Onix/CRLV-e 2026.pdf', 'Casa/IPTU/2025.pdf', 'certidaoNascimento.pdf', 'Laudo_dentista.pdf', 'IMG_2041.jpg', 'scan003.pdf', 'WhatsApp Image 2026-01-02 at 10.11.12.jpeg', 'rg ana.png', 'Seguro carro.pdf'].map((p) => [p, guessTitle(p)]))
  expect(Object.values(t)).toEqual(['CNH', 'CNH', 'CRLV', 'IPTU', 'Certidão de nascimento', 'Laudo dentista', '', '', '', 'RG', 'Apólice do seguro'])
})
const existing = [{ key: 'a', name: 'Ana Souza' }, { key: 'p', name: 'Apartamento da praia' }]
test('usa pastas existentes e propõe novas uma vez só', () => {
  const r = guessFolders(['D/Ana/CNH.pdf', 'D/Carros/Onix/CRLV.pdf', 'D/Carros/Onix/IPVA.pdf', 'D/cpf ana.pdf', 'D/Imóveis/Apartamento praia/IPTU.pdf', 'D/IMG_1.jpg', 'D/Ana Paula/RG.pdf', 'solto.pdf'], existing)
  expect(r.chosen).toEqual(['a', 'new:onix', 'new:onix', 'a', 'p', '', 'new:ana paula', ''])
  expect(r.created.map((c) => [c.name, c.kind])).toEqual([['Onix', 'veiculo'], ['Ana Paula', 'pessoa']])
})
test('nome ambíguo fica em branco; pasta escolhida direto vale como nome', () => {
  expect(guessFolders(['cnh ana.pdf'], [{ key: '1', name: 'Ana Souza' }, { key: '2', name: 'Ana Lima' }]).chosen).toEqual([''])
  expect(guessFolders(['Bruno/RG.pdf'], existing).created[0]).toMatchObject({ name: 'Bruno', kind: 'pessoa' })
  expect(guessFolders(['Documentos/RG.pdf'], existing).chosen).toEqual([''])
})
test('separa lixo do sistema de arquivos recusados', () => {
  const m = 100
  expect(rejectReason({ name: '.DS_Store', size: 9 }, m)).toBeNull()
  expect(rejectReason({ name: 'a.exe', size: 9 }, m)).toBe('tipo não aceito')
  expect(rejectReason({ name: 'a.pdf', size: 101 }, m)).toBe('passa de 25 MB')
  expect(rejectReason({ name: 'a.jpg', size: 101 }, m)).toBe('')
})
