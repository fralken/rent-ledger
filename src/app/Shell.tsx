import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { describeError } from '../ui/messages'
import type { AppDatabase } from './AppDatabase'
import { AppContext, type Notice } from './context'
import { ErrorBoundary } from './ErrorBoundary'
import { ProblemNotice, SavedBadge } from './SaveState'
import { Screen } from './Screen'
import { useRoute } from './router'

const ICONS = {
  home: 'M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5M10 20v-6h4v6',
  properties: 'M4 20V6l8-3v17M12 9h8v11M2 20h20M7 9h2M7 13h2M15 13h2M15 16.5h2',
  tenants:
    'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5c2.2.8 3.5 2.8 3.5 5.5',
  income: 'M4 20V11M10 20V4M16 20v-6M21 20H3',
  more: 'M5 7h14M5 12h14M5 17h14',
} as const

const SECTIONS: { path: string; label: string; icon: keyof typeof ICONS }[] = [
  { path: '', label: 'Home', icon: 'home' },
  { path: 'immobili', label: 'Immobili', icon: 'properties' },
  { path: 'inquilini', label: 'Inquilini', icon: 'tenants' },
  { path: 'incassi', label: 'Incassi', icon: 'income' },
  { path: 'altro', label: 'Altro', icon: 'more' },
]

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  )
}

interface Props {
  app: AppDatabase
  onClose: () => void
}

/** The frame around every screen: navigation, saving state and messages. */
export function Shell({ app, onClose }: Props) {
  const snapshot = useSyncExternalStore(app.subscribe, app.getSnapshot)
  const [notice, setNotice] = useState<Notice | null>(null)
  const route = useRoute()
  const { session, user } = app
  const section = route.path[0] ?? ''
  const address = route.path.join('/')
  const main = useRef<HTMLElement>(null)

  useEffect(() => {
    const touch = () => void session.touch()
    const release = () => session.releaseOnExit()
    // A page brought back from the browser's memory no longer holds the lock.
    const restart = (event: PageTransitionEvent) => event.persisted && location.reload()
    const wake = () => document.visibilityState === 'visible' && app.refreshDay()
    window.addEventListener('pointerdown', touch)
    window.addEventListener('keydown', touch)
    window.addEventListener('pagehide', release)
    window.addEventListener('pageshow', restart)
    document.addEventListener('visibilitychange', wake)
    return () => {
      window.removeEventListener('pointerdown', touch)
      window.removeEventListener('keydown', touch)
      window.removeEventListener('pagehide', release)
      window.removeEventListener('pageshow', restart)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [app, session])

  useEffect(() => {
    // In braces: recent browsers return a promise, which React would take for a clean-up.
    window.scrollTo(0, 0)
  }, [address])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), notice.undo ? 10000 : 4000)
    return () => clearTimeout(timer)
  }, [notice])

  return (
    <AppContext
      value={{
        ...snapshot,
        app,
        change: (action) => app.change(action),
        notify: setNotice,
        close: onClose,
      }}
    >
      <div className="shell">
        <a className="skip" href="#contenuto" onClick={(event) => { event.preventDefault(); main.current?.focus() }}>
          Vai al contenuto
        </a>
        <header className="bar">
          <strong>Affitti</strong>
          <SavedBadge snapshot={snapshot.file} />
          {snapshot.canEdit && section !== 'pagamenti' && (
            <a className="button primary" href="#/pagamenti/nuovo">
              Registra pagamento
            </a>
          )}
        </header>
        <nav aria-label="Sezioni">
          {SECTIONS.map(({ path, label, icon }) => (
            <a key={path} href={`#/${path}`} aria-current={section === path ? 'page' : undefined}>
              <Icon name={icon} />
              {label}
            </a>
          ))}
        </nav>
        <main ref={main} className="page" tabIndex={-1}>
          <ProblemNotice session={session} snapshot={snapshot.file} user={user} />
          {snapshot.failure ? (
            <p role="alert" className="notice">
              {describeError(snapshot.failure)}
            </p>
          ) : (
            <ErrorBoundary key={address}>
              <Screen route={route} />
            </ErrorBoundary>
          )}
        </main>
        <div className="toast" role="log">
          {notice && <Toast notice={notice} onDone={() => setNotice(null)} />}
        </div>
      </div>
    </AppContext>
  )
}

function Toast({ notice, onDone }: { notice: Notice; onDone: () => void }): ReactNode {
  return (
    <div>
      <span>{notice.text}</span>
      {notice.undo && (
        <button
          onClick={() => {
            notice.undo!()
            onDone()
          }}
        >
          Annulla
        </button>
      )}
    </div>
  )
}
