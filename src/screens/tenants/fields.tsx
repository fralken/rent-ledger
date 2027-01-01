// Groups of fields shared by the forms for new and existing tenants.
import { useState } from 'react'
import { useApp } from '../../app/context'
import type { Row } from '../../db/schema'
import { fullName } from '../../domain/overview'
import type { PersonRef } from '../../domain/tenancies'
import { Choice, Field, Select, type FormValues } from '../../ui/Form'
import { PERIOD_LABELS } from '../../ui/labels'
import { FormError } from '../../ui/messages'

const NEW = 'new'

export function PersonFields({ prefix, person }: { prefix: string; person?: Row<'person'> }) {
  return (
    <>
      <div className="columns">
        <Field label="Nome" name={`${prefix}first_name`} defaultValue={person?.first_name} />
        <Field label="Cognome" name={`${prefix}last_name`} defaultValue={person?.last_name} />
      </div>
      <Field label="Soprannome" name={`${prefix}nickname`} defaultValue={person?.nickname} />
      <div className="columns">
        <Field
          label="Telefono"
          name={`${prefix}phone`}
          type="tel"
          defaultValue={person?.phone}
          hint="Con il prefisso internazionale, per esempio +39."
        />
        <Field label="E-mail" name={`${prefix}email`} type="email" defaultValue={person?.email} />
      </div>
    </>
  )
}

export function readPerson(values: FormValues, prefix: string) {
  const person = {
    first_name: values.text(`${prefix}first_name`),
    last_name: values.text(`${prefix}last_name`),
    nickname: values.text(`${prefix}nickname`),
    phone: values.text(`${prefix}phone`),
    email: values.text(`${prefix}email`),
  }
  if (!person.first_name && !person.last_name && !person.nickname) {
    throw new FormError('Scrivi almeno un nome.', `${prefix}first_name`)
  }
  return person
}

/** Chooses someone already in the list or takes the details of a new person. */
export function PersonChoice({ prefix, label, selected }: { prefix: string; label: string; selected?: number | null }) {
  const { db } = useApp()
  const people = db.all<Row<'person'>>('SELECT * FROM person ORDER BY first_name, last_name')
  const [choice, setChoice] = useState(String(selected ?? NEW))
  return (
    <>
      {people.length > 0 && (
        <Select
          label={label}
          name={`${prefix}person`}
          value={choice}
          onChange={setChoice}
          options={[
            [NEW, 'Nuova persona'],
            ...people.map((person) => [person.id, fullName(person)] as const),
          ]}
        />
      )}
      {choice === NEW && <PersonFields prefix={prefix} />}
    </>
  )
}

export const readPersonChoice = (values: FormValues, prefix: string): PersonRef =>
  values.id(`${prefix}person`) ?? readPerson(values, prefix)

export function PayerFields({ tenancy }: { tenancy?: Row<'tenancy'> }) {
  const [payer, setPayer] = useState<'tenant' | 'other'>(tenancy?.payer_id ? 'other' : 'tenant')
  return (
    <>
      <Choice
        label="Chi paga"
        name="payer"
        options={[
          ['tenant', 'L’inquilino'],
          ['other', 'Un’altra persona'],
        ]}
        value={payer}
        onChange={setPayer}
      />
      {payer === 'other' && (
        <fieldset className="group">
          <legend>Persona che paga</legend>
          <PersonChoice prefix="payer_" label="Chi è" selected={tenancy?.payer_id} />
        </fieldset>
      )}
    </>
  )
}

export const readPayer = (values: FormValues): PersonRef | null =>
  values.text('payer') === 'other' ? readPersonChoice(values, 'payer_') : null

const LANGUAGES = [
  ['it', 'Italiano'],
  ['en', 'Inglese'],
] as const
const CHANNELS = [
  ['whatsapp', 'WhatsApp'],
  ['email', 'E-mail'],
] as const

export function ReminderFields({ person }: { person?: Row<'person'> }) {
  return (
    <>
      <Choice label="Lingua dei messaggi" name="language" options={LANGUAGES} defaultValue={person?.language ?? 'it'} />
      <Choice label="Inviati con" name="channel" options={CHANNELS} defaultValue={person?.channel ?? 'whatsapp'} />
    </>
  )
}

export const readReminders = (values: FormValues) => ({
  language: values.text('language') as 'it' | 'en',
  channel: values.text('channel') as 'whatsapp' | 'email',
})

export function FrequencyField({ value = 1 }: { value?: 1 | 2 | 3 }) {
  return (
    <Choice
      label="Paga l’affitto"
      name="pay_every_months"
      options={(['1', '2', '3'] as const).map((n) => [n, PERIOD_LABELS[Number(n) as 1 | 2 | 3]] as const)}
      defaultValue={String(value) as '1' | '2' | '3'}
    />
  )
}

export function DueDayField({ value = 1 }: { value?: number }) {
  return (
    <Field
      label="Giorno di scadenza"
      name="due_day"
      type="number"
      min={1}
      max={28}
      defaultValue={value}
      hint="Giorno del mese entro cui pagare, da 1 a 28."
    />
  )
}

export function readDueDay(values: FormValues): number {
  const day = values.number('due_day')
  if (!Number.isInteger(day) || day < 1 || day > 28) {
    throw new FormError('Il giorno di scadenza va da 1 a 28.', 'due_day')
  }
  return day
}

/** A percentage in hundredths: "33,33" gives 3333, the same as cents. */
export function readShare(values: FormValues, name: string): number {
  const share = values.money(name, 'Quota bollette', { required: true })
  if (share > 10000) throw new FormError('La quota bollette va da 0 a 100.', name)
  return share
}
