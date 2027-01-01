import { useApp } from '../../app/context'
import { navigate } from '../../app/router'
import type { Row } from '../../db/schema'
import { saveSupply } from '../../domain/properties'
import { ConfirmButton } from '../../ui/Dialog'
import { Checkbox, Choice, Field, Form, TextArea, type FormValues } from '../../ui/Form'
import { SUPPLY_LABELS } from '../../ui/labels'

const KINDS = Object.entries(SUPPLY_LABELS) as [Row<'supply'>['kind'], string][]

export function SupplyForm({ property, supply }: { property: Row<'property'>; supply?: Row<'supply'> }) {
  const { db, change, notify } = useApp()
  const back = `/immobili/${property.id}`
  const used =
    supply &&
    (db.first('SELECT 1 FROM bill WHERE supply_id = ?', [supply.id]) ||
      db.first('SELECT 1 FROM meter_reading WHERE supply_id = ?', [supply.id]))

  const save = (values: FormValues) => {
    change((database) =>
      saveSupply(database, supply?.id ?? null, {
        property_id: property.id,
        kind: values.text('kind') as Row<'supply'>['kind'],
        supplier: values.text('supplier'),
        customer_number: values.text('customer_number'),
        pod: values.text('pod'),
        pdr: values.text('pdr'),
        meter_number: values.text('meter_number'),
        direct_debit: values.flag('direct_debit'),
        valid_from: values.date('valid_from'),
        valid_to: values.date('valid_to'),
        notes: values.text('notes'),
      }),
    )
    notify({ text: 'Fornitura salvata' })
    navigate(back, { replace: true })
  }

  return (
    <>
      <h1>{supply ? 'Modifica fornitura' : 'Nuova fornitura'}</h1>
      <p className="muted">{property.name}</p>
      <Form onSubmit={save} submitLabel="Salva" onCancel={() => history.back()}>
        <Choice label="Tipo" name="kind" options={KINDS} defaultValue={supply?.kind ?? 'electricity'} />
        <Field label="Fornitore" name="supplier" defaultValue={supply?.supplier} />
        <Field
          label="Numero cliente o fornitura"
          name="customer_number"
          defaultValue={supply?.customer_number}
          hint="Basta un codice tra questo, POD e PDR per riconoscere le bollette."
        />
        <Field label="POD (luce)" name="pod" defaultValue={supply?.pod} />
        <Field label="PDR (gas)" name="pdr" inputMode="numeric" defaultValue={supply?.pdr} />
        <Field label="Matricola del contatore" name="meter_number" defaultValue={supply?.meter_number} />
        <Checkbox
          label="Pagata con addebito in conto (RID)"
          name="direct_debit"
          defaultChecked={supply?.direct_debit === 1}
        />
        <div className="columns">
          <Field label="Attiva dal" name="valid_from" type="date" defaultValue={supply?.valid_from ?? ''} />
          <Field label="Attiva fino al" name="valid_to" type="date" defaultValue={supply?.valid_to ?? ''} />
        </div>
        <TextArea label="Note" name="notes" defaultValue={supply?.notes} />
      </Form>
      {supply && !used && (
        <div>
          <ConfirmButton
            label="Elimina fornitura"
            question="Eliminare questa fornitura?"
            confirmLabel="Elimina"
            onConfirm={() => {
              navigate(back, { replace: true })
              change((database) => database.remove('supply', supply.id))
              notify({ text: 'Fornitura eliminata' })
            }}
          />
        </div>
      )}
    </>
  )
}
