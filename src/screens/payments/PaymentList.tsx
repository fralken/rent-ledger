import { formatDate, formatMoney } from '../../ui/format'
import { METHOD_LABELS } from '../../ui/labels'
import { ListRow } from '../../ui/parts'
import type { PaymentView } from '../../domain/overview'

/** Payments of several tenants, the latest first. */
export function PaymentList({ payments }: { payments: PaymentView[] }) {
  if (payments.length === 0) return <p className="muted">Nessun pagamento.</p>
  return (
    <ul className="list">
      {payments.map((payment) => (
        <ListRow
          key={payment.id}
          href={`#/pagamenti/${payment.id}`}
          title={payment.tenants.join(', ')}
          detail={[formatDate(payment.date), METHOD_LABELS[payment.method], payment.receiver, payment.account]
            .filter(Boolean)
            .join(' · ')}
          side={formatMoney(payment.amount)}
        />
      ))}
    </ul>
  )
}
