import { useApp } from '../../app/context'
import { listDeposits, type DepositView } from '../../domain/overview'
import { formatMoney } from '../../ui/format'
import { Facts, ListRow, Section } from '../../ui/parts'

/** The register of deposits. Returns are recorded from the tenant. */
export function DepositsScreen() {
  const { db, today } = useApp()
  const deposits = listDeposits(db, today)
  const open = deposits.filter(({ tenancy, held }) => tenancy.status !== 'past' || held > 0)
  const closed = deposits.filter((deposit) => !open.includes(deposit))
  const holders = [...Map.groupBy(
    deposits.filter((deposit) => deposit.held > 0),
    (deposit) => deposit.holder || 'Non indicato',
  )]

  const row = ({ tenancy, received, held, holder }: DepositView) => (
    <ListRow
      key={tenancy.id}
      href={`#/inquilini/${tenancy.id}`}
      title={tenancy.name}
      detail={[
        tenancy.propertyName,
        `concordata ${formatMoney(tenancy.agreed_deposit)}`,
        received !== tenancy.agreed_deposit && `versata ${formatMoney(received)}`,
        held > 0 && holder && `la tiene ${holder}`,
      ]
        .filter(Boolean)
        .join(' · ')}
      side={
        <>
          {formatMoney(held)}
          {tenancy.status === 'past' && held > 0 && <span className="tag due">Da restituire</span>}
          {tenancy.status !== 'past' && received < tenancy.agreed_deposit && (
            <span className="tag due">Mancano {formatMoney(tenancy.agreed_deposit - received)}</span>
          )}
        </>
      }
    />
  )

  return (
    <>
      <h1>Cauzioni</h1>
      <section className="card wide" aria-label="Totale">
        <p className="figure">
          <span>In custodia</span>
          <strong>{formatMoney(open.reduce((sum, { held }) => sum + held, 0))}</strong>
        </p>
        <Facts
          items={holders.map(
            ([holder, list]) =>
              [holder, formatMoney(list.reduce((sum, { held }) => sum + held, 0))] as const,
          )}
        />
      </section>
      <Section title="Aperte">
        {open.length > 0 ? (
          <ul className="list">{open.map(row)}</ul>
        ) : (
          <p className="muted">Nessuna cauzione.</p>
        )}
      </Section>
      {closed.length > 0 && (
        <details>
          <summary>Chiuse ({closed.length})</summary>
          <ul className="list">{closed.map(row)}</ul>
        </details>
      )}
    </>
  )
}
