import type { ReactNode } from 'react'
import { formatMoney } from './format'

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="section" aria-label={title}>
      <div className="title">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

interface RowProps {
  title: ReactNode
  detail?: ReactNode
  /** On the right, usually an amount. */
  side?: ReactNode
  href?: string
  onClick?: () => void
}

/** A line of a list. With href or onClick, the whole line can be pressed. */
export function ListRow({ title, detail, side, href, onClick }: RowProps) {
  const content = (
    <>
      <span className="row-text">
        <span>{title}</span>
        {detail && <small className="muted">{detail}</small>}
      </span>
      {side !== undefined && <span className="row-side">{side}</span>}
    </>
  )
  return (
    <li className="row">
      {href ? (
        <a href={href}>{content}</a>
      ) : onClick ? (
        <button type="button" onClick={onClick}>
          {content}
        </button>
      ) : (
        <div>{content}</div>
      )}
    </li>
  )
}

/** Money still to be paid, or that all is well. Never told by color alone. */
export function Due({ cents }: { cents: number }) {
  if (cents <= 0) return <span className="tag ok">In regola</span>
  return <span className="tag due">Mancano {formatMoney(cents)}</span>
}

export function Facts({ items }: { items: (readonly [string, ReactNode] | null | false)[] }) {
  return (
    <dl className="facts">
      {items.map((item) =>
        item && item[1] ? (
          <div key={item[0]}>
            <dt>{item[0]}</dt>
            <dd>{item[1]}</dd>
          </div>
        ) : null,
      )}
    </dl>
  )
}

export function NotFound({ what }: { what: string }) {
  return (
    <>
      <h1>{what} non trovato</h1>
      <p>Forse è stato eliminato. Torna indietro e scegli dall’elenco.</p>
    </>
  )
}
