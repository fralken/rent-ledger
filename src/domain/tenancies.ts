import type { Database } from '../db/database'
import type { IsoDate, IsoMonth, Row } from '../db/schema'
import { addCharge, changeTerms, syncRent } from './charges'
import { RuleError } from './errors'
import { recordPayment } from './payments'
import { chargeUntil } from './upkeep'

const MAX_TENANTS = 4

type NewPerson = Partial<Omit<Row<'person'>, 'id'>>
/** Someone already known, by id, or a new person. */
export type PersonRef = number | NewPerson

export interface NewTenancy {
  propertyId: number
  person: PersonRef
  /** Who pays, when it is someone else. */
  payer: PersonRef | null
  start_date: IsoDate
  end_date: IsoDate | null
  rent_from: IsoMonth
  pay_every_months: 1 | 2 | 3
  due_day: number
  rent: number
  /** Hundredths of a percent. */
  billShare: number
  agreed_deposit: number
  notes: string
  /** For who already lives there: what was owed, or paid in excess, before rent_from. */
  opening?: { debt: number; credit: number; description: string }
  /** Deposit received before using the app. */
  depositHeld?: { amount: number; holder: string }
}

const resolvePerson = (db: Database, person: PersonRef) =>
  typeof person === 'number' ? person : db.insert('person', person)

export function createTenancy(db: Database, tenancy: NewTenancy, today: IsoDate): number {
  return db.transaction(() => {
    const person_id = resolvePerson(db, tenancy.person)
    const payer_id = tenancy.payer === null ? null : resolvePerson(db, tenancy.payer)
    const { start_date, end_date, rent_from } = tenancy
    requireRoom(db, { id: null, property_id: tenancy.propertyId, person_id, start_date, end_date })
    const id = db.insert('tenancy', {
      property_id: tenancy.propertyId,
      person_id,
      payer_id: payer_id === person_id ? null : payer_id,
      start_date,
      end_date,
      rent_from,
      pay_every_months: tenancy.pay_every_months,
      due_day: tenancy.due_day,
      agreed_deposit: tenancy.agreed_deposit,
      notes: tenancy.notes,
    })
    changeTerms(db, id, rent_from, { rent: tenancy.rent, billShare: tenancy.billShare })

    const { opening, depositHeld } = tenancy
    if (opening && opening.debt > 0) {
      addCharge(db, {
        tenancy_id: id,
        kind: 'expense',
        due_date: rent_from,
        amount: opening.debt,
        description: opening.description,
      })
    }
    if (depositHeld && depositHeld.amount > 0) {
      db.insert('deposit_movement', {
        tenancy_id: id,
        date: start_date,
        kind: 'received',
        amount: depositHeld.amount,
        holder: depositHeld.holder,
      })
    }
    syncRent(db, id, chargeUntil(today))
    if (opening && opening.credit > 0) {
      recordPayment(db, {
        date: rent_from,
        amount: opening.credit,
        method: 'adjustment',
        payer_id: person_id,
        notes: opening.description,
        parts: [{ to: 'credit', tenancyId: id, amount: opening.credit }],
      })
    }
    return id
  })
}

type TenancyChanges = Pick<
  Row<'tenancy'>,
  'payer_id' | 'start_date' | 'end_date' | 'pay_every_months' | 'due_day' | 'agreed_deposit' | 'notes'
>

/** Changes the tenancy and its charges: a new end date, for example, removes the later months. */
export function updateTenancy(
  db: Database,
  id: number,
  changes: Partial<TenancyChanges>,
  today: IsoDate,
): void {
  db.transaction(() => {
    requireRoom(db, { ...db.row('tenancy', id), ...changes })
    db.update('tenancy', id, changes)
    syncRent(db, id, chargeUntil(today))
  })
}

/** Deletes a tenancy entered by mistake, before any money moved. */
export function removeTenancy(db: Database, id: number): void {
  const used = ['payment_allocation', 'deposit_movement', 'message_log'].some((table) =>
    db.first(`SELECT 1 FROM ${table} WHERE tenancy_id = ?`, [id]),
  )
  if (used) throw new RuleError('tenancy-in-use')
  db.transaction(() => {
    for (const table of ['charge', 'tenancy_terms'] as const) {
      const rows = db.all<{ id: number }>(`SELECT id FROM ${table} WHERE tenancy_id = ?`, [id])
      for (const row of rows) db.remove(table, row.id)
    }
    db.remove('tenancy', id)
  })
}

type Stay = Pick<Row<'tenancy'>, 'property_id' | 'person_id' | 'start_date' | 'end_date'> & {
  id: number | null
}

const overlaps = (stay: Stay, from: IsoDate, to: IsoDate | null) =>
  (to === null || stay.start_date <= to) && (stay.end_date === null || stay.end_date >= from)

function requireRoom(db: Database, stay: Stay): void {
  if (stay.end_date !== null && stay.end_date < stay.start_date) {
    throw new RuleError('end-before-start')
  }
  const others = db
    .all<Row<'tenancy'>>('SELECT * FROM tenancy WHERE property_id = ? AND id IS NOT ?', [
      stay.property_id,
      stay.id,
    ])
    .filter((other) => overlaps(other, stay.start_date, stay.end_date))
  if (others.some((other) => other.person_id === stay.person_id)) {
    throw new RuleError('already-tenant')
  }
  // The property is fullest on a day when someone arrives.
  const arrivals = [stay.start_date, ...others.map((other) => other.start_date)].filter(
    (day) => day >= stay.start_date,
  )
  const full = arrivals.some(
    (day) => others.filter((other) => overlaps(other, day, day)).length >= MAX_TENANTS,
  )
  if (full) throw new RuleError('too-many-tenants')
}
