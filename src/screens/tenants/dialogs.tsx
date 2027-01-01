import { useApp } from '../../app/context'
import type { Row } from '../../db/schema'
import { addCharge, changeTerms, removeCharge, setChargeAmount, syncRent, termsFor } from '../../domain/charges'
import type { ChargeState } from '../../domain/allocations'
import { addDays, addMonths, monthOf } from '../../domain/dates'
import { returnDeposit } from '../../domain/payments'
import { getSettings } from '../../domain/settings'
import { updateTenancy } from '../../domain/tenancies'
import { chargeUntil } from '../../domain/upkeep'
import { ConfirmButton, Dialog } from '../../ui/Dialog'
import { Field, Form, MoneyField, Select, type FormValues } from '../../ui/Form'
import { formatDate, formatMoney } from '../../ui/format'
import { chargeLabel, monthOption } from '../../ui/labels'
import { FormError } from '../../ui/messages'
import { moneyToText } from '../../ui/money'
import { readShare } from './fields'

interface Props {
  tenancy: Row<'tenancy'>
  onClose: () => void
}

export function ChangeTermsDialog({ tenancy, onClose }: Props) {
  const { db, change, notify, today } = useApp()
  const terms = db.all<Row<'tenancy_terms'>>('SELECT * FROM tenancy_terms WHERE tenancy_id = ?', [
    tenancy.id,
  ])
  const now = termsFor(terms, monthOf(today))
  const months = Array.from({ length: 25 }, (_, index) => addMonths(monthOf(today), index - 12)).filter(
    (month) => month >= tenancy.rent_from && (!tenancy.end_date || month <= tenancy.end_date),
  )
  const next = addMonths(monthOf(today), 1)
  const save = (values: FormValues) => {
    const from = values.text('from')
    const rent = values.money('rent', 'Canone mensile', { required: true })
    change((database) =>
      changeTerms(database, tenancy.id, from, { rent, billShare: readShare(values, 'bill_share') }),
    )
    notify({ text: 'Canone e quota aggiornati' })
    onClose()
  }
  return (
    <Dialog title="Cambia canone o quota" onClose={onClose}>
      <Form onSubmit={save} submitLabel="Salva" onCancel={onClose}>
        <Select
          label="A partire da"
          name="from"
          options={months.map(monthOption)}
          defaultValue={months.includes(next) ? next : months.at(-1)}
          hint="Se scegli un mese già pagato, la differenza diventa un importo da pagare o un credito."
        />
        <MoneyField label="Canone mensile" name="rent" cents={now?.rent} />
        <Field
          label="Quota bollette (%)"
          name="bill_share"
          inputMode="decimal"
          defaultValue={moneyToText(now?.bill_share ?? 0)}
        />
      </Form>
    </Dialog>
  )
}

export function EndTenancyDialog({ tenancy, onClose }: Props) {
  const { change, notify, today } = useApp()
  const setEnd = (end_date: string | null) => {
    change((database) => updateTenancy(database, tenancy.id, { end_date }, today))
    notify({ text: end_date ? `Affitto fino al ${formatDate(end_date)}` : 'Data di fine tolta' })
    onClose()
  }
  return (
    <Dialog title="Fine dell’affitto" onClose={onClose}>
      <p>
        L’ultimo mese resta intero: se avete concordato un importo diverso, correggilo poi
        dall’elenco delle voci. Quanto già pagato per i mesi successivi diventa credito.
      </p>
      <Form
        onSubmit={(values) => setEnd(values.required('end_date', 'ultimo giorno'))}
        submitLabel="Salva"
        onCancel={onClose}
      >
        <Field label="Ultimo giorno" name="end_date" type="date" defaultValue={tenancy.end_date ?? ''} />
      </Form>
      {tenancy.end_date && (
        <div>
          <button onClick={() => setEnd(null)}>Togli la data di fine</button>
        </div>
      )}
    </Dialog>
  )
}

export function ChargeDialog({ charge, onClose }: { charge: ChargeState; onClose: () => void }) {
  const { change, notify, today } = useApp()
  const save = (values: FormValues) => {
    const amount = values.money('amount', 'Importo', { required: true })
    change((database) => setChargeAmount(database, charge.id, amount))
    notify({ text: 'Importo corretto' })
    onClose()
  }
  return (
    <Dialog title={chargeLabel(charge)} onClose={onClose}>
      <p>
        Scade il {formatDate(charge.due_date)}. Pagato {formatMoney(charge.paid)} su{' '}
        {formatMoney(charge.amount)}.
      </p>
      <Form onSubmit={save} submitLabel="Salva" onCancel={onClose}>
        <MoneyField
          label="Importo"
          name="amount"
          cents={charge.amount}
          hint={
            charge.kind === 'rent'
              ? 'Per un mese parziale o uno sconto. L’app non lo cambierà più da sola.'
              : 'Se è già stato pagato di più, la differenza diventa credito.'
          }
        />
      </Form>
      {charge.kind === 'rent' && charge.manual === 1 && (
        <div>
          <button
            onClick={() => {
              change((database) => {
                database.update('charge', charge.id, { manual: 0 })
                syncRent(database, charge.tenancy_id, chargeUntil(today))
              })
              notify({ text: 'Importo di nuovo uguale al canone' })
              onClose()
            }}
          >
            Torna al canone
          </button>
        </div>
      )}
      {charge.kind !== 'rent' && (
        <div>
          <ConfirmButton
            label="Elimina voce"
            question="Eliminare questa voce? Quanto già pagato diventa credito."
            confirmLabel="Elimina"
            onConfirm={() => {
              change((database) => removeCharge(database, charge.id))
              notify({ text: 'Voce eliminata' })
              onClose()
            }}
          />
        </div>
      )}
    </Dialog>
  )
}

export function AddChargeDialog({ tenancy, onClose }: Props) {
  const { change, notify, today } = useApp()
  const save = (values: FormValues) => {
    const description = values.required('description', 'descrizione')
    const amount = values.money('amount', 'Importo', { required: true })
    if (amount === 0) throw new FormError('L’importo non può essere zero.', 'amount')
    change((database) =>
      addCharge(database, {
        tenancy_id: tenancy.id,
        kind: 'expense',
        amount,
        description,
        due_date: values.date('due_date') ?? today,
      }),
    )
    notify({ text: 'Spesa aggiunta' })
    onClose()
  }
  return (
    <Dialog title="Aggiungi una spesa" onClose={onClose}>
      <p>Solo per questo inquilino. Le bollette da dividere si aggiungono dall’immobile.</p>
      <Form onSubmit={save} submitLabel="Aggiungi" onCancel={onClose}>
        <Field label="Descrizione" name="description" />
        <MoneyField label="Importo" name="amount" />
        <Field label="Da pagare entro" name="due_date" type="date" defaultValue={addDays(today, 10)} />
      </Form>
    </Dialog>
  )
}

export function ReturnDepositDialog({ tenancy, held, onClose }: Props & { held: number }) {
  const { db, change, notify, today } = useApp()
  const save = (values: FormValues) => {
    change((database) =>
      returnDeposit(database, {
        tenancyId: tenancy.id,
        date: values.required('date', 'data'),
        amount: values.money('amount', 'Importo', { required: true }),
        holder: values.text('holder'),
        notes: values.text('notes'),
      }),
    )
    notify({ text: 'Restituzione registrata' })
    onClose()
  }
  return (
    <Dialog title="Restituisci la cauzione" onClose={onClose}>
      <p>Cauzione rimasta: {formatMoney(held)}.</p>
      <Form onSubmit={save} submitLabel="Registra" onCancel={onClose}>
        <MoneyField label="Importo restituito" name="amount" cents={held} />
        <Field label="Data" name="date" type="date" defaultValue={today} />
        <Field label="Restituita da" name="holder" list="returners" />
        <datalist id="returners">
          {getSettings(db).receivers.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <Field label="Note" name="notes" />
      </Form>
    </Dialog>
  )
}
