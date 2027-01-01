import { useState } from 'react'
import { databaseFiles } from '../../app/connection'
import { useApp } from '../../app/context'
import { ConfirmButton } from '../../ui/Dialog'
import { Form, Field, TextArea, type FormValues } from '../../ui/Form'
import { describeError } from '../../ui/messages'
import { ListRow } from '../../ui/parts'
import { getSettings, saveSettings } from '../../domain/settings'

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
      <ul className="list">
        <ListRow href="#/altro/cauzioni" title="Cauzioni" detail="Versate, rimaste e chi le tiene" />
      </ul>
      {canEdit && <SettingsCard />}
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

const toLines = (text: string) => [
  ...new Set(
    text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
  ),
]

function SettingsCard() {
  const { db, change, notify } = useApp()
  const settings = getSettings(db)
  const save = (values: FormValues) => {
    change((database) =>
      saveSettings(database, {
        ownerName: values.text('owner_name'),
        receivers: toLines(values.text('receivers')),
        accounts: toLines(values.text('accounts')),
      }),
    )
    notify({ text: 'Impostazioni salvate' })
  }
  return (
    <section className="card wide" aria-label="Impostazioni">
      <h2>Impostazioni</h2>
      <Form key={JSON.stringify(settings)} onSubmit={save} submitLabel="Salva">
        <Field
          label="Nome del proprietario"
          name="owner_name"
          defaultValue={settings.ownerName}
          hint="A chi va il riepilogo mensile."
        />
        <div className="columns">
          <TextArea
            label="Chi può ricevere i pagamenti"
            name="receivers"
            defaultValue={settings.receivers.join('\n')}
            hint="Un nome per riga."
          />
          <TextArea
            label="Conti"
            name="accounts"
            defaultValue={settings.accounts.join('\n')}
            hint="Un conto per riga."
          />
        </div>
      </Form>
    </section>
  )
}
