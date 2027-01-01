import { useApp } from '../../app/context'
import { navigate } from '../../app/router'
import type { Row } from '../../db/schema'
import { getSettings } from '../../domain/settings'
import { Checkbox, Choice, Field, Form, TextArea, type FormValues } from '../../ui/Form'
import { FormError } from '../../ui/messages'

const TYPES = [
  ['apartment', 'Appartamento'],
  ['garage', 'Box'],
  ['other', 'Altro'],
] as const

/** Adds a property, or changes the given one. */
export function PropertyForm({ property }: { property?: Row<'property'> }) {
  const { db, change, notify } = useApp()
  const { ownerName } = getSettings(db)

  const save = (values: FormValues) => {
    const name = values.required('name', 'nome')
    const same = db.first<{ id: number }>(
      'SELECT id FROM property WHERE name = ? COLLATE NOCASE AND id IS NOT ?',
      [name, property?.id ?? null],
    )
    if (same) throw new FormError('Esiste già un immobile con questo nome.', 'name')
    const row = {
      name,
      type: values.text('type') as Row<'property'>['type'],
      waste_tax: values.flag('waste_tax'),
      in_owner_summary: values.flag('in_owner_summary'),
      notes: values.text('notes'),
    }
    const id = change((database) => {
      if (!property) return database.insert('property', row)
      database.update('property', property.id, row)
      return property.id
    })
    notify({ text: property ? 'Immobile aggiornato' : 'Immobile aggiunto' })
    navigate(`/immobili/${id}`, { replace: true })
  }

  return (
    <>
      <h1>{property ? 'Modifica immobile' : 'Nuovo immobile'}</h1>
      <Form
        onSubmit={save}
        submitLabel={property ? 'Salva' : 'Aggiungi'}
        onCancel={() => history.back()}
      >
        <Field
          label="Nome"
          name="name"
          defaultValue={property?.name}
          hint="Come lo chiamate voi, per esempio la via e il piano."
        />
        <Choice label="Tipo" name="type" options={TYPES} defaultValue={property?.type ?? 'apartment'} />
        <Checkbox
          label="Gli inquilini pagano la tassa rifiuti"
          name="waste_tax"
          defaultChecked={property?.waste_tax === 1}
        />
        <Checkbox
          label={`Nel riepilogo mensile ${ownerName ? `di ${ownerName}` : 'del proprietario'}`}
          name="in_owner_summary"
          defaultChecked={property?.in_owner_summary === 1}
        />
        <TextArea label="Note" name="notes" defaultValue={property?.notes} />
      </Form>
    </>
  )
}
