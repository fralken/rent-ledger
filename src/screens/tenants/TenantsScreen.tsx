import { useState } from 'react'
import { useApp } from '../../app/context'
import { listTenancies, type TenancyView } from '../../domain/overview'
import { formatDate } from '../../ui/format'
import { Field } from '../../ui/Form'
import { Due, ListRow } from '../../ui/parts'

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()

export function TenantsScreen() {
  const { db, canEdit, today } = useApp()
  const [search, setSearch] = useState('')
  const all = listTenancies(db, today)
  const found = all.filter((tenancy) =>
    plain([tenancy.name, tenancy.propertyName, tenancy.payerName].join(' ')).includes(plain(search.trim())),
  )
  const present = found.filter((tenancy) => tenancy.status !== 'past')
  const past = found.filter((tenancy) => tenancy.status === 'past')
  const row = (tenancy: TenancyView) => (
    <ListRow
      key={tenancy.id}
      href={`#/inquilini/${tenancy.id}`}
      title={tenancy.name}
      detail={[
        tenancy.propertyName,
        tenancy.status === 'future' && `dal ${formatDate(tenancy.start_date)}`,
        tenancy.end_date && `fino al ${formatDate(tenancy.end_date)}`,
      ]
        .filter(Boolean)
        .join(' · ')}
      side={<Due cents={tenancy.due} />}
    />
  )
  const hasProperties = db.all('SELECT 1 FROM property WHERE archived = 0').length > 0

  return (
    <>
      <div className="title">
        <h1>Inquilini</h1>
        {canEdit && hasProperties && (
          <a className="button" href="#/inquilini/nuovo">
            Nuovo inquilino
          </a>
        )}
      </div>
      {!hasProperties && (
        <p>
          Prima di tutto <a href="#/immobili/nuovo">aggiungi un immobile</a>.
        </p>
      )}
      {all.length > 0 && (
        <Field
          label="Cerca per nome o immobile"
          name="search"
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      )}
      {present.length > 0 ? (
        <ul className="list">{present.map(row)}</ul>
      ) : (
        <p className="muted">{search ? 'Nessun risultato.' : 'Nessun inquilino.'}</p>
      )}
      {past.length > 0 && (
        <details open={search !== ''}>
          <summary>Passati ({past.length})</summary>
          <ul className="list">{past.map(row)}</ul>
        </details>
      )}
    </>
  )
}
