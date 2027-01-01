import { useState } from 'react'
import { useApp } from '../../app/context'
import { navigate } from '../../app/router'
import type { Row } from '../../db/schema'
import { listCharges, tenancyBalance, type ChargeState } from '../../domain/allocations'
import { termsFor } from '../../domain/charges'
import { monthOf } from '../../domain/dates'
import { listDeposits, listPayments, type TenancyView } from '../../domain/overview'
import { removeTenancy } from '../../domain/tenancies'
import { ConfirmButton } from '../../ui/Dialog'
import { capitalize, formatDate, formatMoney, formatMonth } from '../../ui/format'
import { chargeLabel, METHOD_LABELS, PERIOD_LABELS, shareLabel } from '../../ui/labels'
import { Facts, ListRow, Section } from '../../ui/parts'
import { AddChargeDialog, ChangeTermsDialog, ChargeDialog, EndTenancyDialog, ReturnDepositDialog } from './dialogs'

const STATUS = { current: '', future: 'Non ancora iniziato', past: 'Terminato' }
const RECENT = 12

type Open = 'terms' | 'end' | 'expense' | 'deposit' | { charge: ChargeState } | null

export function TenantScreen({ tenancy }: { tenancy: TenancyView }) {
  const { db, change, canEdit, notify, today } = useApp()
  const [open, setOpen] = useState<Open>(null)
  const [all, setAll] = useState(false)
  const { id } = tenancy
  const person = db.row('person', tenancy.person_id)
  const { due, credit } = tenancyBalance(db, id)
  const charges = listCharges(db, { tenancyId: id }).reverse()
  const payments = listPayments(db, { tenancyId: id })
  const deposit = listDeposits(db, today, { tenancyId: id })[0]
  const terms = db.all<Row<'tenancy_terms'>>(
    'SELECT * FROM tenancy_terms WHERE tenancy_id = ? ORDER BY valid_from',
    [id],
  )
  const now = termsFor(terms, monthOf(today))
  const canRemove =
    payments.length === 0 && !db.first('SELECT 1 FROM deposit_movement WHERE tenancy_id = ?', [id])
  const close = () => setOpen(null)

  const chargeState = (charge: ChargeState) => {
    if (charge.due === 0) return <span className="tag ok">Pagato</span>
    const late = charge.due_date < today
    const text = charge.paid > 0 ? `Mancano ${formatMoney(charge.due)}` : late ? 'In ritardo' : 'Da pagare'
    return <span className={`tag ${late ? 'due' : ''}`}>{text}</span>
  }

  return (
    <>
      <div className="title">
        <h1>{tenancy.name}</h1>
        {canEdit && (
          <a className="button" href={`#/inquilini/${id}/modifica`}>
            Modifica
          </a>
        )}
      </div>
      <p>
        <a href={`#/immobili/${tenancy.property_id}`}>{tenancy.propertyName}</a>, dal{' '}
        {formatDate(tenancy.start_date)}
        {tenancy.end_date && ` al ${formatDate(tenancy.end_date)}`}
        {STATUS[tenancy.status] && ` · ${STATUS[tenancy.status]}`}
      </p>

      <section className="card" aria-label="Saldo">
        <p className="figure">
          <span>{due > 0 ? 'Da pagare' : credit > 0 ? 'A credito' : 'Saldo'}</span>
          <strong>{formatMoney(due > 0 ? due : credit)}</strong>
        </p>
        {tenancy.payerName && <p>Paga {tenancy.payerName}.</p>}
        {canEdit && (
          <a className="button primary" href={`#/pagamenti/nuovo?inquilino=${id}`}>
            Registra un suo pagamento
          </a>
        )}
      </section>

      <Section
        title="Voci"
        action={canEdit && <button onClick={() => setOpen('expense')}>Aggiungi spesa</button>}
      >
        {charges.length === 0 && <p className="muted">Nessuna voce.</p>}
        <ul className="list">
          {(all ? charges : charges.slice(0, RECENT)).map((charge) => (
            <ListRow
              key={charge.id}
              title={capitalize(chargeLabel(charge))}
              detail={`Scade il ${formatDate(charge.due_date)}${charge.estimated ? ' · stimata' : ''}`}
              side={
                <>
                  {formatMoney(charge.amount)}
                  {chargeState(charge)}
                </>
              }
              onClick={canEdit ? () => setOpen({ charge }) : undefined}
            />
          ))}
        </ul>
        {!all && charges.length > RECENT && (
          <div>
            <button onClick={() => setAll(true)}>Mostra tutte ({charges.length})</button>
          </div>
        )}
      </Section>

      <Section title="Pagamenti">
        {payments.length === 0 && <p className="muted">Nessun pagamento.</p>}
        <ul className="list">
          {payments.map((payment) => (
            <ListRow
              key={payment.id}
              href={`#/pagamenti/${payment.id}`}
              title={formatDate(payment.date)}
              detail={[
                METHOD_LABELS[payment.method],
                payment.payerName !== tenancy.name && payment.payerName,
                payment.tenants.length > 1 && `per ${payment.tenants.join(', ')}`,
              ]
                .filter(Boolean)
                .join(' · ')}
              side={formatMoney(payment.amount)}
            />
          ))}
        </ul>
      </Section>

      <Section
        title="Cauzione"
        action={
          canEdit &&
          deposit &&
          deposit.held > 0 && <button onClick={() => setOpen('deposit')}>Restituisci</button>
        }
      >
        {deposit ? (
          <Facts
            items={[
              ['Concordata', formatMoney(tenancy.agreed_deposit)],
              ['Versata', formatMoney(deposit.received)],
              deposit.kept > 0 && ['Trattenuta', formatMoney(deposit.kept)],
              deposit.returned > 0 && ['Restituita', formatMoney(deposit.returned)],
              ['Rimasta', formatMoney(deposit.held)],
              ['La tiene', deposit.held > 0 && deposit.holder],
            ]}
          />
        ) : (
          <p className="muted">Nessuna cauzione.</p>
        )}
      </Section>

      <Section
        title="Affitto"
        action={canEdit && <button onClick={() => setOpen('terms')}>Cambia canone o quota</button>}
      >
        <Facts
          items={[
            ['Canone', now && formatMoney(now.rent)],
            ['Quota bollette', now && shareLabel(now.bill_share)],
            ['Paga', `${PERIOD_LABELS[tenancy.pay_every_months]}, entro il giorno ${tenancy.due_day}`],
            terms.length > 1 && [
              'Variazioni',
              terms
                .map((t) => `${formatMonth(t.valid_from)}: ${formatMoney(t.rent)}, bollette ${shareLabel(t.bill_share)}`)
                .join('; '),
            ],
            ['Note', tenancy.notes],
          ]}
        />
      </Section>

      <Section title="Contatti">
        <Facts
          items={[
            ['Telefono', person.phone && <a href={`tel:${person.phone.replace(/\s/g, '')}`}>{person.phone}</a>],
            ['E-mail', person.email && <a href={`mailto:${person.email}`}>{person.email}</a>],
            [
              'Messaggi',
              `In ${person.language === 'it' ? 'italiano' : 'inglese'}, con ${person.channel === 'whatsapp' ? 'WhatsApp' : 'e-mail'}`,
            ],
          ]}
        />
      </Section>

      {canEdit && (
        <div className="actions">
          <button onClick={() => setOpen('end')}>
            {tenancy.end_date ? 'Cambia la data di fine' : 'Segna la fine dell’affitto'}
          </button>
          {canRemove && (
            <ConfirmButton
              label="Elimina"
              question={`Eliminare l’affitto di ${tenancy.name}? Si può fare perché non ci sono ancora pagamenti.`}
              confirmLabel="Elimina affitto"
              onConfirm={() => {
                navigate('/inquilini', { replace: true })
                change((database) => removeTenancy(database, id))
                notify({ text: 'Affitto eliminato' })
              }}
            />
          )}
        </div>
      )}

      {open === 'terms' && <ChangeTermsDialog tenancy={tenancy} onClose={close} />}
      {open === 'end' && <EndTenancyDialog tenancy={tenancy} onClose={close} />}
      {open === 'expense' && <AddChargeDialog tenancy={tenancy} onClose={close} />}
      {open === 'deposit' && deposit && (
        <ReturnDepositDialog tenancy={tenancy} held={deposit.held} onClose={close} />
      )}
      {open !== null && typeof open === 'object' && <ChargeDialog charge={open.charge} onClose={close} />}
    </>
  )
}
