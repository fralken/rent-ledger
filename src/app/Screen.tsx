import { PropertiesScreen } from '../screens/properties/PropertiesScreen'
import { PropertyForm } from '../screens/properties/PropertyForm'
import { MoreScreen } from '../screens/more/MoreScreen'
import type { Route } from './router'

/** Picks the screen for an address. */
export function Screen({ route }: { route: Route }) {
  const [section, item] = route.path
  if (section === 'immobili') {
    return item === 'nuovo' ? <PropertyForm /> : <PropertiesScreen />
  }
  if (section === 'altro') return <MoreScreen />
  return <h1>In preparazione</h1>
}
