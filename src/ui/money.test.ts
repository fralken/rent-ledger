import { expect, it } from 'vitest'
import { moneyToText, parseMoney } from './money'

it('reads amounts the way Italians write them', () => {
  const cases: Record<string, number | null> = {
    '600': 60000,
    '600,5': 60050,
    '600,50 €': 60050,
    '600.50': 60050,
    '1.200': 120000,
    '1.200,05': 120005,
    '12.345.678,90': 1234567890,
    '0': 0,
    '': null,
    '-5': null,
    '1,2,3': null,
    '1.20.300': null,
    '600,505': null,
    abc: null,
  }
  for (const [text, cents] of Object.entries(cases)) expect(parseMoney(text), text).toBe(cents)
})

it('writes amounts back so that they read the same', () => {
  for (const cents of [0, 5, 60000, 60050, 120005]) expect(parseMoney(moneyToText(cents))).toBe(cents)
})
