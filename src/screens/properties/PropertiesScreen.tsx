import { useApp } from '../../app/context'
import type { Row } from '../../db/schema'
import { listTenancies } from '../../domain/overview'
import { Due, ListRow } from '../../ui/parts'

export function PropertiesScreen() {
  const { db, canEdit, today } = useApp()
  const properties = db.all<Row<'property'>>('SELECT * FROM property ORDER BY name COLLATE NOCASE')
  const tenancies = listTenancies(db, today)

  const row = (property: Row<'property'>) => {
    const here = tenancies.filter((tenancy) => tenancy.property_id === property.id)
    const current = here.filter((tenancy) => tenancy.status === 'current')
    return (
      <ListRow
        key={property.id}
        href={`#/immobili/${property.id}`}
        title={property.name}
        detail={current.map((tenancy) => tenancy.name).join(', ') || 'Nessun inquilino'}
        side={here.length > 0 && <Due cents={here.reduce((sum, tenancy) => sum + tenancy.due, 0)} />}
      />
    )
  }
  const active = properties.filter((property) => !property.archived)
  const archived = properties.filter((property) => property.archived)

  return (
    <>
      <div className="title">
        <h1>Immobili</h1>
        {canEdit && (
          <a className="button" href="#/immobili/nuovo">
            Aggiungi immobile
          </a>
        )}
      </div>
      {active.length > 0 ? (
        <ul className="list">{active.map(row)}</ul>
      ) : (
        <p className="muted">Nessun immobile.</p>
      )}
      {archived.length > 0 && (
        <details>
          <summary>Archiviati ({archived.length})</summary>
          <ul className="list">{archived.map(row)}</ul>
        </details>
      )}
    </>
  )
}
