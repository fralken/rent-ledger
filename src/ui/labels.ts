import type { ChargeKind, IsoDate, PaymentMethod, Row } from '../db/schema'
import { capitalize, formatDate, formatMonth } from './format'

export const CHARGE_LABELS: Record<ChargeKind, string> = {
  rent: 'Affitto',
  electricity: 'Luce',
  gas: 'Gas',
  waste: 'Tassa rifiuti',
  expense: 'Spesa',
}

export const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Contanti',
  transfer: 'Bonifico',
  deposit: 'Da cauzione',
  adjustment: 'Rettifica',
}

export const SUPPLY_LABELS: Record<Row<'supply'>['kind'], string> = {
  electricity: 'Luce',
  gas: 'Gas',
  both: 'Luce e gas',
}

export const PERIOD_LABELS: Record<1 | 2 | 3, string> = {
  1: 'Ogni mese',
  2: 'Ogni 2 mesi',
  3: 'Ogni 3 mesi',
}

export function periodLabel(from: IsoDate | null, to: IsoDate | null): string {
  if (!from || !to) return ''
  return `${formatDate(from)} – ${formatDate(to)}`
}

/** What a charge is for: "Affitto gennaio 2030", "Luce 1 gen 2030 – 28 feb 2030". */
export function chargeLabel(
  charge: Pick<Row<'charge'>, 'kind' | 'period_from' | 'period_to' | 'description'>,
): string {
  if (charge.kind === 'rent') return `Affitto ${formatMonth(charge.period_from!)}`
  if (charge.kind === 'expense' && charge.description) return charge.description
  return [CHARGE_LABELS[charge.kind], periodLabel(charge.period_from, charge.period_to), charge.description]
    .filter(Boolean)
    .join(' ')
}

/** 3333 gives "33,33%". */
export const shareLabel = (share: number) =>
  `${(share / 100).toLocaleString('it', { maximumFractionDigits: 2 })}%`

export const monthOption = (month: IsoDate) => [month, capitalize(formatMonth(month))] as const
