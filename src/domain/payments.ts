import type { Database } from '../db/database'
import type { Row } from '../db/schema'
import { allocate, applyCredit, listCharges } from './allocations'
import { RuleError } from './errors'

/** One piece of a payment: a charge, the tenancy's deposit, or its credit. */
export type PaymentPart = { tenancyId: number; amount: number } & (
  | { to: 'charge'; chargeId: number }
  | { to: 'deposit' }
  | { to: 'credit' }
)

export type NewPayment = Pick<Row<'payment'>, 'date' | 'amount' | 'method'> &
  Partial<Omit<Row<'payment'>, 'id'>> & { parts: PaymentPart[] }

/**
 * Proposes how to split a payment made for one or more tenancies: oldest charges first, and on
 * the same day in the order the tenancies are given. What is left is credit of the first one.
 * To cover months not charged yet, call syncRent first.
 */
export function suggestParts(db: Database, tenancyIds: number[], amount: number): PaymentPart[] {
  const unpaid = tenancyIds
    .flatMap((tenancyId) => listCharges(db, { tenancyId, unpaidOnly: true }))
    .sort((a, b) => a.due_date.localeCompare(b.due_date)) // stable: keeps the order given
  const parts: PaymentPart[] = []
  let left = amount
  for (const charge of unpaid) {
    if (left === 0) break
    const covered = Math.min(left, charge.due)
    parts.push({ to: 'charge', tenancyId: charge.tenancy_id, chargeId: charge.id, amount: covered })
    left -= covered
  }
  if (left > 0 && tenancyIds.length > 0) {
    parts.push({ to: 'credit', tenancyId: tenancyIds[0]!, amount: left })
  }
  return parts
}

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
      const chargeId = part.to === 'charge' ? part.chargeId : null
      if (chargeId !== null) {
        const charge = listCharges(db, { tenancyId: part.tenancyId }).find(
          ({ id }) => id === chargeId,
        )
        if (!charge) throw new RuleError('wrong-tenancy')
        if (part.amount > charge.due) throw new RuleError('more-than-due')
      }
      allocate(db, { paymentId, tenancyId: part.tenancyId, chargeId, amount: part.amount })
    }

    for (const tenancyId of tenancyIds) applyCredit(db, tenancyId)
    return paymentId
  })
}

/** Deletes a payment recorded by mistake. What it covered is due again. */
export function removePayment(db: Database, paymentId: number): void {
  db.transaction(() => {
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

    if (movements.some(({ tenancy_id }) => depositHeld(db, tenancy_id) < 0)) {
      throw new RuleError('deposit-already-used')
    }
    // Other payments may still have credit for the charges that are due again.
    for (const tenancyId of new Set(allocations.map((entry) => entry.tenancy_id))) {
      applyCredit(db, tenancyId)
    }
  })
}

const isMoney = (method: Row<'payment'>['method']) => method === 'cash' || method === 'transfer'

const sum = (parts: { amount: number }[]) => parts.reduce((total, part) => total + part.amount, 0)
