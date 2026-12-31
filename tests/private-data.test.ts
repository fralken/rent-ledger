import { describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript module, also used by the git hooks
import { findPrivateData, parseTerms } from '../scripts/private-data.mjs'

const rules = (content: string, terms: string[] = [], path = 'src/a.ts') =>
  findPrivateData(path, content, terms).map((p: { rule: string }) => p.rule)

// Built at run time, so this file passes the check it tests.
const pod = ['IT001E', '12345678'].join('')
const pdr = ['0526', '0000000000'].join('')
const email = ['someone', 'gmail.com'].join('@')
const iban = ['IT60X', '0542811101', '000000123456'].join('')
const taxCode = ['RSSMRA', '80A01', 'F205X'].join('')

describe('findPrivateData', () => {
  it.each(['bill.pdf', 'dir/Sheet.ODS', 'x.xlsx', 'rent.db'])('blocks the file %s', (path) => {
    expect(rules('', [], path)).toEqual(['forbidden file type'])
  })

  it.each([
    ['POD code', pod],
    ['PDR code', pdr],
    ['e-mail address', email],
    ['IBAN', iban],
    ['tax code', taxCode],
  ])('blocks a real-looking %s', (rule, value) => {
    expect(rules(`value: ${value}.`)).toEqual([rule])
  })

  it('allows made-up test values', () => {
    expect(rules('IT999E12345678 99000000000001 tenant@example.com')).toEqual([])
  })

  it('blocks whole private terms, whatever the case', () => {
    expect(rules('Paid by ROSSI', ['Rossi'])).toEqual(['private term'])
    expect(rules('Rossini, grossi', ['Rossi'])).toEqual([])
  })

  it('reports the line and never the full value', () => {
    const [problem] = findPrivateData('a.ts', `ok\n${pod}`, [])
    expect(problem.line).toBe(2)
    expect(JSON.stringify(problem)).not.toContain(pod)
  })
})

describe('parseTerms', () => {
  it('ignores comments and empty lines', () => {
    expect(parseTerms('# names\n\n Rossi \n')).toEqual(['Rossi'])
  })
})
