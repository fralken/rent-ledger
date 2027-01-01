import type { SqlJsStatic } from 'sql.js'
import { Database } from '../db/database'
import type { IsoDate } from '../db/schema'
import { chargeRentDue } from '../domain/upkeep'
import { today } from '../domain/dates'
import type { Session, Snapshot } from '../storage/session'
import type { User } from '../storage/StorageAdapter'

export interface AppSnapshot {
  db: Database
  file: Snapshot
  canEdit: boolean
  today: IsoDate
  /** Why the content read again cannot be opened. */
  failure: unknown
}

/** Keeps the open database and the file in step: every change is saved, every reload is read. */
export class AppDatabase {
  private listeners = new Set<() => void>()
  /** The content `db` was read from, or last saved as. */
  private bytes: Uint8Array
  private db: Database
  private day: IsoDate
  private failure: unknown = null
  private snapshot: AppSnapshot

  constructor(
    private readonly sqlJs: SqlJsStatic,
    readonly session: Session,
    readonly user: User,
    private readonly getToday: () => IsoDate = today,
  ) {
    this.bytes = session.getSnapshot().bytes
    this.day = getToday()
    this.db = this.read()
    this.snapshot = this.takeSnapshot()
    session.subscribe(() => this.follow())
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = (): AppSnapshot => this.snapshot

  /** Does everything in `action` or nothing, then starts saving. */
  change<T>(action: (db: Database) => T): T {
    if (!this.session.canEdit) throw new Error('The database is open read-only')
    const result = this.db.transaction(() => {
      const value = action(this.db)
      chargeRentDue(this.db, this.day)
      return value
    })
    this.bytes = this.db.export()
    void this.session.change(this.bytes)
    return result
  }

  /** Call when the app comes back to the screen: it may have stayed open overnight. */
  refreshDay(): void {
    if (this.getToday() === this.day) return
    this.day = this.getToday()
    chargeRentDue(this.db, this.day)
    this.notify()
  }

  async close(): Promise<void> {
    try {
      await this.session.close()
    } finally {
      this.listeners.clear()
      this.db.close()
    }
  }

  private read(): Database {
    const db = Database.open(this.sqlJs, this.bytes, { user: this.user })
    chargeRentDue(db, this.day)
    return db
  }

  private follow(): void {
    const { bytes } = this.session.getSnapshot()
    if (bytes !== this.bytes) {
      this.bytes = bytes
      try {
        const db = this.read()
        this.db.close()
        this.db = db
        this.failure = null
      } catch (error) {
        this.failure = error
      }
    }
    this.notify()
  }

  private notify(): void {
    this.snapshot = this.takeSnapshot()
    this.listeners.forEach((listener) => listener())
  }

  private takeSnapshot(): AppSnapshot {
    return {
      db: this.db,
      file: this.session.getSnapshot(),
      canEdit: this.session.canEdit && !this.failure,
      today: this.day,
      failure: this.failure,
    }
  }
}
