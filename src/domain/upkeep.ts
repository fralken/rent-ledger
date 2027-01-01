import type { Database } from '../db/database'
import type { IsoDate } from '../db/schema'
import { syncRent } from './charges'
import { addDays } from './dates'

/** Rent shows up this many days before it is due, in time for the reminders. */
const DAYS_AHEAD = 10

/** The last day whose rent is charged, when today is the given day. */
export const chargeUntil = (today: IsoDate) => addDays(today, DAYS_AHEAD)

/**
 * Charges the rent of every tenancy. Its result depends only on the data and the
 * day, so the app runs it in memory on opening: it gets saved with the next change someone makes.
 */
export function chargeRentDue(db: Database, today: IsoDate): void {
  db.transaction(() => {
    // Tenancies already over too: their last months may not have been charged yet.
    for (const { id } of db.all<{ id: number }>('SELECT id FROM tenancy')) {
      syncRent(db, id, chargeUntil(today))
    }
  })
}
