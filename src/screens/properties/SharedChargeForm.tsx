import { useState } from 'react'
import { useApp } from '../../app/context'
import { navigate } from '../../app/router'
import type { Row } from '../../db/schema'
import { addDays } from '../../domain/dates'
import { listTenancies } from '../../domain/overview'
import { addSharedCharge, billShares, splitByShares, type SharedCharge } from '../../domain/split'
import { Choice, Field, Form, type FormValues } from '../../ui/Form'
import { formatMoney } from '../../ui/format'
import { CHARGE_LABELS, shareLabel, SUPPLY_LABELS } from '../../ui/labels'
import { FormError } from '../../ui/messages'
import { moneyToText, parseMoney } from '../../ui/money'

const KINDS = [
  ['electricity', CHARGE_LABELS.electricity],
  ['gas', CHARGE_LABELS.gas],
  ['waste', CHARGE_LABELS.waste],
  ['expense', 'Altra spesa'],
] as const

const DAYS_TO_PAY = 10

/** A bill or an expense of a property, split among its tenants. */
export function SharedChargeForm({ property }: { property: Row<'property'> }) {
  const { db, change, notify, today } = useApp()
  const [kind, setKind] = useState<SharedCharge['kind']>('electricity')
  const [amountText, setAmountText] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  /** Shares typed by hand, by tenancy. */
  const [typed, setTyped] = useState<Record<number, string>>({})

  const amount = parseMoney(amountText) ?? 0
  const validPeriod = from !== '' && to !== '' && from <= to
  const shares = billShares(
    db,
    property.id,
    validPeriod ? from : today,
    validPeriod ? to : today,
  )
  const { parts } = splitByShares(
    amount,
    shares.map(({ share }) => share),
  )
  const names = new Map(
    listTenancies(db, today, { propertyId: property.id }).map((tenancy) => [tenancy.id, tenancy.name]),
  )
  const lines = shares.map(({ tenancyId, share }, index) => {
    const text = typed[tenancyId]
    return {
      tenancyId,
      share,
      text: text ?? (amount > 0 ? moneyToText(parts[index]!) : ''),
      amount: text === undefined ? parts[index]! : text.trim() === '' ? 0 : parseMoney(text),
    }
  })
  const rest = amount - lines.reduce((sum, line) => sum + (line.amount ?? 0), 0)

  const needsSupply = kind === 'electricity' || kind === 'gas'
  const supply = needsSupply
    ? db
        .all<Row<'supply'>>('SELECT * FROM supply WHERE property_id = ? ORDER BY id DESC', [property.id])
        .find(
          (entry) =>
            (entry.kind === kind || entry.kind === 'both') &&
            (!entry.valid_to || entry.valid_to >= (validPeriod ? from : today)),
        )
    : undefined

  const save = (values: FormValues) => {
    const total = values.money('amount', 'Importo', { required: true })
    if (total === 0) throw new FormError('L’importo non può essere zero.', 'amount')
    if ((from || to) && !validPeriod) {
      throw new FormError('Controlla il periodo: servono l’inizio e poi la fine.', 'period_from')
    }
    const description = values.text('description')
    if (kind === 'expense' && !description) {
      throw new FormError('Scrivi di che spesa si tratta.', 'description')
    }
    const wrong = lines.find((line) => line.amount === null)
    if (wrong) throw new FormError('Una quota non è un importo valido.', `part-${wrong.tenancyId}`)
    if (rest < 0) throw new FormError('Le quote superano l’importo totale.')
    change((database) =>
      addSharedCharge(database, {
        propertyId: property.id,
        kind,
        amount: total,
        period_from: from || null,
        period_to: to || null,
        due_date: values.date('due_date') ?? addDays(today, DAYS_TO_PAY),
        description,
        supplyId: supply?.id ?? null,
        parts: lines.map((line) => ({ tenancyId: line.tenancyId, amount: line.amount! })),
      }),
    )
    notify({ text: needsSupply ? 'Bolletta aggiunta' : 'Spesa aggiunta' })
    navigate(`/immobili/${property.id}`, { replace: true })
  }

  return (
    <>
      <h1>Bolletta o spesa</h1>
      <p className="muted">{property.name}</p>
      <Form onSubmit={save} submitLabel="Aggiungi" onCancel={() => history.back()}>
        <Choice label="Tipo" name="kind" options={KINDS} value={kind} onChange={setKind} />
        {needsSupply && (
          <p className="muted">
            {supply
              ? `Fornitura: ${SUPPLY_LABELS[supply.kind]} ${supply.supplier}`
              : 'Questo immobile non ha una fornitura di questo tipo: la bolletta si può aggiungere lo stesso.'}
          </p>
        )}
        <Field
          label="Importo totale"
          name="amount"
          inputMode="decimal"
          value={amountText}
          onChange={(event) => setAmountText(event.target.value)}
        />
        <div className="columns">
          <Field label="Periodo dal" name="period_from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <Field label="al" name="period_to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <Field
          label="Da pagare entro"
          name="due_date"
          type="date"
          defaultValue={addDays(today, DAYS_TO_PAY)}
        />
        <Field label="Descrizione" name="description" />
        <fieldset className="group">
          <legend>Quote</legend>
          {lines.length === 0 && <p className="muted">Nessun inquilino in questo periodo.</p>}
          {lines.map((line) => (
            <Field
              key={line.tenancyId}
              label={`${names.get(line.tenancyId)} (${shareLabel(line.share)})`}
              name={`part-${line.tenancyId}`}
              inputMode="decimal"
              value={line.text}
              onChange={(event) => setTyped({ ...typed, [line.tenancyId]: event.target.value })}
            />
          ))}
          <p>
            A carico del proprietario: <strong>{formatMoney(Math.max(0, rest))}</strong>
          </p>
          {Object.keys(typed).length > 0 && (
            <button type="button" onClick={() => setTyped({})}>
              Ricalcola le quote
            </button>
          )}
        </fieldset>
      </Form>
    </>
  )
}
