/** Reads what people type: 600 - 600,50 - 600.50 - 1.200 - 1.200,50 €. Returns cents, or null. */
export function parseMoney(text: string): number | null {
  const clean = text.replace(/[\s€]/g, '')
  const thousands = /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/
  const plain = /^\d+([.,]\d{1,2})?$/
  if (!thousands.test(clean) && !plain.test(clean)) return null
  const normal = thousands.test(clean) ? clean.replaceAll('.', '') : clean
  const [euros = '', cents = ''] = normal.split(/[.,]/)
  const value = Number(euros) * 100 + Number(cents.padEnd(2, '0'))
  return Number.isSafeInteger(value) ? value : null
}

/** Cents as text for a form field: 60050 gives 600,50 and 60000 gives 600. */
export function moneyToText(cents: number): string {
  const rest = cents % 100
  return rest === 0 ? String(cents / 100) : `${Math.floor(cents / 100)},${String(rest).padStart(2, '0')}`
}
