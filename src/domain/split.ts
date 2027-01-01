import type { Database } from '../db/database'
import type { IsoDate, Row, SupplyKind } from '../db/schema'
import { addCharge, termsFor } from './charges'
import { monthOf } from './dates'
import { RuleError } from './errors'

const WHOLE = 10000
/** Shares such as 33.33% three times do not reach 100%, but mean all of it. */
const TOLERANCE = 10

export interface Split {
  parts: number[]
  /** What nobody pays. */
  rest: number
}

/**
 * Splits cents by shares in hundredths of a percent. When the shares reach 100% (or exceed it),
 * the whole amount is split and no cent is lost.
 */
export function splitByShares(amount: number, shares: number[]): Split {
  const total = shares.reduce((sum, share) => sum + share, 0)
  if (total === 0) return { parts: shares.map(() => 0), rest: amount }
  const whole = total >= WHOLE - TOLERANCE
  const exact = shares.map((share) => (amount * share) / (whole ? total : WHOLE))
  const parts = exact.map(Math.floor)
  const target = whole ? amount : Math.round((amount * total) / WHOLE)
  // The cents left go to who lost most by rounding down.
  const order = exact
    .map((value, index) => ({ index, lost: value - Math.floor(value) }))
    .sort((a, b) => b.lost - a.lost || a.index - b.index)
  let left = target - parts.reduce((sum, part) => sum + part, 0)
  for (const { index } of order) {
    if (left <= 0) break
    parts[index]!++
    left--
  }
  return { parts, rest: amount - parts.reduce((sum, part) => sum + part, 0) }
}

const days = (from: IsoDate, to: IsoDate) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1

/**
 * Who pays a bill and how much of it: each tenant's share, reduced to the days spent in the
 * property during the period.
 */
export function billShares(
  db: Database,
  propertyId: number,
  from: IsoDate,
  to: IsoDate,
): { tenancyId: number; share: number }[] {
  const tenancies = db.all<Row<'tenancy'>>(
    `SELECT * FROM tenancy WHERE property_id = ? AND start_date <= ?
       AND (end_date IS NULL OR end_date >= ?) ORDER BY start_date, id`,
    [propertyId, to, from],
  )
  return tenancies.map((tenancy) => {
    const first = tenancy.start_date > from ? tenancy.start_date : from
    const last = tenancy.end_date && tenancy.end_date < to ? tenancy.end_date : to
    const terms = db.all<Row<'tenancy_terms'>>('SELECT * FROM tenancy_terms WHERE tenancy_id = ?', [
      tenancy.id,
    ])
    const share = termsFor(terms, monthOf(first))?.bill_share ?? 0
    return { tenancyId: tenancy.id, share: (share * days(first, last)) / days(from, to) }
  })
}

export interface SharedCharge {
  propertyId: number
  kind: SupplyKind | 'waste' | 'expense'
  amount: number
  period_from: IsoDate | null
  period_to: IsoDate | null
  due_date: IsoDate
  description: string
  /** For electricity and gas: the supply billed, which also records the bill. */
  supplyId: number | null
  parts: { tenancyId: number; amount: number }[]
}

/** Adds a bill or an expense of a property and what each tenant owes of it. */
export function addSharedCharge(db: Database, charge: SharedCharge): void {
  const assigned = charge.parts.reduce((sum, part) => sum + part.amount, 0)
  if (!Number.isSafeInteger(charge.amount) || charge.amount <= 0) {
    throw new RuleError('invalid-amount')
  }
  if (assigned > charge.amount) throw new RuleError('split-does-not-match')
  const { kind, period_from, period_to, due_date, description } = charge
  db.transaction(() => {
    const billId =
      charge.supplyId !== null && (kind === 'electricity' || kind === 'gas')
        ? db.insert('bill', {
            supply_id: charge.supplyId,
            status: 'assigned',
            kind,
            amount: charge.amount,
            period_from,
            period_to,
            due_date,
            notes: description,
          })
        : null
    for (const { tenancyId, amount } of charge.parts) {
      if (amount === 0) continue
      addCharge(db, {
        tenancy_id: tenancyId,
        kind,
        amount,
        period_from,
        period_to,
        due_date,
        description,
        bill_id: billId,
      })
    }
  })
}
