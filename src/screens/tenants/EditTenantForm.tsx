import { useApp } from '../../app/context'
import { navigate } from '../../app/router'
import type { Row } from '../../db/schema'
import { updateTenancy } from '../../domain/tenancies'
import { Field, Form, MoneyField, TextArea, type FormValues } from '../../ui/Form'
import {
  DueDayField,
  FrequencyField,
  PayerFields,
  PersonFields,
  readDueDay,
  readPayer,
  readPerson,
  readReminders,
  ReminderFields,
} from './fields'

export function EditTenantForm({ tenancy }: { tenancy: Row<'tenancy'> }) {
  const { db, change, notify, today } = useApp()
  const person = db.row('person', tenancy.person_id)

  const save = (values: FormValues) => {
    const start_date = values.required('start_date', 'inizio dell’affitto')
    change((database) => {
      const payer = readPayer(values)
      const payer_id = typeof payer === 'object' && payer ? database.insert('person', payer) : payer
      database.update('person', person.id, { ...readPerson(values, ''), ...readReminders(values) })
      updateTenancy(
        database,
        tenancy.id,
        {
          start_date,
          payer_id: payer_id === person.id ? null : payer_id,
          pay_every_months: values.number('pay_every_months') as 1 | 2 | 3,
          due_day: readDueDay(values),
          agreed_deposit: values.money('agreed_deposit', 'Cauzione'),
          notes: values.text('notes'),
        },
        today,
      )
    })
    notify({ text: 'Inquilino aggiornato' })
    navigate(`/inquilini/${tenancy.id}`, { replace: true })
  }

  return (
    <>
      <h1>Modifica inquilino</h1>
      <Form onSubmit={save} submitLabel="Salva" onCancel={() => history.back()}>
        <fieldset className="group">
          <legend>Contatti</legend>
          <PersonFields prefix="" person={person} />
        </fieldset>
        <fieldset className="group">
          <legend>Promemoria</legend>
          <ReminderFields person={person} />
          <FrequencyField value={tenancy.pay_every_months} />
          <DueDayField value={tenancy.due_day} />
        </fieldset>
        <fieldset className="group">
          <legend>Affitto</legend>
          <Field label="Inizio" name="start_date" type="date" defaultValue={tenancy.start_date} />
          <MoneyField label="Cauzione concordata" name="agreed_deposit" cents={tenancy.agreed_deposit} />
          <PayerFields tenancy={tenancy} />
          <TextArea label="Note" name="notes" defaultValue={tenancy.notes} />
        </fieldset>
      </Form>
    </>
  )
}
