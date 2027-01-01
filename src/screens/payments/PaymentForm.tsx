import { useState } from 'react'
import { useApp } from '../../app/context'
import { navigate } from '../../app/router'
import type { IsoMonth, PaymentMethod, Row } from '../../db/schema'
import { addMonths } from '../../domain/dates'
import { fullName, listDeposits, listTenancies, type TenancyView } from '../../domain/overview'
import { recordPayment, removePayment, replacePayment, type PaymentPart } from '../../domain/payments'
import { proposePayment, type PaymentLine } from '../../domain/proposal'
import { getSettings, saveSettings } from '../../domain/settings'
import { Choice, Field, Form, Select, TextArea, type FormValues } from '../../ui/Form'
import { capitalize, formatDate, formatMoney } from '../../ui/format'
import { chargeLabel } from '../../ui/labels'
import { FormError } from '../../ui/messages'
import { moneyToText, parseMoney } from '../../ui/money'

const METHODS = [
  ['cash', 'Contanti'],
  ['transfer', 'Bonifico'],
  ['deposit', 'Da cauzione'],
] as const

const payerOf = (tenancy: TenancyView) => tenancy.payer_id ?? tenancy.person_id

/** The tenancies a person pays for, the given one first and those already over last. */
function tenanciesPaidBy(tenancies: TenancyView[], payer: number, first: number | null): number[] {
  const order = (tenancy: TenancyView) =>
    tenancy.id === first ? 0 : tenancy.status === 'past' ? 2 : 1
  return tenancies
    .filter((tenancy) => payerOf(tenancy) === payer)
    .filter((tenancy) => tenancy.id === first || tenancy.status !== 'past' || tenancy.due > 0)
    .sort((a, b) => order(a) - order(b))
    .map((tenancy) => tenancy.id)
}

/** The split already recorded, by line of the form. */
function recordedAmounts(
  parts: (Pick<Row<'payment_allocation'>, 'tenancy_id' | 'charge_id' | 'amount'> & {
    kind: string | null
    period_from: string | null
  })[],
  deposits: Row<'deposit_movement'>[],
): Record<string, string> {
  return Object.fromEntries([
    ...parts
      .filter((part) => part.charge_id !== null)
      .map((part) => [
        `charge-${part.tenancy_id}-${part.kind === 'rent' ? part.period_from : part.charge_id}`,
        moneyToText(part.amount),
      ]),
    ...deposits.map((deposit) => [`deposit-${deposit.tenancy_id}`, moneyToText(deposit.amount)]),
  ])
}

interface Props {
  tenancyId?: number | null
  /** Opened to receive the deposit. */
  withDeposit?: boolean
  /** The payment to correct. */
  replacing?: Row<'payment'>
}

export function PaymentForm({ tenancyId = null, withDeposit = false, replacing }: Props) {
  const { db, change, notify, today } = useApp()
  const tenancies = listTenancies(db, today)
  const byId = new Map(tenancies.map((tenancy) => [tenancy.id, tenancy]))

  const [start] = useState(() => {
    if (!replacing) {
      const tenancy = tenancyId === null ? undefined : byId.get(tenancyId)
      const payer = tenancy ? payerOf(tenancy) : 0
      return {
        payer,
        chosen: payer ? tenanciesPaidBy(tenancies, payer, tenancyId) : [],
        typed: {},
        advance: {},
      }
    }
    const parts = db.all<Parameters<typeof recordedAmounts>[0][number]>(
      `SELECT a.tenancy_id, a.charge_id, a.amount, c.kind, c.period_from
       FROM payment_allocation a LEFT JOIN charge c ON c.id = a.charge_id
       WHERE a.payment_id = ? ORDER BY a.id`,
      [replacing.id],
    )
    const deposits = db.all<Row<'deposit_movement'>>(
      "SELECT * FROM deposit_movement WHERE payment_id = ? AND kind = 'received'",
      [replacing.id],
    )
    return {
      payer: replacing.payer_id ?? 0,
      chosen: [...new Set([...parts, ...deposits].map((entry) => entry.tenancy_id))],
      typed: recordedAmounts(parts, deposits),
      // Months charged only for this payment would be missing from the proposal.
      advance: Object.fromEntries(
        parts
          .filter((part) => part.kind === 'rent')
          .sort((a, b) => a.period_from!.localeCompare(b.period_from!))
          .map((part) => [part.tenancy_id, part.period_from!]),
      ),
    }
  })

  const [payer, setPayer] = useState(start.payer)
  const [chosen, setChosen] = useState<number[]>(start.chosen)
  const [method, setMethod] = useState<PaymentMethod>(replacing?.method ?? 'cash')
  /** Null while the app proposes all that is due. */
  const [amountText, setAmountText] = useState<string | null>(
    replacing ? moneyToText(replacing.amount) : null,
  )
  const [advance, setAdvance] = useState<Record<number, IsoMonth>>(start.advance)
  /** Amounts typed by hand, by line. */
  const [typed, setTyped] = useState<Record<string, string>>(start.typed)
  /** While correcting, lines not in the old payment start empty instead of with a proposal. */
  const [asRecorded, setAsRecorded] = useState(replacing !== undefined)

  const fromDeposit = method === 'deposit'
  const proposal = proposePayment(db, {
    tenancyIds: chosen,
    amount: amountText === null ? null : (parseMoney(amountText) ?? 0),
    advance,
    withDeposit,
    fromDeposit,
    replacing: replacing?.id,
  })
  const { amount } = proposal
  const lines = proposal.lines
    .filter((line) => line.part.to !== 'credit')
    .map((line) => {
      const text = typed[line.key] ?? (asRecorded ? '' : moneyText(line.part.amount))
      return { ...line, text, value: text.trim() === '' ? 0 : parseMoney(text) }
    })
  const rest = amount - lines.reduce((sum, line) => sum + (line.value ?? 0), 0)

  const propose = () => {
    setTyped({})
    setAsRecorded(false)
  }
  const choosePayer = (id: number) => {
    setPayer(id)
    setChosen(id ? tenanciesPaidBy(tenancies, id, null) : [])
    setAdvance({})
    propose()
  }

  const people = new Map(
    db.all<Row<'person'>>('SELECT * FROM person').map((person) => [person.id, fullName(person)]),
  )
  const payers = [...new Set(tenancies.map(payerOf))]
    .map((id) => {
      const over = tenancies.every((tenancy) => payerOf(tenancy) !== id || tenancy.status === 'past')
      return { id, over, name: people.get(id)! }
    })
    .sort((a, b) => Number(a.over) - Number(b.over) || a.name.localeCompare(b.name))
  const notChosen = tenancies.filter(
    (tenancy) => !chosen.includes(tenancy.id) && (tenancy.status !== 'past' || tenancy.due > 0),
  )

  const settings = getSettings(db)
  const last = db.first<Row<'payment'>>(
    'SELECT * FROM payment WHERE payer_id = ? AND method = ? ORDER BY date DESC, id DESC',
    [payer, method],
  )
  const held = chosen.map((id) => listDeposits(db, today, { tenancyId: id })[0])

  const save = (values: FormValues) => {
    if (!payer && !replacing) throw new FormError('Scegli chi paga.', 'payer')
    if (chosen.length === 0) throw new FormError('Scegli per chi è il pagamento.')
    if (amountText !== null && parseMoney(amountText) === null) {
      throw new FormError('Importo: scrivi un importo, per esempio 600,50.', 'amount')
    }
    if (amount === 0) throw new FormError('L’importo non può essere zero.', 'amount')
    for (const line of lines) {
      if (line.value === null) throw new FormError('Una voce non è un importo valido.', line.key)
      if (line.value > line.due!) {
        throw new FormError(
          `${lineLabel(line, byId, false)}: il massimo è ${formatMoney(line.due!)}.`,
          line.key,
        )
      }
    }
    if (rest < 0) {
      throw new FormError(
        `Le voci superano l’importo di ${formatMoney(-rest)}. Correggi l’importo o le voci.`,
      )
    }
    const parts: PaymentPart[] = lines
      .filter((line) => line.value! > 0)
      .map((line) => ({ ...line.part, amount: line.value! }))
    if (rest > 0) parts.push({ to: 'credit', tenancyId: chosen[0]!, amount: rest })

    const receiver = fromDeposit
      ? (held.find((deposit) => deposit?.holder)?.holder ?? '')
      : values.text('receiver')
    const account = values.text('account')
    const payment = {
      date: values.required('date', 'data'),
      amount,
      method,
      payer_id: payer || null,
      receiver,
      account,
      notes: values.text('notes'),
      parts,
    }
    const id = change((database) => {
      // Names typed once are offered the next time.
      const { receivers, accounts } = getSettings(database)
      if (receiver && !receivers.includes(receiver)) {
        saveSettings(database, { receivers: [...receivers, receiver] })
      }
      if (account && !accounts.includes(account)) {
        saveSettings(database, { accounts: [...accounts, account] })
      }
      return replacing
        ? replacePayment(database, replacing.id, payment)
        : recordPayment(database, payment)
    })
    const page = `/pagamenti/${id}`
    navigate(page, { replace: true })
    if (replacing) {
      notify({ text: 'Pagamento corretto' })
      return
    }
    notify({
      text: `Registrati ${formatMoney(amount)}`,
      undo: () => {
        change((database) => removePayment(database, id))
        notify({ text: 'Pagamento annullato' })
        if (location.hash === `#${page}`) history.back()
      },
    })
  }

  return (
    <>
      <h1>{replacing ? 'Correggi il pagamento' : 'Registra pagamento'}</h1>
      {payers.length === 0 ? (
        <p>
          Prima <a href="#/inquilini/nuovo">aggiungi un inquilino</a>.
        </p>
      ) : (
        <Form
          onSubmit={save}
          submitLabel={replacing ? 'Salva la correzione' : 'Registra'}
          onCancel={() => history.back()}
        >
          <Select
            label="Chi paga"
            name="payer"
            value={payer}
            onChange={(value) => (replacing ? setPayer(Number(value)) : choosePayer(Number(value)))}
            options={[
              [0, replacing ? 'Non indicato' : 'Scegli…'],
              ...payers.map(({ id, name, over }) => [id, over ? `${name} (terminato)` : name] as const),
            ]}
          />

          {(chosen.length > 1 || (chosen[0] && payerOf(byId.get(chosen[0])!) !== payer)) && (
            <div className="field">
              <span>Per</span>
              <ul className="chips" aria-label="Per chi è il pagamento">
                {chosen.map((id) => (
                  <li key={id}>
                    {byId.get(id)!.name}
                    {chosen.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Togli ${byId.get(id)!.name}`}
                        onClick={() => {
                          setChosen(chosen.filter((other) => other !== id))
                          propose()
                        }}
                      >
                        ×
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {chosen.length > 0 && notChosen.length > 0 && (
            <Select
              label="Paga anche per un altro inquilino"
              name="other"
              value=""
              onChange={(value) => {
                setChosen([...chosen, Number(value)])
                propose()
              }}
              options={[
                ['', 'No'],
                ...notChosen.map(({ id, name, propertyName }) => [id, `${name}, ${propertyName}`] as const),
              ]}
            />
          )}

          {chosen.length > 0 && (
            <>
              <Choice
                label="Come"
                name="method"
                options={METHODS}
                value={method as (typeof METHODS)[number][0]}
                onChange={(value) => {
                  setMethod(value)
                  propose()
                }}
              />
              <Field
                label="Importo"
                name="amount"
                inputMode="decimal"
                value={amountText ?? moneyText(amount)}
                onChange={(event) => {
                  setAmountText(event.target.value)
                  propose()
                }}
                hint={
                  fromDeposit
                    ? `Cauzione rimasta: ${formatMoney(held.reduce((sum, d) => sum + (d?.held ?? 0), 0))}.`
                    : amountText === null && amount > 0
                      ? 'È tutto il dovuto: correggilo se hai ricevuto un’altra cifra.'
                      : undefined
                }
              />
              <Field label="Data" name="date" type="date" defaultValue={replacing?.date ?? today} />
              {!fromDeposit && (
                <div className="columns" key={`${payer}-${method}`}>
                  <Field
                    label="Chi ha ricevuto"
                    name="receiver"
                    list="receivers"
                    defaultValue={replacing?.receiver ?? last?.receiver}
                  />
                  {method === 'transfer' && (
                    <Field
                      label="Su quale conto"
                      name="account"
                      list="accounts"
                      defaultValue={replacing?.account ?? last?.account}
                    />
                  )}
                  <datalist id="receivers">
                    {settings.receivers.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                  <datalist id="accounts">
                    {settings.accounts.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                </div>
              )}

              <fieldset className="group lines">
                <legend>Che cosa copre</legend>
                {lines.length === 0 && <p className="muted">Non c’è nulla da pagare.</p>}
                {lines.map((line) => (
                  <Field
                    key={line.key}
                    label={lineLabel(line, byId, chosen.length > 1)}
                    hint={lineHint(line, today)}
                    name={line.key}
                    inputMode="decimal"
                    placeholder="0,00"
                    value={line.text}
                    onChange={(event) => setTyped({ ...typed, [line.key]: event.target.value })}
                  />
                ))}
                <p className="total">
                  <span>{rest < 0 ? 'Le voci superano l’importo di' : 'Resta a credito'}</span>
                  <strong>{formatMoney(Math.abs(rest))}</strong>
                </p>
                <div className="actions">
                  {!fromDeposit &&
                    chosen.map((id) => {
                      const next = nextMonths(byId.get(id)!, advance[id] ?? lastCharged(db, id))
                      return (
                        next && (
                          <button
                            key={id}
                            type="button"
                            onClick={() => {
                              setAdvance({ ...advance, [id]: next })
                              propose()
                            }}
                          >
                            Aggiungi {byId.get(id)!.pay_every_months === 1 ? 'un mese' : 'un periodo'} in
                            anticipo{chosen.length > 1 && ` per ${byId.get(id)!.name}`}
                          </button>
                        )
                      )
                    })}
                  {(Object.keys(typed).length > 0 || asRecorded) && (
                    <button type="button" onClick={propose}>
                      Dividi di nuovo
                    </button>
                  )}
                </div>
              </fieldset>
              <TextArea label="Note" name="notes" defaultValue={replacing?.notes} />
            </>
          )}
        </Form>
      )}
    </>
  )
}

const moneyText = (cents: number) => (cents > 0 ? moneyToText(cents) : '')

function lineLabel(line: PaymentLine, tenancies: Map<number, TenancyView>, withName: boolean) {
  const what = line.charge ? capitalize(chargeLabel(line.charge)) : 'Cauzione'
  return withName ? `${what}, ${tenancies.get(line.part.tenancyId)!.name}` : what
}

function lineHint(line: PaymentLine, today: string): string {
  const due = `Da pagare ${formatMoney(line.due!)}`
  if (!line.charge) return due
  const { due_date, estimated } = line.charge
  return `${due}, ${due_date < today ? 'scaduto' : 'scade'} il ${formatDate(due_date)}${estimated ? ', stimato' : ''}`
}

const lastCharged = (db: ReturnType<typeof useApp>['db'], tenancyId: number): IsoMonth | null =>
  db.first<{ month: IsoMonth | null }>(
    "SELECT max(period_from) AS month FROM charge WHERE tenancy_id = ? AND kind = 'rent'",
    [tenancyId],
  )?.month ?? null

/** The last month of the next payment period, or null when the tenancy ends before it. */
function nextMonths(tenancy: TenancyView, last: IsoMonth | null): IsoMonth | null {
  const first = last === null ? tenancy.rent_from : addMonths(last, 1)
  if (tenancy.end_date !== null && first > tenancy.end_date) return null
  return addMonths(first, tenancy.pay_every_months - 1)
}
