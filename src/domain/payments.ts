import type { Database } from '../db/database'
import type { IsoDate, IsoMonth, Row } from '../db/schema'
import { allocate, applyCredit, listCharges } from './allocations'
import { syncRent } from './charges'
import { RuleError } from './errors'
import { chargeUntil } from './upkeep'

/**
 * One piece of a payment: a charge, the rent of a month, the tenancy's deposit, or its credit.
 * A month not charged yet is charged while recording the payment.
 */
export type PaymentPart = { tenancyId: number; amount: number } & (
  | { to: 'charge'; chargeId: number }
  | { to: 'rent'; month: IsoMonth }
  | { to: 'deposit' }
  | { to: 'credit' }
)

export type NewPayment = Pick<Row<'payment'>, 'date' | 'amount' | 'method'> &
  Partial<Omit<Row<'payment'>, 'id'>> & { parts: PaymentPart[] }

/** Deposit received and not yet returned or kept. */
export function depositHeld(db: Database, tenancyId: number): number {
  return db.first<{ held: number }>(
    `SELECT coalesce(sum(CASE kind WHEN 'received' THEN amount ELSE -amount END), 0) AS held
     FROM deposit_movement WHERE tenancy_id = ?`,
    [tenancyId],
  )!.held
}

/**
 * Records a payment with its parts, which must add up to the amount.
 * With method 'deposit' the money comes from the deposits of the tenancies it pays for.
 */
export function recordPayment(db: Database, { parts, ...payment }: NewPayment): number {
  const amounts = [payment.amount, ...parts.map((part) => part.amount)]
  if (amounts.some((amount) => !Number.isSafeInteger(amount) || amount <= 0)) {
    throw new RuleError('invalid-amount')
  }
  if (sum(parts) !== payment.amount) throw new RuleError('split-does-not-match')
  if (parts.some((part) => part.to === 'deposit') && !isMoney(payment.method)) {
    throw new RuleError('invalid-amount', 'Only cash and transfers can pay a deposit')
  }

  return db.transaction(() => {
    const paymentId = db.insert('payment', payment)
    const tenancyIds = [...new Set(parts.map((part) => part.tenancyId))]
    for (const tenancyId of tenancyIds) {
      const months = parts.flatMap((part) =>
        part.to === 'rent' && part.tenancyId === tenancyId ? [part.month] : [],
      )
      if (months.length > 0) syncRent(db, tenancyId, months.sort().at(-1)!)
    }

    if (payment.method === 'deposit') {
      for (const tenancyId of tenancyIds) {
        const amount = sum(parts.filter((part) => part.tenancyId === tenancyId))
        if (amount > depositHeld(db, tenancyId)) throw new RuleError('not-enough-deposit')
        db.insert('deposit_movement', {
          tenancy_id: tenancyId,
          date: payment.date,
          kind: 'kept',
          amount,
          holder: payment.receiver,
          payment_id: paymentId,
        })
      }
    }

    for (const part of parts) {
      if (part.to === 'deposit') {
        db.insert('deposit_movement', {
          tenancy_id: part.tenancyId,
          date: payment.date,
          kind: 'received',
          amount: part.amount,
          holder: payment.receiver,
          payment_id: paymentId,
        })
        continue
      }
      let chargeId: number | null = null
      if (part.to !== 'credit') {
        const charge = listCharges(db, { tenancyId: part.tenancyId }).find((entry) =>
          part.to === 'charge'
            ? entry.id === part.chargeId
            : entry.kind === 'rent' && entry.period_from === part.month,
        )
        if (!charge) {
          throw new RuleError(part.to === 'rent' ? 'month-not-charged' : 'wrong-tenancy')
        }
        if (part.amount > charge.due) throw new RuleError('more-than-due')
        chargeId = charge.id
      }
      allocate(db, { paymentId, tenancyId: part.tenancyId, chargeId, amount: part.amount })
    }

    for (const tenancyId of tenancyIds) applyCredit(db, tenancyId)
    return paymentId
  })
}

/** Deletes a payment recorded by mistake. What it covered is due again. */
export function removePayment(db: Database, paymentId: number): void {
  db.transaction(() => requireDeposits(db, deletePayment(db, paymentId)))
}

/** Records the payment again with another amount or split. Returns the new id. */
export function replacePayment(db: Database, paymentId: number, payment: NewPayment): number {
  return db.transaction(() => {
    const tenancyIds = deletePayment(db, paymentId)
    const id = recordPayment(db, payment)
    requireDeposits(db, tenancyIds)
    return id
  })
}

/** Changes what does not affect the split. */
export function updatePaymentDetails(
  db: Database,
  paymentId: number,
  details: Pick<Row<'payment'>, 'date' | 'receiver' | 'account' | 'notes'>,
): void {
  db.transaction(() => {
    db.update('payment', paymentId, details)
    const movements = db.all<{ id: number }>(
      'SELECT id FROM deposit_movement WHERE payment_id = ?',
      [paymentId],
    )
    for (const { id } of movements) {
      db.update('deposit_movement', id, { date: details.date, holder: details.receiver })
    }
  })
}

export function returnDeposit(
  db: Database,
  values: { tenancyId: number; date: IsoDate; amount: number; holder: string; notes: string },
): number {
  const { tenancyId, amount, ...rest } = values
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new RuleError('invalid-amount')
  if (amount > depositHeld(db, tenancyId)) throw new RuleError('not-enough-deposit')
  return db.insert('deposit_movement', { ...rest, tenancy_id: tenancyId, kind: 'returned', amount })
}

/** Returns the tenancies whose deposit is affected, to be checked with requireDeposits. */
function deletePayment(db: Database, paymentId: number): number[] {
  const payment = db.row('payment', paymentId)
  const allocations = db.all<Row<'payment_allocation'>>(
    'SELECT * FROM payment_allocation WHERE payment_id = ?',
    [paymentId],
  )
  const movements = db.all<Row<'deposit_movement'>>(
    'SELECT * FROM deposit_movement WHERE payment_id = ?',
    [paymentId],
  )
  for (const { id } of allocations) db.remove('payment_allocation', id)
  for (const { id } of movements) db.remove('deposit_movement', id)
  db.remove('payment', paymentId)
  // Other payments may still have credit for the charges that are due again.
  for (const tenancyId of new Set(allocations.map((entry) => entry.tenancy_id))) {
    applyCredit(db, tenancyId)
  }
  for (const tenancyId of new Set(allocations.map((entry) => entry.tenancy_id))) {
    const covered = allocations.map((entry) => entry.charge_id)
    dropAdvance(db, tenancyId, covered, chargeUntil(payment.date))
  }
  return movements.map((movement) => movement.tenancy_id)
}

/**
 * Removes the months that were charged only because the deleted payment came in advance:
 * the last ones, not yet due back then and with nothing else paid on them.
 */
function dropAdvance(
  db: Database,
  tenancyId: number,
  covered: (number | null)[],
  until: IsoDate,
): void {
  const rents = listCharges(db, { tenancyId }).filter((charge) => charge.kind === 'rent')
  const kept = rents.findLastIndex(
    (charge) => charge.paid > 0 || charge.manual === 1 || charge.due_date <= until,
  )
  const extra = rents.slice(kept + 1)
  if (!extra.some((charge) => covered.includes(charge.id))) return
  for (const { id } of extra) db.remove('charge', id)
}

function requireDeposits(db: Database, tenancyIds: number[]): void {
  if (tenancyIds.some((id) => depositHeld(db, id) < 0)) throw new RuleError('deposit-already-used')
}

const isMoney = (method: Row<'payment'>['method']) => method === 'cash' || method === 'transfer'

const sum = (parts: { amount: number }[]) => parts.reduce((total, part) => total + part.amount, 0)
