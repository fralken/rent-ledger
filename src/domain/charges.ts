import type { Database } from '../db/database'
import type { IsoDate, IsoMonth, Row } from '../db/schema'
import { applyCredit, releaseBeyond } from './allocations'
import { addMonths, lastDayOf, monthOf, monthsBetween } from './dates'
import { RuleError } from './errors'

/** The payment period a month belongs to. Periods are counted from the first month charged. */
export function paymentPeriod(tenancy: Row<'tenancy'>, month: IsoMonth) {
  const position = monthsBetween(tenancy.rent_from, month) % tenancy.pay_every_months
  const from = addMonths(month, -position)
  return {
    from,
    lastMonth: addMonths(from, tenancy.pay_every_months - 1),
    dueDate: `${from.slice(0, 8)}${String(tenancy.due_day).padStart(2, '0')}` as IsoDate,
  }
}

/** Rent and bill share in force in a month. The first terms also cover any month before them. */
export function termsFor(
  terms: readonly Row<'tenancy_terms'>[],
  month: IsoMonth,
): Row<'tenancy_terms'> | undefined {
  const sorted = [...terms].sort((a, b) => a.valid_from.localeCompare(b.valid_from))
  return sorted.findLast((entry) => entry.valid_from <= month) ?? sorted[0]
}

/**
 * Makes the monthly rent charges match the tenancy: adds the missing ones up to the payment
 * period that includes `through`, corrects the amounts after a rent change and removes the months
 * outside the tenancy. Money already paid on them becomes credit. Can be run at any time.
 *
 * The first and last month are charged in full: a part month is typed in with setChargeAmount.
 */
export function syncRent(db: Database, tenancyId: number, through: IsoDate): void {
  db.transaction(() => {
    const tenancy = db.row('tenancy', tenancyId)
    const terms = db.all<Row<'tenancy_terms'>>('SELECT * FROM tenancy_terms WHERE tenancy_id = ?', [
      tenancyId,
    ])
    const existing = db.all<Row<'charge'>>(
      `SELECT * FROM charge WHERE tenancy_id = ? AND kind = 'rent' ORDER BY period_from`,
      [tenancyId],
    )
    const byMonth = new Map(existing.map((charge) => [charge.period_from!, charge]))

    // Months already charged stay, even beyond `through`: they were paid in advance.
    const latest = existing.at(-1)?.period_from ?? ''
    const target = latest > through ? latest : monthOf(through)
    let last = target < tenancy.rent_from ? '' : paymentPeriod(tenancy, target).lastMonth
    if (tenancy.end_date && monthOf(tenancy.end_date) < last) last = monthOf(tenancy.end_date)

    for (let month = tenancy.rent_from; month <= last; month = addMonths(month, 1)) {
      const charge = byMonth.get(month)
      byMonth.delete(month)
      const rent = termsFor(terms, month)?.rent
      if (rent === undefined) continue
      const { dueDate } = paymentPeriod(tenancy, month)
      if (!charge) {
        db.insert('charge', {
          tenancy_id: tenancyId,
          kind: 'rent',
          period_from: month,
          period_to: lastDayOf(month),
          due_date: dueDate,
          amount: rent,
        })
      } else {
        const amount = charge.manual ? charge.amount : rent
        releaseBeyond(db, charge.id, amount)
        db.update('charge', charge.id, { amount, due_date: dueDate })
      }
    }
    for (const outside of byMonth.values()) {
      releaseBeyond(db, outside.id, 0)
      db.remove('charge', outside.id)
    }
    applyCredit(db, tenancyId)
  })
}

/** Sets the rent, and the bill share if given, from a month on. */
export function changeTerms(
  db: Database,
  tenancyId: number,
  from: IsoMonth,
  values: { rent: number; billShare?: number },
): void {
  if (from !== monthOf(from)) throw new RuleError('not-first-of-month')
  requireAmount(values.rent)
  db.transaction(() => {
    const terms = db.all<Row<'tenancy_terms'>>('SELECT * FROM tenancy_terms WHERE tenancy_id = ?', [
      tenancyId,
    ])
    const sameMonth = terms.find((entry) => entry.valid_from === from)
    const billShare = values.billShare ?? termsFor(terms, from)?.bill_share ?? 10000
    if (sameMonth) {
      db.update('tenancy_terms', sameMonth.id, { rent: values.rent, bill_share: billShare })
    } else {
      db.insert('tenancy_terms', {
        tenancy_id: tenancyId,
        valid_from: from,
        rent: values.rent,
        bill_share: billShare,
      })
    }
    const charged = db.first(`SELECT 1 FROM charge WHERE tenancy_id = ? AND kind = 'rent'`, [
      tenancyId,
    ])
    // Only corrects the months already charged.
    if (charged) syncRent(db, tenancyId, db.row('tenancy', tenancyId).rent_from)
  })
}

export type NewCharge = Pick<Row<'charge'>, 'tenancy_id' | 'kind' | 'due_date' | 'amount'> &
  Partial<Omit<Row<'charge'>, 'id'>>

/** Adds a bill share, waste tax or expense. Rent comes from syncRent. */
export function addCharge(db: Database, charge: NewCharge): number {
  requireAmount(charge.amount)
  return db.transaction(() => {
    const id = db.insert('charge', charge)
    applyCredit(db, charge.tenancy_id)
    return id
  })
}

/** Types in an amount: a part month, a discount, or the real bill in place of an estimate. */
export function setChargeAmount(
  db: Database,
  chargeId: number,
  amount: number,
  { estimated = false } = {},
): void {
  requireAmount(amount)
  db.transaction(() => {
    const charge = db.row('charge', chargeId)
    releaseBeyond(db, chargeId, amount)
    db.update('charge', chargeId, { amount, manual: 1, estimated: estimated ? 1 : 0 })
    applyCredit(db, charge.tenancy_id)
  })
}

export function removeCharge(db: Database, chargeId: number): void {
  db.transaction(() => {
    const charge = db.row('charge', chargeId)
    releaseBeyond(db, chargeId, 0)
    db.remove('charge', chargeId)
    applyCredit(db, charge.tenancy_id)
  })
}

function requireAmount(amount: number): void {
  if (!Number.isSafeInteger(amount) || amount < 0) throw new RuleError('invalid-amount')
}
