/** The storage service cannot be reached. The same request can work later. */
export class OfflineError extends Error {
  override name = 'OfflineError'
}

/** The access has expired: the user must sign in again. */
export class AuthError extends Error {
  override name = 'AuthError'
}

/** The user closed or refused a Google window. */
export class CancelledError extends Error {
  override name = 'CancelledError'
}

/** The file is missing, or this user cannot open it. */
export class NotFoundError extends Error {
  override name = 'NotFoundError'
}
