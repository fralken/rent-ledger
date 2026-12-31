import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react'
import { signIn } from '../storage/googleAuth'
import type { Session, Snapshot } from '../storage/session'
import type { User } from '../storage/StorageAdapter'
import { formatDateTime, formatTime } from './format'
import { decodeNotes, encodeNotes, trialFiles } from './trialData'

const SAVED_LABELS: Record<Snapshot['saved'], string> = {
  saved: 'Salvato',
  saving: 'Salvataggio…',
  unsaved: 'Non salvato',
}

function download(bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>]))
  const link = document.createElement('a')
  link.href = url
  link.download = trialFiles.main
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

interface Props {
  session: Session
  user: User
  onClose: () => void
}

export function TrialNotes({ session, user, onClose }: Props) {
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot)
  const [text, setText] = useState('')
  const [message, setMessage] = useState('')
  const notes = decodeNotes(snapshot.bytes)

  useEffect(() => {
    const touch = () => void session.touch()
    const release = () => session.releaseOnExit()
    // A page brought back from the browser's memory no longer holds the lock.
    const restart = (event: PageTransitionEvent) => event.persisted && location.reload()
    window.addEventListener('pointerdown', touch)
    window.addEventListener('keydown', touch)
    window.addEventListener('pagehide', release)
    window.addEventListener('pageshow', restart)
    return () => {
      window.removeEventListener('pointerdown', touch)
      window.removeEventListener('keydown', touch)
      window.removeEventListener('pagehide', release)
      window.removeEventListener('pageshow', restart)
    }
  }, [session])

  const add = (event: FormEvent) => {
    event.preventDefault()
    if (!text.trim()) return
    const note = { text: text.trim(), by: user.name, at: new Date().toISOString() }
    void session.change(encodeNotes([...notes, note]))
    setText('')
  }

  const attempt = async (action: () => Promise<void>) => {
    setMessage('')
    try {
      await action()
    } catch (error) {
      console.error(error)
      setMessage('Operazione non riuscita. Riprova.')
    }
  }

  return (
    <main className="page">
      <header className="bar">
        <h1>Affitti</h1>
        <span className={`badge ${snapshot.saved}`} role="status">
          {snapshot.mode === 'read-only' ? 'Sola lettura' : SAVED_LABELS[snapshot.saved]}
        </span>
      </header>
      <p className="muted">Accesso come {user.name}</p>

      <ProblemNotice session={session} snapshot={snapshot} user={user} attempt={attempt} />

      <ul className="notes" aria-label="Note di prova">
        {notes.map((note) => (
          <li key={note.at + note.text}>
            <span>{note.text}</span>
            <small className="muted">
              {note.by}, {formatDateTime(note.at)}
            </small>
          </li>
        ))}
        {notes.length === 0 && <li className="muted">Nessuna nota.</li>}
      </ul>

      {session.canEdit && (
        <form onSubmit={add} className="add">
          <label htmlFor="note">Nuova nota</label>
          <input id="note" value={text} onChange={(event) => setText(event.target.value)} />
          <button className="primary">Aggiungi</button>
        </form>
      )}

      <div className="actions">
        <button onClick={() => attempt(() => session.reload())} disabled={snapshot.saved !== 'saved'}>
          Aggiorna
        </button>
        {session.canEdit && (
          <button onClick={() => attempt(() => session.restoreBackup())}>
            Ripristina la versione precedente
          </button>
        )}
        <button onClick={() => download(snapshot.bytes)}>Scarica backup</button>
        <button onClick={onClose}>Chiudi</button>
      </div>
      {message && <p role="alert">{message}</p>}
    </main>
  )
}

interface NoticeProps {
  session: Session
  snapshot: Snapshot
  user: User
  attempt: (action: () => Promise<void>) => Promise<void>
}

function ProblemNotice({ session, snapshot, user, attempt }: NoticeProps) {
  const { problem, otherLock, saved } = snapshot
  const unsaved = saved === 'unsaved'
  const retry = <button onClick={() => attempt(() => session.retry())}>Riprova</button>
  const reload = (
    <button onClick={() => attempt(() => session.reload())}>
      {unsaved ? 'Scarta la mia modifica e ricarica' : 'Ricarica'}
    </button>
  )

  if (!problem) {
    if (snapshot.mode === 'edit' || !otherLock) return null
    return (
      <p className="notice">
        In uso da {otherLock.userName} dalle {formatTime(otherLock.since)}: puoi solo consultare.
      </p>
    )
  }

  return (
    <div className="notice" role="alert">
      {problem === 'offline' && (
        <>
          <p>
            Google Drive non risponde.
            {unsaved && ' La modifica è al sicuro su questo dispositivo, ma non è ancora salvata.'}
          </p>
          {retry}
        </>
      )}
      {problem === 'auth' && (
        <>
          <p>L’accesso a Google è scaduto.{unsaved && ' La modifica non è ancora salvata.'}</p>
          <button
            onClick={() =>
              attempt(async () => {
                await signIn(user.id)
                await session.retry()
              })
            }
          >
            Accedi di nuovo
          </button>
        </>
      )}
      {problem === 'conflict' && (
        <>
          <p>
            Il database è stato modificato da un’altra finestra.
            {unsaved && ' La tua ultima modifica non è stata salvata: annotala prima di ricaricare.'}
          </p>
          {reload}
        </>
      )}
      {problem === 'lock-lost' && (
        <>
          <p>
            {otherLock?.userName} ha forzato lo sblocco e sta usando il database.
            {unsaved && ' La tua ultima modifica non è stata salvata: annotala prima di ricaricare.'}
          </p>
          <div className="actions">
            {unsaved && retry}
            {reload}
          </div>
        </>
      )}
      {problem === 'failed' && (
        <>
          <p>Il salvataggio non è riuscito.</p>
          {retry}
        </>
      )}
    </div>
  )
}
