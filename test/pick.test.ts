import { zipSync } from 'fflate'
import { expect, test } from 'vitest'
import { expand, readZip } from '../src/pick'

const one = new Uint8Array([1])
test('ZIP mantém subpastas, corrige acentos sem aviso de UTF-8 e ignora lixo do Mac', () => {
  const z = zipSync({ 'Docs/Imóveis/Praia/IPTU.pdf': one, '__MACOSX/Docs/._IPTU.pdf': one, 'Docs/Ana/cnh.JPG': one })
  // Apaga a marca de UTF-8, como fazem o iPhone e o Mac.
  for (let i = 0; i < z.length - 10; i++) {
    if (z[i] === 0x50 && z[i + 1] === 0x4b && z[i + 2] === 3 && z[i + 3] === 4) z[i + 7] &= ~8
    if (z[i] === 0x50 && z[i + 1] === 0x4b && z[i + 2] === 1 && z[i + 3] === 2) z[i + 9] &= ~8
  }
  expect(readZip(z, 'Docs.zip').map((x) => [x.path, x.file.type])).toEqual([['Docs/Imóveis/Praia/IPTU.pdf', 'application/pdf'], ['Docs/Ana/cnh.JPG', 'image/jpeg']])
})
test('sem pasta única por fora, usa o nome do ZIP; ZIP estragado dá erro claro', async () => {
  expect(readZip(zipSync({ 'Ana/Viagem/x.pdf': one, 'y.pdf': one }), 'Tudo.zip').map((x) => x.path)).toEqual(['Tudo/Ana/Viagem/x.pdf', 'Tudo/y.pdf'])
  await expect(expand([new File(['nada'], 'ruim.zip')])).rejects.toThrow('Não foi possível abrir “ruim.zip”')
})
