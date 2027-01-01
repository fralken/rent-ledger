// Helpers for tests: a real SQLite database in memory, with made-up people.
import initSqlJs from 'sql.js'
import { changeTerms } from '../domain/charges'
import type { PaymentPart } from '../domain/payments'
import { proposePayment } from '../domain/proposal'
import { Database } from './database'
import type { Row } from './schema'

export const sqlJs = await initSqlJs()

export const testUser = { id: 'ada@example.com', name: 'Ada' }

export const openTestDatabase = (bytes: Uint8Array | null = null) =>
  Database.open(sqlJs, bytes, { user: testUser, now: () => new Date('2030-01-15T10:00:00Z') })

let counter = 0

export function addTenancy(
  db: Database,
  values: Partial<Row<'tenancy'>> & { rent?: number } = {},
): number {
  const { rent = 60000, ...tenancy } = values
  counter++
  const property_id =
    tenancy.property_id ?? db.insert('property', { name: `Property ${counter}` })
  const person_id =
    tenancy.person_id ?? db.insert('person', { first_name: `Tenant ${counter}` })
  const id = db.insert('tenancy', {
    start_date: '2030-01-01',
    rent_from: '2030-01-01',
    ...tenancy,
    property_id,
    person_id,
  })
  changeTerms(db, id, '2030-01-01', { rent, billShare: 10000 })
  return id
}

/** The split the app would propose. */
export const proposedParts = (db: Database, tenancyIds: number[], amount: number): PaymentPart[] =>
  proposePayment(db, { tenancyIds, amount })
    .lines.map(({ part }) => part)
    .filter((part) => part.amount > 0)
