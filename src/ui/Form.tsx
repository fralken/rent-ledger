import { useId, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react'
import type { IsoDate } from '../db/schema'
import { describeError, FormError } from './messages'
import { moneyToText, parseMoney } from './money'

/** Reads the fields of a form by name. Errors point to the field. */
export class FormValues {
  constructor(private readonly data: FormData) {}

  text(name: string): string {
    return String(this.data.get(name) ?? '').trim()
  }
  required(name: string, label: string): string {
    const value = this.text(name)
    if (!value) throw new FormError(`Manca: ${label}.`, name)
    return value
  }
  /** Cents. An empty field is 0 unless `required`. */
  money(name: string, label: string, { required = false } = {}): number {
    const text = this.text(name)
    if (!text && !required) return 0
    const value = parseMoney(text)
    if (value === null) throw new FormError(`${label}: scrivi un importo, per esempio 600,50.`, name)
    return value
  }
  date(name: string): IsoDate | null {
    return this.text(name) || null
  }
  flag(name: string): 0 | 1 {
    return this.data.has(name) ? 1 : 0
  }
  number(name: string): number {
    return Number(this.text(name))
  }
  id(name: string): number | null {
    return this.number(name) || null
  }
}

interface FormProps {
  onSubmit: (values: FormValues) => void
  submitLabel: string
  children: ReactNode
  onCancel?: () => void
}

/** Shows what is wrong next to the button, and moves to the field. */
export function Form({ onSubmit, submitLabel, children, onCancel }: FormProps) {
  const [error, setError] = useState('')
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    setError('')
    try {
      onSubmit(new FormValues(new FormData(form)))
    } catch (reason) {
      setError(describeError(reason))
      const field =
        reason instanceof FormError && reason.field && form.elements.namedItem(reason.field)
      if (field instanceof HTMLElement) field.focus()
    }
  }
  return (
    <form className="form" onSubmit={submit} noValidate>
      {children}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="actions">
        <button className="primary">{submitLabel}</button>
        {onCancel && (
          <button type="button" onClick={onCancel}>
            Annulla
          </button>
        )}
      </div>
    </form>
  )
}

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  name: string
  hint?: string
}

/** A label, its control and an explanation read after them. */
function Labelled({ label, hint, children }: { label: string; hint?: string; children: (ids: { id: string; 'aria-describedby'?: string }) => ReactNode }) {
  const id = useId()
  const hintId = `${id}-hint`
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({ id, 'aria-describedby': hint ? hintId : undefined })}
      {hint && (
        <small id={hintId} className="muted">
          {hint}
        </small>
      )}
    </div>
  )
}

export function Field({ label, hint, ...input }: FieldProps) {
  return (
    <Labelled label={label} hint={hint}>
      {(ids) => <input autoComplete="off" {...ids} {...input} />}
    </Labelled>
  )
}

export function MoneyField({ cents, ...props }: FieldProps & { cents?: number }) {
  return (
    <Field
      inputMode="decimal"
      placeholder="0,00"
      defaultValue={cents ? moneyToText(cents) : undefined}
      {...props}
    />
  )
}

export function TextArea({ label, name, defaultValue, hint }: { label: string; name: string; defaultValue?: string; hint?: string }) {
  return (
    <Labelled label={label} hint={hint}>
      {(ids) => <textarea {...ids} name={name} rows={3} defaultValue={defaultValue} />}
    </Labelled>
  )
}

export function Checkbox({ label, name, defaultChecked }: { label: string; name: string; defaultChecked?: boolean }) {
  return (
    <label className="check">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} />
      <span>{label}</span>
    </label>
  )
}

interface ChoiceProps<T extends string> {
  label: string
  name: string
  options: readonly (readonly [T, string])[]
  defaultValue?: T
  value?: T
  onChange?: (value: T) => void
}

/** A few options, all visible. */
export function Choice<T extends string>({ label, name, options, defaultValue, value, onChange }: ChoiceProps<T>) {
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      <div>
        {options.map(([option, text]) => (
          <label key={option}>
            <input
              type="radio"
              name={name}
              value={option}
              defaultChecked={value === undefined ? option === defaultValue : undefined}
              checked={value === undefined ? undefined : option === value}
              onChange={() => onChange?.(option)}
            />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

interface SelectProps {
  label: string
  name: string
  options: readonly (readonly [string | number, string])[]
  defaultValue?: string | number
  value?: string | number
  onChange?: (value: string) => void
  hint?: string
}

export function Select({ label, options, onChange, hint, ...select }: SelectProps) {
  return (
    <Labelled label={label} hint={hint}>
      {(ids) => (
        <select {...ids} {...select} onChange={onChange && ((event) => onChange(event.target.value))}>
          {options.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
      )}
    </Labelled>
  )
}
