import { expect, test } from 'vitest'
import { daysUntil, dueText, fold, uniqueNames } from '../src/util'

test('vencimento conta dias de calendário', () => {
  const night = new Date(2026, 11, 23, 23, 50)
  expect(daysUntil('2026-12-23', night)).toBe(0)
  expect(dueText('2026-12-24', night)).toBe('Vence amanhã')
  expect(dueText('2026-12-20', night)).toBe('Venceu há 3 dias')
  expect(dueText('2028-01-31', night)).toBe('Vence em 31/01/2028')
})
test('busca ignora acentos; nomes repetidos ganham número', () => {
  expect(fold('Imóvel São')).toBe('imovel sao')
  expect(uniqueNames(['CNH.jpg', 'cnh.jpg', 'CNH.pdf'])).toEqual(['CNH.jpg', 'cnh (2).jpg', 'CNH.pdf'])
})
