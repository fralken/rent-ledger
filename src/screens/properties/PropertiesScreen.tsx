import { useApp } from '../../app/context'
import type { Row } from '../../db/schema'

export function PropertiesScreen() {
  const { db, canEdit } = useApp()
  const properties = db.all<Row<'property'>>('SELECT * FROM property ORDER BY name')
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
      <ul className="list">
        {properties.map((property) => (
          <li key={property.id}>{property.name}</li>
        ))}
      </ul>
      {properties.length === 0 && <p className="muted">Nessun immobile.</p>}
    </>
  )
}
