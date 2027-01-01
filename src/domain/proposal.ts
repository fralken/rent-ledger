import type { Database } from '../db/database'
import type { ChargeKind, IsoDate, IsoMonth } from '../db/schema'
import { listCharges } from './allocations'
import { syncRent } from './charges'
import { RuleError } from './errors'
import { depositHeld, removePayment, type PaymentPart } from './payments'

/** One line of the payment form. Lines with amount 0 are due but not covered. */
export interface PaymentLine {
  /** Stays the same when the proposal is computed again. */
  key: string
  part: PaymentPart
  /** The most this line can receive. Credit has no limit. */
  due: number | null
  charge?: {
    kind: ChargeKind
    period_from: IsoDate | null
    period_to: IsoDate | null
    due_date: IsoDate
    description: string
    estimated: 0 | 1
  }
}

export interface ProposalOptions {
  /** In the order they are to be paid. */
  tenancyIds: number[]
  /** Cents received, or null to propose all that is due. */
  amount: number | null
  /** Last month to charge, for tenancies paying in advance. */
  advance?: Record<number, IsoMonth>
  /** Also propose the deposit when the amount is null. */
  withDeposit?: boolean
  /** The money comes from the deposits: they are not proposed, and they limit the amount. */
  fromDeposit?: boolean
  /** The payment being corrected: computed as if it did not exist. */
  replacing?: number
}

export interface Proposal {
  amount: number
  lines: PaymentLine[]
}

/** Deposit agreed and not received yet. Money returned or kept does not count. */
export function depositMissing(db: Database, tenancyId: number): number {
  const { received } = db.first<{ received: number }>(
    `SELECT coalesce(sum(amount), 0) AS received FROM deposit_movement
     WHERE tenancy_id = ? AND kind = 'received'`,
    [tenancyId],
  )!
  return Math.max(0, db.row('tenancy', tenancyId).agreed_deposit - received)
}

/**
 * Proposes how to split a payment: what is due first, oldest first, then the missing deposit.
 * The rest is credit of the first tenancy. Writes nothing.
 */
export function proposePayment(db: Database, options: ProposalOptions): Proposal {
  const { tenancyIds, advance = {}, replacing } = options
  return db.preview(() => {
    if (replacing !== undefined) removeForPreview(db, replacing)
    for (const [id, month] of Object.entries(advance)) {
      if (tenancyIds.includes(Number(id))) syncRent(db, Number(id), month)
    }
    const charges = tenancyIds
      .flatMap((tenancyId) => listCharges(db, { tenancyId, unpaidOnly: true }))
      .sort((a, b) => a.due_date.localeCompare(b.due_date)) // stable: keeps the order given
    const lines: PaymentLine[] = charges.map((charge) => ({
      key: `charge-${charge.tenancy_id}-${charge.kind === 'rent' ? charge.period_from : charge.id}`,
      part: {
        tenancyId: charge.tenancy_id,
        amount: 0,
        ...(charge.kind === 'rent'
          ? { to: 'rent', month: charge.period_from! }
          : { to: 'charge', chargeId: charge.id }),
      },
      due: charge.due,
      charge,
    }))
    const chargesDue = charges.reduce((total, charge) => total + charge.due, 0)

    let depositsDue = 0
    for (const tenancyId of tenancyIds) {
      const due = options.fromDeposit ? 0 : depositMissing(db, tenancyId)
      if (due === 0) continue
      depositsDue += due
      lines.push({
        key: `deposit-${tenancyId}`,
        part: { tenancyId, to: 'deposit', amount: 0 },
        due,
      })
    }

    const all = chargesDue + (options.withDeposit ? depositsDue : 0)
    const held = tenancyIds.reduce((total, id) => total + depositHeld(db, id), 0)
    const amount = options.amount ?? (options.fromDeposit ? Math.min(all, held) : all)
    let left = amount
    for (const line of lines) {
      line.part.amount = Math.min(left, line.due!)
      left -= line.part.amount
    }
    for (const [index, tenancyId] of tenancyIds.entries()) {
      lines.push({
        key: `credit-${tenancyId}`,
        part: { tenancyId, to: 'credit', amount: index === 0 ? left : 0 },
        due: null,
      })
    }
    return { amount, lines }
  })
}

function removeForPreview(db: Database, paymentId: number): void {
  try {
    removePayment(db, paymentId)
  } catch (error) {
    // The deposit it brought has been used since: fine, as long as the new payment brings it too.
    if (!(error instanceof RuleError && error.code === 'deposit-already-used')) throw error
  }
}
