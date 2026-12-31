import type { User } from './StorageAdapter'

export interface Lock {
  /** One open app window. The same person can have several. */
  sessionId: string
  userId: string
  userName: string
  /** Milliseconds since the epoch. */
  since: number
  lastActivity: number
}

export const LOCK_EXPIRY_MS = 30 * 60 * 1000
/** Activity is written at most this often, to save requests. */
export const LOCK_REFRESH_MS = 5 * 60 * 1000

export function newLock(user: User, sessionId: string, now: number): Lock {
  return { sessionId, userId: user.id, userName: user.name, since: now, lastActivity: now }
}

export function isHeldByOther(lock: Lock | null, sessionId: string, now: number): lock is Lock {
  return (
    lock !== null && lock.sessionId !== sessionId && now - lock.lastActivity < LOCK_EXPIRY_MS
  )
}
