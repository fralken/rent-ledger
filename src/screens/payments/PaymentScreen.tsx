import { useState } from 'react'
import { useApp } from '../../app/context'
import type { Row } from '../../db/schema'
import { listTenancies, type PaymentView } from '../../domain/overview'
import { removePayment, updatePaymentDetails } from '../../domain/payments'
import { ConfirmButton, Dialog } from '../../ui/Dialog'
import { Field, Form, TextArea, type FormValues } from '../../ui/Form'
import { capitalize, formatDate, formatDateTime, formatMoney } from '../../ui/format'
import { chargeLabel, METHOD_LABELS } from '../../ui/labels'
import { describeError } from '../../ui/messages'
import { Facts, ListRow, Section } from '../../ui/parts'

type Part = { tenancy_id: number; amount: number } & Pick<
  Row<'charge'>,
  'kind' | 'period_from' | 'period_to' | 'description'
>

export function PaymentScreen({ payment }: { payment: PaymentView }) {
  const { db, change, canEdit, notify, today } = useApp()
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState('')
  const { id } = payment
  const names = new Map(listTenancies(db, today).map((tenancy) => [tenancy.id, tenancy]))
  const parts = db.all<Part | { tenancy_id: number; amount: number; kind: null }>(
    `SELECT a.tenancy_id, a.amount, c.kind, c.period_from, c.period_to, c.description
     FROM payment_allocation a LEFT JOIN charge c ON c.id = a.charge_id
     WHERE a.payment_id = ? ORDER BY a.charge_id IS NULL, c.due_date, a.id`,
    [id],
  )
  const deposits = db.all<Row<'deposit_movement'>>(
    "SELECT * FROM deposit_movement WHERE payment_id = ? AND kind = 'received'",
    [id],
  )
  const [created] = db.history('payment', id)

  const save = (values: FormValues) => {
    change((database) =>
      updatePaymentDetails(database, id, {
        date: values.required('date', 'data'),
        receiver: values.text('receiver'),
        account: values.text('account'),
        notes: values.text('notes'),
      }),
    )
    notify({ text: 'Dettagli aggiornati' })
    setEditing(false)
  }
  const remove = () => {
    try {
      change((database) => removePayment(database, id))
      notify({ text: 'Pagamento eliminato' })
      history.back()
    } catch (reason) {
      setError(describeError(reason))
    }
  }

  return (
    <>
      <h1>Pagamento di {formatMoney(payment.amount)}</h1>
      <Facts
        items={[
          ['Data', formatDate(payment.date)],
          ['Come', METHOD_LABELS[payment.method]],
          ['Ha pagato', payment.payerName],
          ['Ha ricevuto', payment.receiver],
          ['Conto', payment.account],
          ['Note', payment.notes],
        ]}
      />
      <Section title="Che cosa copre">
        <ul className="list">
          {parts.map((part, index) => (
            <ListRow
              key={index}
              href={`#/inquilini/${part.tenancy_id}`}
              title={part.kind === null ? 'Credito' : capitalize(chargeLabel(part))}
              detail={names.get(part.tenancy_id)!.name}
              side={formatMoney(part.amount)}
            />
          ))}
          {deposits.map((deposit) => (
            <ListRow
              key={`deposit-${deposit.id}`}
              href={`#/inquilini/${deposit.tenancy_id}`}
              title="Cauzione"
              detail={names.get(deposit.tenancy_id)!.name}
              side={formatMoney(deposit.amount)}
            />
          ))}
        </ul>
      </Section>
      {created && (
        <p className="muted">
          Registrato da {created.user_name}, {formatDateTime(created.at)}
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {canEdit && (
        <div className="actions">
          <button onClick={() => setEditing(true)}>Modifica dettagli</button>
          {payment.method !== 'adjustment' && (
            <a className="button" href={`#/pagamenti/${id}/correggi`}>
              Correggi importo o divisione
            </a>
          )}
          <ConfirmButton
            label="Elimina"
            question="Eliminare questo pagamento? Quello che copriva torna da pagare."
            confirmLabel="Elimina pagamento"
            onConfirm={remove}
          />
        </div>
      )}
      {editing && (
        <Dialog title="Modifica dettagli" onClose={() => setEditing(false)}>
          <Form onSubmit={save} submitLabel="Salva" onCancel={() => setEditing(false)}>
            <Field label="Data" name="date" type="date" defaultValue={payment.date} />
            <Field label="Chi ha ricevuto" name="receiver" defaultValue={payment.receiver} />
            {payment.method === 'transfer' && (
              <Field label="Su quale conto" name="account" defaultValue={payment.account} />
            )}
            <TextArea label="Note" name="notes" defaultValue={payment.notes} />
          </Form>
        </Dialog>
      )}
    </>
  )
}
