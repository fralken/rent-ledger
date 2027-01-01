import type { Database } from '../db/database'
import type { Row } from '../db/schema'
import { RuleError } from './errors'

/** Upper case without spaces. Empty stays empty. */
export function normalizePod(text: string): string {
  const pod = text.replace(/[\s-]/g, '').toUpperCase()
  if (pod && !/^IT\d{3}E\d{8,9}$/.test(pod)) throw new RuleError('invalid-pod')
  return pod
}

/** Spreadsheets drop the leading zero: put it back. */
export function normalizePdr(text: string): string {
  const pdr = text.replace(/\s/g, '')
  if (!pdr) return ''
  const full = pdr.padStart(14, '0')
  if (pdr.length < 13 || !/^\d{14}$/.test(full)) throw new RuleError('invalid-pdr')
  return full
}

export function saveSupply(
  db: Database,
  id: number | null,
  values: Omit<Row<'supply'>, 'id'>,
): number {
  const row = { ...values, pod: normalizePod(values.pod), pdr: normalizePdr(values.pdr) }
  if (id === null) return db.insert('supply', row)
  db.update('supply', id, row)
  return id
}

const USES = ['tenancy', 'contract', 'owner_expense'] as const

/** Nothing happened here yet: it can be deleted instead of archived. */
export function canRemoveProperty(db: Database, id: number): boolean {
  const used = USES.some((table) =>
    db.first(`SELECT 1 FROM ${table} WHERE property_id = ?`, [id]),
  )
  const billed = db.first(
    `SELECT 1 FROM supply s WHERE s.property_id = ? AND (
       EXISTS (SELECT 1 FROM bill WHERE supply_id = s.id)
       OR EXISTS (SELECT 1 FROM meter_reading WHERE supply_id = s.id))`,
    [id],
  )
  return !used && !billed
}

export function removeProperty(db: Database, id: number): void {
  if (!canRemoveProperty(db, id)) throw new RuleError('property-in-use')
  db.transaction(() => {
    const supplies = db.all<{ id: number }>('SELECT id FROM supply WHERE property_id = ?', [id])
    for (const supply of supplies) db.remove('supply', supply.id)
    db.remove('property', id)
  })
}
