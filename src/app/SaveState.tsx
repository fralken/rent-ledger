import { useState } from 'react'
import { signIn } from '../storage/googleAuth'
import type { Session, Snapshot } from '../storage/session'
import type { User } from '../storage/StorageAdapter'
import { formatTime } from '../ui/format'

const SAVED_LABELS: Record<Snapshot['saved'], string> = {
  saved: 'Salvato',
  saving: 'Salvataggio…',
  unsaved: 'Non salvato',
}

export function SavedBadge({ snapshot }: { snapshot: Snapshot }) {
  return (
    <span className={`badge ${snapshot.saved}`} role="status">
      {snapshot.mode === 'read-only' ? 'Sola lettura' : SAVED_LABELS[snapshot.saved]}
    </span>
  )
}

interface NoticeProps {
  session: Session
  snapshot: Snapshot
  user: User
}

/** What went wrong while saving, and what the user can do about it. */
export function ProblemNotice({ session, snapshot, user }: NoticeProps) {
  const [message, setMessage] = useState('')
  const attempt = async (action: () => Promise<void>) => {
    setMessage('')
    try {
      await action()
    } catch (error) {
      console.error(error)
      setMessage('Operazione non riuscita. Riprova.')
    }
  }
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
      {message && <p>{message}</p>}
    </div>
  )
}
