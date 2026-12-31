import { useEffect, useState } from 'react'
import { isGoogleConfigured } from '../config'
import { AuthError, CancelledError, NotFoundError, OfflineError } from '../storage/errors'
import { prepareSignIn } from '../storage/googleAuth'
import { canUseLocalFolder } from '../storage/localFile'
import type { DriveFiles } from '../storage/googleDrive'
import type { Lock } from '../storage/lock'
import { Session } from '../storage/session'
import type { StorageAdapter } from '../storage/StorageAdapter'
import {
  createOnDrive,
  forgetConnection,
  getSessionId,
  loadConnection,
  findOnDrive,
  openFromFolder,
  pickOnDrive,
  reconnect,
  store,
  WrongFilesError,
  type SavedConnection,
} from './connection'
import { formatTime } from './format'
import { trialFiles } from './trialData'
import { TrialNotes } from './TrialNotes'

function describeError(error: unknown): string {
  if (error instanceof WrongFilesError) return error.message
  if (error instanceof CancelledError) return 'Accesso annullato.'
  if (error instanceof AuthError) return 'L’accesso è scaduto: riprova.'
  if (error instanceof NotFoundError)
    return 'Il database non si trova, oppure non è condiviso con questo account.'
  if (error instanceof OfflineError) return 'Google Drive non risponde. Controlla la connessione.'
  console.error(error)
  return `Qualcosa non ha funzionato: ${error instanceof Error ? error.message : String(error)}`
}

export function TrialApp() {
  const [connection, setConnection] = useState<SavedConnection | null | undefined>()
  const [adapter, setAdapter] = useState<StorageAdapter | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [lock, setLock] = useState<Lock | null>(null)
  /** Set while the user is choosing the files in Drive, with the ones chosen so far. */
  const [picked, setPicked] = useState<Partial<DriveFiles> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    loadConnection().then(
      (saved) => setConnection(saved ?? null),
      () => setConnection(null),
    )
    if (isGoogleConfigured) prepareSignIn().catch(() => {})
  }, [])

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (reason) {
      setError(describeError(reason))
    } finally {
      setBusy(false)
    }
  }

  const open = async (from: StorageAdapter, options: { force?: boolean; readOnly?: boolean } = {}) => {
    const result = await Session.open({ adapter: from, sessionId: getSessionId(), store, ...options })
    setAdapter(from)
    setLock(result.status === 'in-use' ? result.lock : null)
    setSession(result.status === 'open' ? result.session : null)
  }

  const openConnected = async (connected: StorageAdapter) => {
    setPicked(null)
    setConnection((await loadConnection()) ?? null)
    await open(connected)
  }

  const connect = (action: () => Promise<StorageAdapter>) =>
    run(async () => openConnected(await action()))

  const find = () =>
    run(async () => {
      const found = await findOnDrive()
      if (found) await openConnected(found)
      else setPicked({})
    })

  const pick = () =>
    run(async () => {
      const result = await pickOnDrive(picked ?? {})
      if (result.status === 'connected') await openConnected(result.adapter)
      if (result.status === 'incomplete') setPicked(result.files)
    })

  const close = () =>
    run(async () => {
      await session?.close()
      setSession(null)
    })

  if (connection === undefined) return null

  if (session && adapter) {
    return <TrialNotes session={session} user={adapter.user} onClose={close} />
  }

  return (
    <main className="page">
      <h1>Affitti</h1>
      <p className="muted">Prova del collegamento: i dati inseriti qui sono solo di prova.</p>

      {lock && adapter ? (
        <section className="card" aria-label="Database in uso">
          <h2>Database in uso</h2>
          <p>
            Lo sta usando{' '}
            <strong>
              {lock.userId === adapter.user.id
                ? 'il tuo account, in un’altra finestra o su un altro dispositivo'
                : lock.userName}
            </strong>{' '}
            dalle {formatTime(lock.since)}. Ultima attività alle {formatTime(lock.lastActivity)}.
          </p>
          <div className="actions">
            <button className="primary" disabled={busy} onClick={() => run(() => open(adapter))}>
              Riprova
            </button>
            <button disabled={busy} onClick={() => run(() => open(adapter, { readOnly: true }))}>
              Consulta senza modificare
            </button>
            <button disabled={busy} onClick={() => run(() => open(adapter, { force: true }))}>
              Forza lo sblocco
            </button>
          </div>
          <p className="muted">
            Forza lo sblocco solo se sai che l’altra finestra è stata dimenticata aperta.
          </p>
        </section>
      ) : connection ? (
        <section className="card" aria-label="Database collegato">
          <h2>Bentornato</h2>
          <div className="actions">
            <button
              className="primary"
              disabled={busy}
              onClick={() => connect(() => reconnect(connection))}
            >
              Apri il database
            </button>
            <button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await forgetConnection()
                  setConnection(null)
                })
              }
            >
              Usa un altro database
            </button>
          </div>
          <p className="muted">
            {connection.kind === 'drive'
              ? `Google Drive, ${connection.email}`
              : `Cartella ${connection.folder.name}`}
          </p>
        </section>
      ) : picked ? (
        <section className="card" aria-label="Scelta dei file">
          <h2>Scegli i file del database</h2>
          <p>
            Servono due file. Puoi sceglierli insieme oppure uno alla volta. Si fa una volta sola:
            poi li trovi già pronti su tutti i tuoi dispositivi.
          </p>
          <ul className="files">
            <li>
              {picked.mainId ? '✓' : '○'} {trialFiles.main}
            </li>
            <li>
              {picked.backupId ? '✓' : '○'} {trialFiles.backup}
            </li>
          </ul>
          <div className="actions">
            <button className="primary" disabled={busy} onClick={pick}>
              {picked.mainId || picked.backupId ? 'Scegli l’altro file' : 'Scegli da Drive'}
            </button>
            <button disabled={busy} onClick={() => setPicked(null)}>
              Annulla
            </button>
          </div>
        </section>
      ) : (
        <>
          <section className="card" aria-label="Google Drive">
            <h2>Google Drive</h2>
            {isGoogleConfigured ? (
              <>
                <div className="actions">
                  <button className="primary" disabled={busy} onClick={() => connect(createOnDrive)}>
                    Crea un nuovo database
                  </button>
                  <button disabled={busy} onClick={find}>
                    Apri un database esistente
                  </button>
                  <button disabled={busy} onClick={() => setPicked({})}>
                    Scegli i file a mano
                  </button>
                </div>
                <p className="muted">
                  Lo crea solo uno dei due, che poi condivide la cartella su Drive come Editor.
                  L’altro sceglie «Apri un database esistente».
                </p>
              </>
            ) : (
              <p>Manca la configurazione di Google in questa versione dell’app.</p>
            )}
          </section>
          {canUseLocalFolder() && (
            <section className="card" aria-label="Questo computer">
              <h2>Questo computer</h2>
              <button disabled={busy} onClick={() => connect(openFromFolder)}>
                Usa una cartella
              </button>
            </section>
          )}
        </>
      )}

      {busy && <p role="status">Attendi…</p>}
      {error && <p role="alert">{error}</p>}
    </main>
  )
}
