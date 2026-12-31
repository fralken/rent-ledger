import { AuthError, OfflineError } from './errors'
import type { LocalStore } from './localStore'
import { isHeldByOther, LOCK_REFRESH_MS, newLock, type Lock } from './lock'
import type { StorageAdapter } from './StorageAdapter'

export type Problem =
  | 'offline'
  | 'auth'
  /** Someone changed the file after we read it. Our change is not written. */
  | 'conflict'
  /** Someone else forced the unlock. */
  | 'lock-lost'
  | 'failed'

export interface Snapshot {
  bytes: Uint8Array
  mode: 'edit' | 'read-only'
  saved: 'saved' | 'saving' | 'unsaved'
  problem: Problem | null
  /** Who holds the file, when it is not this session. */
  otherLock: Lock | null
}

interface PendingChange {
  bytes: Uint8Array
  baseRevision: string
}

export interface OpenOptions {
  adapter: StorageAdapter
  sessionId: string
  store: LocalStore
  /** Take the file even if someone else is using it. */
  force?: boolean
  readOnly?: boolean
  now?: () => number
}

export type OpenResult =
  | { status: 'open'; session: Session }
  | { status: 'in-use'; lock: Lock }

class ConflictError extends Error {}
class LockLostError extends Error {
  constructor(readonly lock: Lock) {
    super('The file is in use by someone else')
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index])
}

/** An open database file: holds the lock, saves every change, never overwrites others' work. */
export class Session {
  private listeners = new Set<() => void>()
  private queue: Promise<unknown> = Promise.resolve()
  private lock: Lock | null = null
  private backedUp = false
  /** Last content sent, in case the answer got lost after the server accepted it. */
  private lastAttempt: Uint8Array | null = null
  private snapshot: Snapshot
  private readonly adapter: StorageAdapter
  private readonly sessionId: string
  private readonly store: LocalStore
  private readonly now: () => number

  private constructor(
    options: OpenOptions,
    private savedBytes: Uint8Array,
    private revision: string,
    mode: Snapshot['mode'],
  ) {
    this.adapter = options.adapter
    this.sessionId = options.sessionId
    this.store = options.store
    this.now = options.now ?? Date.now
    this.snapshot = { bytes: savedBytes, mode, saved: 'saved', problem: null, otherLock: null }
  }

  static async open(options: OpenOptions): Promise<OpenResult> {
    const { adapter, sessionId, store, force, readOnly, now = Date.now } = options

    if (readOnly) {
      const { bytes, revision } = await adapter.read()
      const session = new Session(options, bytes, revision, 'read-only')
      const { lock } = await adapter.getState()
      session.update({ otherLock: isHeldByOther(lock, sessionId, now()) ? lock : null })
      return { status: 'open', session }
    }

    const { lock } = await adapter.getState()
    if (!force && isHeldByOther(lock, sessionId, now())) return { status: 'in-use', lock }

    // Read the lock back: two people may have opened the file at the same moment.
    const ownLock = newLock(adapter.user, sessionId, now())
    await adapter.writeLock(ownLock)
    const { lock: written } = await adapter.getState()
    if (isHeldByOther(written, sessionId, now())) return { status: 'in-use', lock: written }

    const { bytes, revision } = await adapter.read()
    const session = new Session(options, bytes, revision, 'edit')
    session.lock = ownLock
    await session.resumePending(await store.get<PendingChange>(session.pendingKey))
    return { status: 'open', session }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = (): Snapshot => this.snapshot

  get canEdit(): boolean {
    const { mode, problem } = this.snapshot
    return mode === 'edit' && problem !== 'conflict' && problem !== 'lock-lost'
  }

  /** Replaces the content and saves it. Resolves when saving ends, well or badly. */
  async change(bytes: Uint8Array): Promise<void> {
    if (!this.canEdit) throw new Error('The database is open read-only')
    this.update({ bytes, saved: 'unsaved' })
    await this.keepPending({ bytes, baseRevision: this.revision })
    await this.retry()
  }

  /** Saves again what could not be saved. */
  retry(): Promise<void> {
    return this.enqueue(() => this.flush())
  }

  /** Drops unsaved changes and reads the current content. */
  reload(): Promise<void> {
    return this.enqueue(async () => {
      try {
        const { lock } = await this.adapter.getState()
        const otherLock = isHeldByOther(lock, this.sessionId, this.now()) ? lock : null
        if (this.snapshot.mode === 'edit' && !otherLock) await this.takeLock()
        const { bytes, revision } = await this.adapter.read()
        await this.store.delete(this.pendingKey)
        this.savedBytes = bytes
        this.revision = revision
        this.backedUp = false
        const mode = otherLock ? 'read-only' : this.snapshot.mode
        if (mode === 'read-only') this.lock = null
        this.update({ bytes, mode, otherLock, saved: 'saved', problem: null })
      } catch (error) {
        this.fail(error)
      }
    })
  }

  /** Brings the previous version back. The current one becomes the backup. */
  async restoreBackup(): Promise<void> {
    const backup = await this.adapter.readBackup()
    this.backedUp = false
    await this.change(backup)
  }

  /** Call when the user does something, so that the lock does not expire. */
  touch(): Promise<void> {
    if (!this.lock || !this.canEdit) return Promise.resolve()
    if (this.now() - this.lock.lastActivity < LOCK_REFRESH_MS) return Promise.resolve()
    return this.enqueue(async () => {
      if (!this.lock || this.now() - this.lock.lastActivity < LOCK_REFRESH_MS) return
      try {
        await this.checkFile()
        await this.takeLock()
        this.update({ problem: null })
      } catch (error) {
        this.fail(error)
      }
    })
  }

  /** Releases the file. Unsaved changes stay on this device for the next time. */
  close(): Promise<void> {
    return this.enqueue(async () => {
      if (!this.lock) return
      const { lock } = await this.adapter.getState()
      if (lock?.sessionId === this.sessionId) await this.adapter.writeLock(null)
      this.lock = null
    })
  }

  /** Last chance to release the file while the page goes away: no time to check first. */
  releaseOnExit(): void {
    if (!this.lock || !this.canEdit) return
    this.lock = null
    this.adapter.writeLock(null, { closing: true }).catch(() => {})
  }

  private get pendingKey(): string {
    return `pending:${this.adapter.key}`
  }

  private async resumePending(pending: PendingChange | undefined): Promise<void> {
    if (!pending) return
    if (sameBytes(pending.bytes, this.savedBytes)) {
      await this.store.delete(this.pendingKey)
      return
    }
    this.revision = pending.baseRevision
    this.update({ bytes: pending.bytes, saved: 'unsaved' })
    await this.retry()
  }

  private async flush(): Promise<void> {
    try {
      while (this.snapshot.bytes !== this.savedBytes) {
        const { bytes } = this.snapshot
        this.update({ saved: 'saving', problem: null })
        if (await this.checkFile()) continue
        if (!this.lock || this.now() - this.lock.lastActivity >= LOCK_REFRESH_MS) {
          await this.takeLock()
        }
        if (!this.backedUp) {
          await this.adapter.writeBackup(this.savedBytes)
          this.backedUp = true
        }
        this.lastAttempt = bytes
        this.revision = await this.adapter.write(bytes)
        this.savedBytes = bytes
        // A newer change made meanwhile now builds on this revision.
        if (this.snapshot.bytes !== bytes) {
          await this.keepPending({ bytes: this.snapshot.bytes, baseRevision: this.revision })
        }
      }
      await this.store.delete(this.pendingKey).catch(() => {})
      this.update({ saved: 'saved', problem: null, otherLock: null })
    } catch (error) {
      this.fail(error)
    }
  }

  /**
   * Makes sure that nobody took or changed the file since we read it.
   * Returns true when the change found is our own last attempt, now known to be saved.
   */
  private async checkFile(): Promise<boolean> {
    const { lock, revision } = await this.adapter.getState()
    if (revision !== this.revision) {
      const remote = await this.adapter.read()
      if (!this.lastAttempt || !sameBytes(remote.bytes, this.lastAttempt)) {
        throw new ConflictError('The file has changed')
      }
      this.revision = remote.revision
      this.savedBytes = this.lastAttempt
      return true
    }
    if (isHeldByOther(lock, this.sessionId, this.now())) throw new LockLostError(lock)
    return false
  }

  private async takeLock(): Promise<void> {
    const now = this.now()
    const lock: Lock = this.lock
      ? { ...this.lock, lastActivity: now }
      : newLock(this.adapter.user, this.sessionId, now)
    await this.adapter.writeLock(lock)
    this.lock = lock
  }

  private fail(error: unknown): void {
    const unsaved = this.snapshot.bytes !== this.savedBytes
    this.update({ saved: unsaved ? 'unsaved' : 'saved', ...this.describe(error) })
  }

  private describe(error: unknown): Pick<Snapshot, 'problem' | 'otherLock'> {
    if (error instanceof ConflictError) return { problem: 'conflict', otherLock: null }
    if (error instanceof LockLostError) {
      this.lock = null
      return { problem: 'lock-lost', otherLock: error.lock }
    }
    if (error instanceof OfflineError) return { problem: 'offline', otherLock: null }
    if (error instanceof AuthError) return { problem: 'auth', otherLock: null }
    console.error(error)
    return { problem: 'failed', otherLock: null }
  }

  /** The copy on this device is a safety net: saving goes on if the browser refuses it. */
  private async keepPending(pending: PendingChange): Promise<void> {
    await this.store.set(this.pendingKey, pending).catch(() => {})
  }

  private enqueue<T>(action: () => Promise<T>): Promise<T> {
    const next = this.queue.then(action)
    this.queue = next.catch(() => {})
    return next
  }

  private update(changes: Partial<Snapshot>): void {
    this.snapshot = { ...this.snapshot, ...changes }
    this.listeners.forEach((listener) => listener())
  }
}
