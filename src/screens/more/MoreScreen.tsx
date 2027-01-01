import { useState } from 'react'
import { databaseFiles } from '../../app/connection'
import { useApp } from '../../app/context'
import { ConfirmButton } from '../../ui/Dialog'
import { describeError } from '../../ui/messages'

function download(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>]))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function MoreScreen() {
  const { app, file, canEdit, close, notify } = useApp()
  const [error, setError] = useState('')
  const attempt = async (action: () => Promise<void>, done: string) => {
    setError('')
    try {
      await action()
      notify({ text: done })
    } catch (reason) {
      setError(describeError(reason))
    }
  }

  return (
    <>
      <h1>Altro</h1>
      <section className="card">
        <h2>Database</h2>
        <p>
          Accesso come <strong>{app.user.name}</strong>. I dati stanno nel file{' '}
          {databaseFiles.main}, nella cartella {databaseFiles.folder}.
        </p>
        <div className="actions">
          <button
            disabled={file.saved !== 'saved'}
            onClick={() => attempt(() => app.session.reload(), 'Dati aggiornati')}
          >
            Aggiorna
          </button>
          <button onClick={() => download(file.bytes, databaseFiles.main)}>Scarica backup</button>
          {canEdit && (
            <ConfirmButton
              label="Ripristina la versione precedente"
              question="Il database torna com’era prima dell’ultima sessione di modifiche. La versione attuale diventa il backup, quindi puoi tornare indietro ripetendo l’operazione."
              confirmLabel="Ripristina"
              onConfirm={() =>
                void attempt(() => app.session.restoreBackup(), 'Versione precedente ripristinata')
              }
            />
          )}
          <button onClick={close}>Chiudi</button>
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </section>
    </>
  )
}
