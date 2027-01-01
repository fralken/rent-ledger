import { useEffect, useRef, useState, type ReactNode } from 'react'

interface DialogProps {
  title: string
  onClose: () => void
  children: ReactNode
}

/** A native modal window: the Esc key closes it and the keyboard stays inside. */
export function Dialog({ title, onClose, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    const opener = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      // The browser does this only if the window is still on the page when it closes.
      if (opener instanceof HTMLElement) opener.focus()
    }
  }, [])
  return (
    <dialog ref={ref} aria-label={title} onCancel={(event) => { event.preventDefault(); onClose() }}>
      <h2>{title}</h2>
      {children}
    </dialog>
  )
}

interface ConfirmButtonProps {
  label: string
  question: string
  confirmLabel: string
  onConfirm: () => void
}

/** A button that asks before doing something that cannot be undone with a click. */
export function ConfirmButton({ label, question, confirmLabel, onConfirm }: ConfirmButtonProps) {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setAsking(true)}>
        {label}
      </button>
      {asking && (
        <Dialog title={label} onClose={() => setAsking(false)}>
          <p>{question}</p>
          <div className="actions">
            <button
              className="danger"
              onClick={() => {
                setAsking(false)
                onConfirm()
              }}
            >
              {confirmLabel}
            </button>
            <button onClick={() => setAsking(false)}>Annulla</button>
          </div>
        </Dialog>
      )}
    </>
  )
}
