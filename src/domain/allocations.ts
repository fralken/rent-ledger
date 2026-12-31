// How the money received covers what is owed.
// Rule: credit always pays the oldest unpaid charge, so a tenancy never has both.
import type { Database } from '../db/database'
import type { Row } from '../db/schema'

export interface ChargeState extends Row<'charge'> {
  paid: number
  /** Still to be paid. */
  due: number
}

export interface ChargeFilter {
  tenancyId?: number
  unpaidOnly?: boolean
}

/** Charges with what has been paid, oldest first. On the same day rent comes first. */
export function listCharges(db: Database, filter: ChargeFilter = {}): ChargeState[] {
  const conditions: string[] = []
  const params: number[] = []
  if (filter.tenancyId !== undefined) {
    conditions.push('tenancy_id = ?')
    params.push(filter.tenancyId)
  }
  if (filter.unpaidOnly) conditions.push('due > 0')
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
  return db.all<ChargeState>(
    `SELECT * FROM (
       SELECT charge.*, coalesce(p.paid, 0) AS paid, charge.amount - coalesce(p.paid, 0) AS due
       FROM charge
       LEFT JOIN (SELECT charge_id, sum(amount) AS paid FROM payment_allocation GROUP BY charge_id) p
         ON p.charge_id = charge.id
     ) ${where}
     ORDER BY due_date, kind <> 'rent', coalesce(period_from, due_date), id`,
    params,
  )
}

/** Adds money to a charge, or to the tenancy's credit when chargeId is null. */
export function allocate(
  db: Database,
  target: { paymentId: number; tenancyId: number; chargeId: number | null; amount: number },
): void {
  const existing = db.first<Row<'payment_allocation'>>(
    `SELECT * FROM payment_allocation
     WHERE payment_id = ? AND tenancy_id = ? AND charge_id IS ?`,
    [target.paymentId, target.tenancyId, target.chargeId],
  )
  if (existing) {
    db.update('payment_allocation', existing.id, { amount: existing.amount + target.amount })
  } else {
    db.insert('payment_allocation', {
      payment_id: target.paymentId,
      tenancy_id: target.tenancyId,
      charge_id: target.chargeId,
      amount: target.amount,
    })
  }
}

function takeFrom(db: Database, allocation: Row<'payment_allocation'>, amount: number): void {
  if (amount === allocation.amount) db.remove('payment_allocation', allocation.id)
  else db.update('payment_allocation', allocation.id, { amount: allocation.amount - amount })
}

/** Turns into credit what a charge received beyond `keep`, starting from the latest payment. */
export function releaseBeyond(db: Database, chargeId: number, keep: number): void {
  const allocations = db.all<Row<'payment_allocation'>>(
    `SELECT a.* FROM payment_allocation a JOIN payment p ON p.id = a.payment_id
     WHERE a.charge_id = ? ORDER BY p.date DESC, p.id DESC`,
    [chargeId],
  )
  let excess = allocations.reduce((sum, { amount }) => sum + amount, 0) - keep
  for (const allocation of allocations) {
    if (excess <= 0) return
    const amount = Math.min(excess, allocation.amount)
    takeFrom(db, allocation, amount)
    allocate(db, {
      paymentId: allocation.payment_id,
      tenancyId: allocation.tenancy_id,
      chargeId: null,
      amount,
    })
    excess -= amount
  }
}

/** Uses the credit of a tenancy, oldest first, on its unpaid charges, oldest first. */
export function applyCredit(db: Database, tenancyId: number): void {
  const credits = db.all<Row<'payment_allocation'>>(
    `SELECT a.* FROM payment_allocation a JOIN payment p ON p.id = a.payment_id
     WHERE a.tenancy_id = ? AND a.charge_id IS NULL ORDER BY p.date, p.id`,
    [tenancyId],
  )
  if (credits.length === 0) return
  const unpaid = listCharges(db, { tenancyId, unpaidOnly: true })
  for (const credit of credits) {
    let left = credit.amount
    while (left > 0 && unpaid.length > 0) {
      const charge = unpaid[0]!
      const amount = Math.min(left, charge.due)
      allocate(db, {
        paymentId: credit.payment_id,
        tenancyId,
        chargeId: charge.id,
        amount,
      })
      left -= amount
      charge.due -= amount
      if (charge.due === 0) unpaid.shift()
    }
    if (left < credit.amount) takeFrom(db, credit, credit.amount - left)
  }
}

export interface Balance {
  charged: number
  /** Received against charges, credit excluded. */
  paid: number
  due: number
  credit: number
}

export function tenancyBalance(db: Database, tenancyId: number): Balance {
  const totals = db.first<Omit<Balance, 'due'>>(
    `SELECT
       (SELECT coalesce(sum(amount), 0) FROM charge WHERE tenancy_id = ?1) AS charged,
       (SELECT coalesce(sum(amount), 0) FROM payment_allocation
         WHERE tenancy_id = ?1 AND charge_id IS NOT NULL) AS paid,
       (SELECT coalesce(sum(amount), 0) FROM payment_allocation
         WHERE tenancy_id = ?1 AND charge_id IS NULL) AS credit`,
    [tenancyId],
  )!
  return { ...totals, due: totals.charged - totals.paid }
}
