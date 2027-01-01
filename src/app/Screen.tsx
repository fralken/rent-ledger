import type { Row } from '../db/schema'
import { listPayments, listTenancies } from '../domain/overview'
import { HomeScreen } from '../screens/home/HomeScreen'
import {
  IncomeScreen,
  MonthIncomeScreen,
  PropertyIncomeScreen,
} from '../screens/income/IncomeScreen'
import { DepositsScreen } from '../screens/more/DepositsScreen'
import { MoreScreen } from '../screens/more/MoreScreen'
import { PaymentForm } from '../screens/payments/PaymentForm'
import { PaymentScreen } from '../screens/payments/PaymentScreen'
import { PropertiesScreen } from '../screens/properties/PropertiesScreen'
import { PropertyForm } from '../screens/properties/PropertyForm'
import { PropertyScreen } from '../screens/properties/PropertyScreen'
import { SharedChargeForm } from '../screens/properties/SharedChargeForm'
import { SupplyForm } from '../screens/properties/SupplyForm'
import { EditTenantForm } from '../screens/tenants/EditTenantForm'
import { NewTenantForm } from '../screens/tenants/NewTenantForm'
import { TenantScreen } from '../screens/tenants/TenantScreen'
import { TenantsScreen } from '../screens/tenants/TenantsScreen'
import { NotFound } from '../ui/parts'
import { useApp } from './context'
import type { Route } from './router'

/** Addresses that only make sense when the database can be changed. */
const EDITING = new Set(['nuovo', 'modifica', 'bolletta', 'fornitura', 'correggi'])

/** Picks the screen for an address. */
export function Screen({ route }: { route: Route }) {
  const { canEdit } = useApp()
  const [section] = route.path
  if (!canEdit && route.path.some((part) => EDITING.has(part))) {
    return <p>In sola lettura non si possono fare modifiche.</p>
  }
  if (section === 'immobili') return <Properties route={route} />
  if (section === 'inquilini') return <Tenants route={route} />
  if (section === 'pagamenti') return <Payments route={route} />
  if (section === 'incassi') return <Income route={route} />
  if (section === 'altro') {
    return route.path[1] === 'cauzioni' ? <DepositsScreen /> : <MoreScreen />
  }
  return <HomeScreen />
}

function Properties({ route }: { route: Route }) {
  const { db } = useApp()
  const [, item, page, detail] = route.path
  if (!item) return <PropertiesScreen />
  if (item === 'nuovo') return <PropertyForm />
  const property = db.first<Row<'property'>>('SELECT * FROM property WHERE id = ?', [Number(item)])
  if (!property) return <NotFound what="Immobile" />
  if (page === 'modifica') return <PropertyForm property={property} />
  if (page === 'bolletta') return <SharedChargeForm property={property} />
  if (page === 'fornitura') {
    if (detail === 'nuova') return <SupplyForm property={property} />
    const supply = db.first<Row<'supply'>>('SELECT * FROM supply WHERE id = ? AND property_id = ?', [
      Number(detail),
      property.id,
    ])
    return supply ? <SupplyForm property={property} supply={supply} /> : <NotFound what="Contratto di fornitura" />
  }
  return <PropertyScreen property={property} />
}

function Tenants({ route }: { route: Route }) {
  const { db, today } = useApp()
  const [, item, page] = route.path
  if (!item) return <TenantsScreen />
  if (item === 'nuovo') return <NewTenantForm propertyId={Number(route.query.get('immobile')) || null} />
  const tenancy = listTenancies(db, today, { id: Number(item) })[0]
  if (!tenancy) return <NotFound what="Inquilino" />
  return page === 'modifica' ? <EditTenantForm tenancy={tenancy} /> : <TenantScreen tenancy={tenancy} />
}

function Income({ route }: { route: Route }) {
  const { today } = useApp()
  const [, view, item = ''] = route.path
  const year = Number(route.query.get('anno')) || Number(today.slice(0, 4))
  if (view === 'mese' && /^\d{4}-(0[1-9]|1[0-2])$/.test(item)) {
    return <MonthIncomeScreen month={`${item}-01`} />
  }
  if (view === 'immobile') return <PropertyIncomeScreen propertyId={Number(item)} year={year} />
  return <IncomeScreen year={year} />
}

function Payments({ route }: { route: Route }) {
  const { db } = useApp()
  const [, item, page] = route.path
  if (item === 'nuovo') {
    const tenancyId = Number(route.query.get('inquilino')) || null
    return (
      <PaymentForm key={tenancyId} tenancyId={tenancyId} withDeposit={route.query.has('cauzione')} />
    )
  }
  const payment = listPayments(db, { id: Number(item) })[0]
  if (!payment) return <NotFound what="Pagamento" />
  return page === 'correggi' ? <PaymentForm replacing={payment} /> : <PaymentScreen payment={payment} />
}
