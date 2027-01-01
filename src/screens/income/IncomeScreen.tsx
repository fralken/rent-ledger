import { useApp } from '../../app/context'
import type { IsoMonth, Row } from '../../db/schema'
import { depositsByMonth, incomeByMonth, listPayments, type IncomeRow } from '../../domain/overview'
import { capitalize, formatMoney, formatMonth } from '../../ui/format'
import { Facts, NotFound, Section } from '../../ui/parts'
import { PaymentList } from '../payments/PaymentList'

type Totals = Pick<IncomeRow, 'cash' | 'transfer' | 'kept'>

const total = (rows: Totals[]): Totals =>
  rows.reduce<Totals>(
    (sum, row) => ({
      cash: sum.cash + row.cash,
      transfer: sum.transfer + row.transfer,
      kept: sum.kept + row.kept,
    }),
    { cash: 0, transfer: 0, kept: 0 },
  )

/** Money received in a year, per month and per property. */
export function IncomeScreen({ year }: { year: number }) {
  const { db } = useApp()
  const income = incomeByMonth(db, year)
  const deposits = depositsByMonth(db, year).reduce((sum, { amount }) => sum + amount, 0)
  const all = total(income)
  const months = [...Map.groupBy(income, (row) => row.month)]
  const properties = [...Map.groupBy(income, (row) => row.propertyId)].sort(([, a], [, b]) =>
    a[0]!.propertyName.localeCompare(b[0]!.propertyName),
  )

  return (
    <>
      <div className="title">
        <h1>Incassi {year}</h1>
        <div className="actions">
          <a className="button" href={`#/incassi?anno=${year - 1}`}>
            {year - 1}
          </a>
          <a className="button" href={`#/incassi?anno=${year + 1}`}>
            {year + 1}
          </a>
        </div>
      </div>
      <Summary totals={all} deposits={deposits} />
      {income.length > 0 && (
        <>
          <Section title="Per mese">
            <IncomeTable
              head="Mese"
              rows={months.map(([month, rows]) => ({
                key: month,
                href: `#/incassi/mese/${month.slice(0, 7)}`,
                label: capitalize(formatMonth(month).replace(` ${year}`, '')),
                totals: total(rows),
              }))}
            />
          </Section>
          <Section title="Per immobile">
            <IncomeTable
              head="Immobile"
              rows={properties.map(([id, rows]) => ({
                key: String(id),
                href: `#/incassi/immobile/${id}?anno=${year}`,
                label: rows[0]!.propertyName,
                totals: total(rows),
              }))}
            />
          </Section>
        </>
      )}
    </>
  )
}

export function MonthIncomeScreen({ month }: { month: IsoMonth }) {
  const { db } = useApp()
  const income = incomeByMonth(db, Number(month.slice(0, 4))).filter((row) => row.month === month)
  const deposits = depositsByMonth(db, Number(month.slice(0, 4))).find((row) => row.month === month)
  return (
    <>
      <h1>Incassi di {formatMonth(month)}</h1>
      <Summary totals={total(income)} deposits={deposits?.amount ?? 0} />
      <Section title="Pagamenti">
        <PaymentList payments={listPayments(db, { month })} />
      </Section>
    </>
  )
}

export function PropertyIncomeScreen({ propertyId, year }: { propertyId: number; year: number }) {
  const { db } = useApp()
  const property = db.first<Row<'property'>>('SELECT * FROM property WHERE id = ?', [propertyId])
  if (!property) return <NotFound what="Immobile" />
  const income = incomeByMonth(db, year).filter((row) => row.propertyId === propertyId)
  return (
    <>
      <h1>
        {property.name}, {year}
      </h1>
      <Summary totals={total(income)} deposits={0} />
      <Section title="Pagamenti">
        <p className="muted">
          Un pagamento fatto per più immobili compare con il suo importo intero.
        </p>
        <PaymentList payments={listPayments(db, { year, propertyId })} />
      </Section>
    </>
  )
}

function Summary({ totals, deposits }: { totals: Totals; deposits: number }) {
  return (
    <section className="card wide" aria-label="Totale">
      <p className="figure">
        <span>Incassato</span>
        <strong>{formatMoney(totals.cash + totals.transfer)}</strong>
      </p>
      <Facts
        items={[
          ['Contanti', formatMoney(totals.cash)],
          ['Bonifici', formatMoney(totals.transfer)],
          totals.kept > 0 && ['Coperto dalle cauzioni, non compreso', formatMoney(totals.kept)],
          deposits > 0 && ['Cauzioni ricevute, non comprese', formatMoney(deposits)],
        ]}
      />
    </section>
  )
}

interface TableProps {
  head: string
  rows: { key: string; href: string; label: string; totals: Totals }[]
}

function IncomeTable({ head, rows }: TableProps) {
  return (
    <div className="table">
      <table>
        <thead>
          <tr>
            <th scope="col">{head}</th>
            <th scope="col">Contanti</th>
            <th scope="col">Bonifici</th>
            <th scope="col">Totale</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, href, label, totals }) => (
            <tr key={key}>
              <th scope="row">
                <a href={href}>{label}</a>
              </th>
              <td>{formatMoney(totals.cash)}</td>
              <td>{formatMoney(totals.transfer)}</td>
              <td>{formatMoney(totals.cash + totals.transfer)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
