import { useState } from 'react'
import { useApp } from '../../app/context'
import { navigate } from '../../app/router'
import type { Row } from '../../db/schema'
import { addMonths, monthOf } from '../../domain/dates'
import { termsFor } from '../../domain/charges'
import { listTenancies } from '../../domain/overview'
import { getSettings } from '../../domain/settings'
import { createTenancy } from '../../domain/tenancies'
import { Field, Form, MoneyField, Select, TextArea, type FormValues } from '../../ui/Form'
import { monthOption, shareLabel } from '../../ui/labels'
import { moneyToText } from '../../ui/money'
import {
  DueDayField,
  FrequencyField,
  PayerFields,
  PersonChoice,
  readDueDay,
  readPayer,
  readPersonChoice,
  readReminders,
  readShare,
  ReminderFields,
} from './fields'

export function NewTenantForm({ propertyId }: { propertyId: number | null }) {
  const { db, change, notify, today } = useApp()
  const properties = db.all<Row<'property'>>(
    'SELECT * FROM property WHERE archived = 0 ORDER BY name COLLATE NOCASE',
  )
  const [property, setProperty] = useState(propertyId ?? properties[0]?.id ?? 0)
  const [start, setStart] = useState(today)

  // Someone who is already there is charged from this month, unless told otherwise.
  const thisMonth = monthOf(today)
  const firstMonth = start && start > today ? monthOf(start) : thisMonth
  const alreadyThere = start !== '' && start < thisMonth
  const months = Array.from({ length: 13 }, (_, index) => addMonths(firstMonth, index - 12))
    .filter((month) => start !== '' && month >= monthOf(start))
    .map(monthOption)

  const others = listTenancies(db, today, { propertyId: property }).filter(
    (tenancy) => tenancy.status === 'current',
  )
  const shares = others.map((tenancy) => {
    const terms = db.all<Row<'tenancy_terms'>>('SELECT * FROM tenancy_terms WHERE tenancy_id = ?', [
      tenancy.id,
    ])
    return { name: tenancy.name, share: termsFor(terms, thisMonth)?.bill_share ?? 0 }
  })
  const left = Math.max(0, 10000 - shares.reduce((sum, { share }) => sum + share, 0))

  const save = (values: FormValues) => {
    values.required('start_date', 'inizio dell’affitto')
    const person = readPersonChoice(values, '')
    const reminders = readReminders(values)
    const id = change((database) => {
      if (typeof person === 'number') database.update('person', person, reminders)
      return createTenancy(
        database,
        {
          propertyId: property,
          person: typeof person === 'number' ? person : { ...person, ...reminders },
          payer: readPayer(values),
          start_date: start,
          end_date: values.date('end_date'),
          rent_from: values.date('rent_from') ?? monthOf(start),
          pay_every_months: values.number('pay_every_months') as 1 | 2 | 3,
          due_day: readDueDay(values),
          rent: values.money('rent', 'Canone mensile', { required: true }),
          billShare: readShare(values, 'bill_share'),
          agreed_deposit: values.money('agreed_deposit', 'Cauzione'),
          notes: values.text('notes'),
          opening: alreadyThere
            ? {
                debt: values.money('opening_debt', 'Debito precedente'),
                credit: values.money('opening_credit', 'Credito precedente'),
                description: 'Saldo precedente',
              }
            : undefined,
          depositHeld: {
            amount: values.money('deposit_held', 'Cauzione già versata'),
            holder: values.text('deposit_holder'),
          },
        },
        today,
      )
    })
    notify({ text: 'Inquilino aggiunto' })
    navigate(`/inquilini/${id}`, { replace: true })
  }

  if (properties.length === 0) {
    return (
      <>
        <h1>Nuovo inquilino</h1>
        <p>
          Prima di tutto <a href="#/immobili/nuovo">aggiungi un immobile</a>.
        </p>
      </>
    )
  }

  return (
    <>
      <h1>Nuovo inquilino</h1>
      <Form onSubmit={save} submitLabel="Aggiungi inquilino" onCancel={() => history.back()}>
        <fieldset className="group">
          <legend>Contatti</legend>
          <PersonChoice prefix="" label="Persona" />
        </fieldset>

        <fieldset className="group">
          <legend>Promemoria</legend>
          <ReminderFields />
          <FrequencyField />
          <DueDayField />
        </fieldset>

        <fieldset className="group">
          <legend>Affitto</legend>
          <Select
            label="Immobile"
            name="property_id"
            value={property}
            onChange={(value) => setProperty(Number(value))}
            options={properties.map(({ id, name }) => [id, name] as const)}
          />
          <div className="columns">
            <Field
              label="Inizio"
              name="start_date"
              type="date"
              value={start}
              onChange={(event) => setStart(event.target.value)}
            />
            <Field label="Fine, se già decisa" name="end_date" type="date" />
          </div>
          <div className="columns">
            <MoneyField label="Canone mensile" name="rent" />
            <Field
              key={property}
              label="Quota bollette (%)"
              name="bill_share"
              inputMode="decimal"
              defaultValue={moneyToText(left)}
              hint={
                shares.length > 0
                  ? `Ora: ${shares.map(({ name, share }) => `${name} ${shareLabel(share)}`).join(', ')}.`
                  : 'Con un solo inquilino, 100.'
              }
            />
          </div>
          <MoneyField label="Cauzione concordata" name="agreed_deposit" />
          <PayerFields />
          <TextArea label="Note" name="notes" />
        </fieldset>

        {alreadyThere && (
          <fieldset className="group">
            <legend>Situazione di partenza</legend>
            <p className="muted">
              L’affitto è iniziato prima di questo mese. Indica da quando l’app deve contare e che
              cosa era rimasto in sospeso.
            </p>
            <Select
              key={start}
              label="Primo mese da contare"
              name="rent_from"
              options={months}
              defaultValue={thisMonth}
            />
            <div className="columns">
              <MoneyField label="Doveva ancora pagare" name="opening_debt" />
              <MoneyField label="Aveva pagato in più" name="opening_credit" />
            </div>
          </fieldset>
        )}

        <details>
          <summary>La cauzione è già stata versata</summary>
          <p className="muted">
            Solo se è arrivata prima di usare l’app. Altrimenti registrala come pagamento.
          </p>
          <div className="columns">
            <MoneyField label="Cauzione già versata" name="deposit_held" />
            <Field label="Chi la tiene" name="deposit_holder" list="receivers" />
          </div>
          <datalist id="receivers">
            {getSettings(db).receivers.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </details>
      </Form>
    </>
  )
}
