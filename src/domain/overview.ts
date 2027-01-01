// What the screens show: read-only questions to the database.
import type { Database } from '../db/database'
import type { IsoDate, IsoMonth, PaymentMethod, Row } from '../db/schema'
import { addDays, addMonths } from './dates'

export function fullName(person: Pick<Row<'person'>, 'first_name' | 'last_name' | 'nickname'>) {
  const name = [person.first_name, person.last_name].filter(Boolean).join(' ')
  if (!name) return person.nickname
  return person.nickname ? `${name} (${person.nickname})` : name
}

const DUE = `(SELECT coalesce(sum(c.amount), 0) FROM charge c WHERE c.tenancy_id = t.id)
  - (SELECT coalesce(sum(a.amount), 0) FROM payment_allocation a
     WHERE a.tenancy_id = t.id AND a.charge_id IS NOT NULL)`

export interface TenancyView extends Row<'tenancy'> {
  name: string
  propertyName: string
  /** Who pays, when it is someone else. */
  payerName: string | null
  status: 'current' | 'future' | 'past'
  due: number
}

/** Tenancies with names, by property and then by name. */
export function listTenancies(
  db: Database,
  today: IsoDate,
  filter: { propertyId?: number; id?: number } = {},
): TenancyView[] {
  type Joined = Row<'tenancy'> &
    Pick<Row<'person'>, 'first_name' | 'last_name' | 'nickname'> & {
      propertyName: string
      payer_first: string | null
      payer_last: string | null
      payer_nick: string | null
      due: number
    }
  return db
    .all<Joined>(
      `SELECT t.*, p.first_name, p.last_name, p.nickname, h.name AS propertyName,
         q.first_name AS payer_first, q.last_name AS payer_last, q.nickname AS payer_nick,
         ${DUE} AS due
       FROM tenancy t JOIN person p ON p.id = t.person_id JOIN property h ON h.id = t.property_id
       LEFT JOIN person q ON q.id = t.payer_id
       WHERE (?1 IS NULL OR t.property_id = ?1) AND (?2 IS NULL OR t.id = ?2)`,
      [filter.propertyId ?? null, filter.id ?? null],
    )
    .map(({ first_name, last_name, nickname, payer_first, payer_last, payer_nick, ...row }) => ({
      ...row,
      name: fullName({ first_name, last_name, nickname }),
      payerName:
        row.payer_id === null
          ? null
          : fullName({
              first_name: payer_first ?? '',
              last_name: payer_last ?? '',
              nickname: payer_nick ?? '',
            }),
      status: tenancyStatus(row, today),
    }))
    .sort((a, b) => a.propertyName.localeCompare(b.propertyName) || a.name.localeCompare(b.name))
}

function tenancyStatus(
  { start_date, end_date }: Pick<Row<'tenancy'>, 'start_date' | 'end_date'>,
  today: IsoDate,
): TenancyView['status'] {
  if (end_date !== null && end_date < today) return 'past'
  return start_date > today ? 'future' : 'current'
}

export interface MonthSummary {
  /** Charges due in the month. */
  owed: number
  received: number
  missing: number
  /** Still due from earlier months. */
  arrears: number
}

export function monthSummary(db: Database, month: IsoMonth): MonthSummary {
  const row = db.first<{ owed: number; received: number; arrears: number }>(
    `SELECT
       coalesce(sum(CASE WHEN due_date >= ?1 THEN amount END), 0) AS owed,
       coalesce(sum(CASE WHEN due_date >= ?1 THEN paid END), 0) AS received,
       coalesce(sum(CASE WHEN due_date < ?1 THEN amount - paid END), 0) AS arrears
     FROM (SELECT amount, due_date, (SELECT coalesce(sum(a.amount), 0) FROM payment_allocation a
             WHERE a.charge_id = charge.id) AS paid
           FROM charge WHERE due_date < ?2)`,
    [month, addMonths(month, 1)],
  )!
  return { ...row, missing: row.owed - row.received }
}

/** How long before the end of a tenancy it enters the to-do list. */
const ENDING_DAYS = 60

export type Todo = { tenancy: TenancyView } & (
  /** Charges due by today or coming soon. `overdue` is the part already past its date. */
  | { kind: 'unpaid'; amount: number; overdue: number; since: IsoDate }
  | { kind: 'deposit-missing'; amount: number }
  | { kind: 'deposit-to-return'; amount: number }
  | { kind: 'ending'; date: IsoDate }
)

/** What needs attention. Unpaid charges come first, the oldest at the top. */
export function listTodos(db: Database, today: IsoDate): Todo[] {
  const tenancies = new Map(listTenancies(db, today).map((tenancy) => [tenancy.id, tenancy]))
  const unpaid = db
    .all<{ tenancy_id: number; amount: number; overdue: number; since: IsoDate }>(
      `SELECT tenancy_id, sum(due) AS amount, sum(CASE WHEN due_date < ? THEN due ELSE 0 END) AS overdue,
         min(due_date) AS since
       FROM (SELECT tenancy_id, due_date, amount - (SELECT coalesce(sum(a.amount), 0)
               FROM payment_allocation a WHERE a.charge_id = charge.id) AS due FROM charge)
       WHERE due > 0 GROUP BY tenancy_id ORDER BY since, amount DESC`,
      [today],
    )
    .map(({ tenancy_id, ...rest }): Todo => ({
      kind: 'unpaid',
      tenancy: tenancies.get(tenancy_id)!,
      ...rest,
    }))

  const others: Todo[] = []
  for (const deposit of listDeposits(db, today)) {
    const { tenancy, received, held } = deposit
    if (tenancy.status !== 'past' && tenancy.agreed_deposit > received) {
      others.push({ kind: 'deposit-missing', tenancy, amount: tenancy.agreed_deposit - received })
    }
    if (tenancy.status === 'past' && held > 0) {
      others.push({ kind: 'deposit-to-return', tenancy, amount: held })
    }
  }
  const ending = [...tenancies.values()]
    .filter(
      ({ status, end_date }) =>
        status === 'current' && end_date !== null && end_date <= addDays(today, ENDING_DAYS),
    )
    .sort((a, b) => a.end_date!.localeCompare(b.end_date!))
    .map((tenancy): Todo => ({ kind: 'ending', tenancy, date: tenancy.end_date! }))
  return [...unpaid, ...others, ...ending]
}

export interface DepositView {
  tenancy: TenancyView
  received: number
  returned: number
  kept: number
  held: number
  /** Who received it, the latest if more than one. */
  holder: string
}

/** Deposits agreed or received. */
export function listDeposits(
  db: Database,
  today: IsoDate,
  filter: { tenancyId?: number } = {},
): DepositView[] {
  const totals = new Map(
    db
      .all<{ tenancy_id: number; received: number; returned: number; kept: number; holder: string | null }>(
        `SELECT tenancy_id,
           sum(CASE kind WHEN 'received' THEN amount ELSE 0 END) AS received,
           sum(CASE kind WHEN 'returned' THEN amount ELSE 0 END) AS returned,
           sum(CASE kind WHEN 'kept' THEN amount ELSE 0 END) AS kept,
           (SELECT holder FROM deposit_movement m WHERE m.tenancy_id = d.tenancy_id
              AND kind = 'received' AND holder <> '' ORDER BY date DESC, id DESC LIMIT 1) AS holder
         FROM deposit_movement d GROUP BY tenancy_id`,
      )
      .map((row) => [row.tenancy_id, row]),
  )
  return listTenancies(db, today, { id: filter.tenancyId })
    .filter((tenancy) => tenancy.agreed_deposit > 0 || totals.has(tenancy.id))
    .map((tenancy) => {
      const { received = 0, returned = 0, kept = 0, holder = '' } = totals.get(tenancy.id) ?? {}
      return { tenancy, received, returned, kept, held: received - returned - kept, holder: holder ?? '' }
    })
}

export interface IncomeRow {
  month: IsoMonth
  propertyId: number
  propertyName: string
  cash: number
  transfer: number
  /** Kept from deposits: covers charges, but the money had already arrived. */
  kept: number
}

/** Money received in a year, by payment date, without deposits. */
export function incomeByMonth(db: Database, year: number): IncomeRow[] {
  const sum = (method: PaymentMethod) =>
    `sum(CASE p.method WHEN '${method}' THEN a.amount ELSE 0 END)`
  return db.all<IncomeRow>(
    `SELECT substr(p.date, 1, 7) || '-01' AS month, h.id AS propertyId, h.name AS propertyName,
       ${sum('cash')} AS cash, ${sum('transfer')} AS transfer, ${sum('deposit')} AS kept
     FROM payment_allocation a JOIN payment p ON p.id = a.payment_id
     JOIN tenancy t ON t.id = a.tenancy_id JOIN property h ON h.id = t.property_id
     WHERE substr(p.date, 1, 4) = ? AND p.method <> 'adjustment'
     GROUP BY month, h.id ORDER BY month, h.name`,
    [String(year)],
  )
}

/** Deposits received with payments or before using the app, by month. */
export function depositsByMonth(db: Database, year: number): { month: IsoMonth; amount: number }[] {
  return db.all(
    `SELECT substr(date, 1, 7) || '-01' AS month, sum(amount) AS amount FROM deposit_movement
     WHERE kind = 'received' AND substr(date, 1, 4) = ? GROUP BY month ORDER BY month`,
    [String(year)],
  )
}

export interface PaymentView extends Row<'payment'> {
  payerName: string | null
  /** Who it was for. */
  tenants: string[]
}

/** Payments, the latest first. */
export function listPayments(
  db: Database,
  filter: { year?: number; month?: IsoMonth; propertyId?: number; tenancyId?: number; id?: number } = {},
): PaymentView[] {
  const payments = db.all<Row<'payment'>>(
    `SELECT * FROM payment p
     WHERE (?1 IS NULL OR substr(date, 1, 4) = ?1) AND (?2 IS NULL OR substr(date, 1, 7) = ?2)
       AND (?3 IS NULL OR id = ?3)
       AND ((?4 IS NULL AND ?5 IS NULL) OR EXISTS (
         SELECT 1 FROM (SELECT payment_id, tenancy_id FROM payment_allocation
                        UNION SELECT payment_id, tenancy_id FROM deposit_movement) x
         JOIN tenancy t ON t.id = x.tenancy_id
         WHERE x.payment_id = p.id AND (?4 IS NULL OR t.property_id = ?4)
           AND (?5 IS NULL OR t.id = ?5)))
     ORDER BY date DESC, id DESC`,
    [
      filter.year === undefined ? null : String(filter.year),
      filter.month?.slice(0, 7) ?? null,
      filter.id ?? null,
      filter.propertyId ?? null,
      filter.tenancyId ?? null,
    ],
  )
  const people = new Map(
    db.all<Row<'person'>>('SELECT * FROM person').map((person) => [person.id, fullName(person)]),
  )
  const tenants = db.all<{ payment_id: number; person_id: number }>(
    `SELECT DISTINCT x.payment_id, t.person_id FROM
       (SELECT payment_id, tenancy_id FROM payment_allocation
        UNION SELECT payment_id, tenancy_id FROM deposit_movement WHERE payment_id IS NOT NULL) x
     JOIN tenancy t ON t.id = x.tenancy_id ORDER BY t.id`,
  )
  const byPayment = Map.groupBy(tenants, (row) => row.payment_id)
  return payments.map((payment) => ({
    ...payment,
    payerName: payment.payer_id === null ? null : people.get(payment.payer_id)!,
    tenants: (byPayment.get(payment.id) ?? []).map(({ person_id }) => people.get(person_id)!),
  }))
}
