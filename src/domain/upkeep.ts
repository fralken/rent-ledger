import type { Database } from '../db/database'
import type { IsoDate } from '../db/schema'
import { syncRent } from './charges'
import { addDays } from './dates'

/** Rent shows up this many days before it is due, in time for the reminders. */
const DAYS_AHEAD = 10

/**
 * Charges the rent of every tenancy that is not over. Its result depends only on the data and the
 * day, so the app runs it in memory on opening: it gets saved with the next change someone makes.
 */
export function chargeRentDue(db: Database, today: IsoDate): void {
  db.transaction(() => {
    const tenancies = db.all<{ id: number }>(
      `SELECT id FROM tenancy t
       WHERE end_date IS NULL OR end_date >= ?
         OR NOT EXISTS (SELECT 1 FROM charge WHERE tenancy_id = t.id AND kind = 'rent')`,
      [today],
    )
    for (const { id } of tenancies) syncRent(db, id, addDays(today, DAYS_AHEAD))
  })
}
