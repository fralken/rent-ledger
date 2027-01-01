import { useApp } from '../../app/context'
import { monthOf } from '../../domain/dates'
import { listTodos, monthSummary, type Todo } from '../../domain/overview'
import { capitalize, formatDate, formatMoney, formatMonth, formatNearDate } from '../../ui/format'
import { ListRow, Section } from '../../ui/parts'

const TODO_LABELS: Record<Exclude<Todo['kind'], 'unpaid'>, string> = {
  'deposit-missing': 'Cauzione da ricevere',
  'deposit-to-return': 'Cauzione da restituire',
  ending: 'L’affitto sta per finire',
}

export function HomeScreen() {
  const { db, canEdit, today } = useApp()
  const month = monthOf(today)
  const summary = monthSummary(db, month)
  const todos = listTodos(db, today)
  const unpaid = todos.filter((todo) => todo.kind === 'unpaid')
  const others = todos.filter((todo) => todo.kind !== 'unpaid')
  const hasTenants = db.all('SELECT 1 FROM tenancy LIMIT 1').length > 0

  if (!hasTenants) return <Welcome />

  return (
    <>
      <h1>{capitalize(formatMonth(month))}</h1>
      <section className="card wide" aria-label="Questo mese">
        <dl className="figures">
          <div>
            <dt>Dovuto</dt>
            <dd>{formatMoney(summary.owed)}</dd>
          </div>
          <div>
            <dt>Incassato</dt>
            <dd>{formatMoney(summary.received)}</dd>
          </div>
          <div className={summary.missing > 0 ? 'missing' : undefined}>
            <dt>Manca</dt>
            <dd>{formatMoney(summary.missing)}</dd>
          </div>
        </dl>
        {summary.owed > 0 && (
          <progress max={summary.owed} value={summary.received} aria-label="Parte incassata" />
        )}
        <p className="muted">Affitti, bollette e spese che scadono questo mese.</p>
        {summary.arrears > 0 && (
          <p>
            Arretrati dei mesi precedenti: <strong>{formatMoney(summary.arrears)}</strong>
          </p>
        )}
      </section>

      <Section title="Chi deve pagare">
        {unpaid.length === 0 && <p>Nessuno: è tutto incassato.</p>}
        <ul className="list">
          {unpaid.map((todo) => (
            <ListRow
              key={todo.tenancy.id}
              href={
                canEdit
                  ? `#/pagamenti/nuovo?inquilino=${todo.tenancy.id}`
                  : `#/inquilini/${todo.tenancy.id}`
              }
              title={todo.tenancy.name}
              detail={[todo.tenancy.propertyName, todo.tenancy.payerName && `paga ${todo.tenancy.payerName}`]
                .filter(Boolean)
                .join(' · ')}
              side={
                <>
                  {formatMoney(todo.amount)}
                  {todo.overdue > 0 ? (
                    <span className="tag due">Scaduto dal {formatNearDate(todo.since, today)}</span>
                  ) : (
                    <span className="tag">Entro il {formatNearDate(todo.since, today)}</span>
                  )}
                </>
              }
            />
          ))}
        </ul>
      </Section>

      {others.length > 0 && (
        <Section title="Da fare">
          <ul className="list">
            {others.map((todo) => (
              <ListRow
                key={`${todo.kind}-${todo.tenancy.id}`}
                href={
                  canEdit && todo.kind === 'deposit-missing'
                    ? `#/pagamenti/nuovo?inquilino=${todo.tenancy.id}&cauzione=1`
                    : `#/inquilini/${todo.tenancy.id}`
                }
                title={TODO_LABELS[todo.kind as keyof typeof TODO_LABELS]}
                detail={`${todo.tenancy.name}, ${todo.tenancy.propertyName}`}
                side={todo.kind === 'ending' ? formatDate(todo.date) : 'amount' in todo && formatMoney(todo.amount)}
              />
            ))}
          </ul>
        </Section>
      )}
    </>
  )
}

/** The first steps, until there is a tenant. */
function Welcome() {
  const { db, canEdit } = useApp()
  const hasProperties = db.all('SELECT 1 FROM property LIMIT 1').length > 0
  return (
    <>
      <h1>Benvenuti</h1>
      {!canEdit ? (
        <p>Il database non contiene ancora inquilini.</p>
      ) : hasProperties ? (
        <>
          <p>Ora aggiungi un inquilino: da lì l’app calcola che cosa deve pagare.</p>
          <div className="actions">
            <a className="button primary" href="#/inquilini/nuovo">
              Nuovo inquilino
            </a>
            <a className="button" href="#/immobili/nuovo">
              Aggiungi un altro immobile
            </a>
          </div>
        </>
      ) : (
        <>
          <p>Comincia dal primo immobile. Gli altri si aggiungono quando vuoi.</p>
          <div className="actions">
            <a className="button primary" href="#/immobili/nuovo">
              Aggiungi immobile
            </a>
          </div>
        </>
      )}
    </>
  )
}
