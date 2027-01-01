import { useApp } from '../../app/context'
import { navigate } from '../../app/router'
import type { Row } from '../../db/schema'
import { changeTerms, termsFor } from '../../domain/charges'
import { monthOf } from '../../domain/dates'
import { listTenancies, type TenancyView } from '../../domain/overview'
import { canRemoveProperty, removeProperty } from '../../domain/properties'
import { getSettings } from '../../domain/settings'
import { ConfirmButton } from '../../ui/Dialog'
import { formatDate } from '../../ui/format'
import { shareLabel, SUPPLY_LABELS } from '../../ui/labels'
import { Due, Facts, ListRow, Section } from '../../ui/parts'

const WHOLE = 10000

export function PropertyScreen({ property }: { property: Row<'property'> }) {
  const { db, change, canEdit, notify, today } = useApp()
  const { id } = property
  const tenancies = listTenancies(db, today, { propertyId: id })
  const present = tenancies.filter((tenancy) => tenancy.status !== 'past')
  const past = tenancies.filter((tenancy) => tenancy.status === 'past')
  const supplies = db.all<Row<'supply'>>('SELECT * FROM supply WHERE property_id = ? ORDER BY id', [id])
  const owner = getSettings(db).ownerName || 'del proprietario'

  const share = (tenancy: TenancyView) =>
    termsFor(
      db.all<Row<'tenancy_terms'>>('SELECT * FROM tenancy_terms WHERE tenancy_id = ?', [tenancy.id]),
      monthOf(today),
    )
  const sharing = tenancies.filter((tenancy) => tenancy.status === 'current')
  const shares = sharing.reduce((sum, tenancy) => sum + (share(tenancy)?.bill_share ?? 0), 0)

  const shareEqually = () => {
    change((database) => {
      for (const tenancy of sharing) {
        changeTerms(database, tenancy.id, monthOf(today), {
          rent: share(tenancy)!.rent,
          billShare: Math.floor(WHOLE / sharing.length),
        })
      }
    })
    notify({ text: 'Quote aggiornate da questo mese' })
  }

  const row = (tenancy: TenancyView) => (
    <ListRow
      key={tenancy.id}
      href={`#/inquilini/${tenancy.id}`}
      title={tenancy.name}
      detail={[
        tenancy.status === 'future' && `Dal ${formatDate(tenancy.start_date)}`,
        tenancy.end_date && `Fino al ${formatDate(tenancy.end_date)}`,
        tenancy.status !== 'past' && `Bollette ${shareLabel(share(tenancy)?.bill_share ?? 0)}`,
      ]
        .filter(Boolean)
        .join(' · ')}
      side={<Due cents={tenancy.due} />}
    />
  )

  return (
    <>
      <div className="title">
        <h1>{property.name}</h1>
        {canEdit && (
          <a className="button" href={`#/immobili/${id}/modifica`}>
            Modifica
          </a>
        )}
      </div>
      {property.archived === 1 && <p className="notice">Questo immobile è archiviato.</p>}

      <Section
        title="Inquilini"
        action={
          canEdit &&
          !property.archived && (
            <a className="button" href={`#/inquilini/nuovo?immobile=${id}`}>
              Nuovo inquilino
            </a>
          )
        }
      >
        {present.length > 0 ? (
          <ul className="list">{present.map(row)}</ul>
        ) : (
          <p className="muted">Nessun inquilino.</p>
        )}
        {sharing.length > 0 && Math.abs(shares - WHOLE) > 10 && (
          <div className="notice">
            <p>
              Le quote delle bollette arrivano a {shareLabel(shares)}.{' '}
              {shares < WHOLE
                ? 'Il resto è a carico del proprietario.'
                : 'Le bollette saranno divise in proporzione.'}
            </p>
            {canEdit && <button onClick={shareEqually}>Dividi in parti uguali</button>}
          </div>
        )}
        {past.length > 0 && (
          <details>
            <summary>Inquilini passati ({past.length})</summary>
            <ul className="list">{past.map(row)}</ul>
          </details>
        )}
        {canEdit && tenancies.length > 0 && (
          <div className="actions">
            <a className="button" href={`#/immobili/${id}/bolletta`}>
              Aggiungi bolletta o spesa
            </a>
          </div>
        )}
      </Section>

      <Section
        title="Forniture"
        action={
          canEdit && (
            <a className="button" href={`#/immobili/${id}/fornitura/nuova`}>
              Aggiungi fornitura
            </a>
          )
        }
      >
        {supplies.length > 0 ? (
          <ul className="list">
            {supplies.map((supply) => (
              <ListRow
                key={supply.id}
                href={canEdit ? `#/immobili/${id}/fornitura/${supply.id}` : undefined}
                title={`${SUPPLY_LABELS[supply.kind]} ${supply.supplier}`}
                detail={[
                  supply.customer_number && `Cliente ${supply.customer_number}`,
                  supply.pod && `POD ${supply.pod}`,
                  supply.pdr && `PDR ${supply.pdr}`,
                  supply.direct_debit === 1 && 'RID',
                  supply.valid_to && `Fino al ${formatDate(supply.valid_to)}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              />
            ))}
          </ul>
        ) : (
          <p className="muted">Nessuna fornitura.</p>
        )}
      </Section>

      <Section title="Dettagli">
        <Facts
          items={[
            ['Tassa rifiuti', property.waste_tax ? 'A carico degli inquilini' : 'Non prevista'],
            [`Riepilogo ${getSettings(db).ownerName ? `di ${owner}` : owner}`, property.in_owner_summary ? 'Compreso' : 'Escluso'],
            ['Note', property.notes],
          ]}
        />
        {canEdit && (
          <div className="actions">
            <button
              onClick={() => {
                change((database) =>
                  database.update('property', id, { archived: property.archived ? 0 : 1 }),
                )
                notify({ text: property.archived ? 'Immobile ripristinato' : 'Immobile archiviato' })
              }}
            >
              {property.archived ? 'Togli dall’archivio' : 'Archivia'}
            </button>
            {canRemoveProperty(db, id) && (
              <ConfirmButton
                label="Elimina"
                question={`Eliminare ${property.name} e le sue forniture?`}
                confirmLabel="Elimina immobile"
                onConfirm={() => {
                  navigate('/immobili', { replace: true })
                  change((database) => removeProperty(database, id))
                  notify({ text: 'Immobile eliminato' })
                }}
              />
            )}
          </div>
        )}
      </Section>
    </>
  )
}
