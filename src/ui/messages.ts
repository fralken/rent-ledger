import { InvalidDatabaseError, NewerDatabaseError } from '../db/database'
import { RuleError, type RuleCode } from '../domain/errors'
import { AuthError, CancelledError, NotFoundError, OfflineError } from '../storage/errors'

const RULES: Record<RuleCode, string> = {
  'invalid-amount': 'L’importo non è valido.',
  'split-does-not-match': 'La somma delle voci non corrisponde all’importo del pagamento.',
  'more-than-due': 'Una voce riceve più di quanto è dovuto.',
  'wrong-tenancy': 'Una voce appartiene a un altro inquilino.',
  'month-not-charged': 'Un mese scelto è fuori dal periodo di affitto.',
  'not-enough-deposit': 'La cauzione rimasta non basta.',
  'deposit-already-used':
    'La cauzione arrivata con questo pagamento è già stata usata o restituita.',
  'not-first-of-month': 'Il canone può cambiare solo dal primo giorno del mese.',
  'too-many-tenants': 'In questo immobile ci sono già 4 inquilini nello stesso periodo.',
  'already-tenant': 'Questa persona è già inquilina di questo immobile nello stesso periodo.',
  'end-before-start': 'La fine dell’affitto non può precedere l’inizio.',
  'property-in-use': 'L’immobile ha inquilini o bollette: si può solo archiviare.',
  'tenancy-in-use': 'Ci sono già pagamenti o cauzioni: segna la fine dell’affitto.',
  'invalid-pod': 'Il POD non è valido: inizia con IT e ha 14 o 15 caratteri.',
  'invalid-pdr': 'Il PDR non è valido: ha 14 cifre.',
}

/** An error caused by what the user typed. Its message is shown as it is. */
export class FormError extends Error {
  constructor(
    message: string,
    readonly field?: string,
  ) {
    super(message)
  }
}

export function describeError(error: unknown): string {
  if (error instanceof FormError) return error.message
  if (error instanceof RuleError) return RULES[error.code]
  if (error instanceof CancelledError) return 'Accesso annullato.'
  if (error instanceof AuthError) return 'L’accesso è scaduto: riprova.'
  if (error instanceof NotFoundError)
    return 'Il database non si trova, oppure non è condiviso con questo account.'
  if (error instanceof OfflineError) return 'Google Drive non risponde. Controlla la connessione.'
  if (error instanceof NewerDatabaseError)
    return 'Il database è stato aggiornato da una versione più recente dell’app. Chiudi e riapri la pagina per aggiornarla.'
  if (error instanceof InvalidDatabaseError)
    return 'Il file non è un database di questa app, oppure è danneggiato. Puoi recuperare la versione precedente da Google Drive.'
  console.error(error)
  return `Qualcosa non ha funzionato: ${error instanceof Error ? error.message : String(error)}`
}
