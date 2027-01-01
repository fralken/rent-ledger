import type { Database as SqlDatabase, SqlJsStatic, SqlValue } from 'sql.js'
import type { User } from '../storage/StorageAdapter'
import { migrations } from './migrations'
import type { AuditEntry, Row, TableName } from './schema'

/** The file was written by a newer version of the app. Opening it could lose data. */
export class NewerDatabaseError extends Error {}
/** The file is not one of our databases, or it is damaged. */
export class InvalidDatabaseError extends Error {}

type Params = SqlValue[]

export interface DatabaseOptions {
  /** Signs every change in the audit log. */
  user: User
  now?: () => Date
}

/** The SQLite file in memory. Every change goes through insert, update or remove, which log it. */
export class Database {
  private depth = 0

  private constructor(
    private readonly sql: SqlDatabase,
    private readonly user: User,
    private readonly now: () => Date,
  ) {}

  /** Opens the file and brings it to the current version. Without content, creates a new one. */
  static open(sqlJs: SqlJsStatic, bytes: Uint8Array | null, options: DatabaseOptions): Database {
    const isNew = !bytes || bytes.length === 0
    const sql = new sqlJs.Database(isNew ? null : bytes)
    const db = new Database(sql, options.user, options.now ?? (() => new Date()))
    try {
      db.migrate(isNew)
    } catch (error) {
      sql.close()
      throw error
    }
    return db
  }

  all<T>(query: string, params: Params = []): T[] {
    const statement = this.sql.prepare(query, params)
    try {
      const rows: T[] = []
      while (statement.step()) rows.push(statement.getAsObject() as T)
      return rows
    } finally {
      statement.free()
    }
  }

  first<T>(query: string, params: Params = []): T | undefined {
    return this.all<T>(query, params)[0]
  }

  /** The row with this id. Throws when it does not exist. */
  row<T extends TableName>(table: T, id: number): Row<T> {
    const row = this.first<Row<T>>(`SELECT * FROM ${table} WHERE id = ?`, [id])
    if (!row) throw new Error(`No ${table} with id ${id}`)
    return row
  }

  insert<T extends TableName>(table: T, values: Partial<Omit<Row<T>, 'id'>>): number {
    return this.transaction(() => {
      const entries = Object.entries(values).filter(([, value]) => value !== undefined)
      const columns = entries.map(([column]) => column).join(', ')
      const marks = entries.map(() => '?').join(', ')
      this.sql.run(
        `INSERT INTO ${table} (${columns}) VALUES (${marks})`,
        entries.map(([, value]) => value as SqlValue),
      )
      const { id } = this.first<{ id: number }>('SELECT last_insert_rowid() AS id')!
      this.log('insert', table, id, Object.fromEntries(entries))
      return id
    })
  }

  /** Changes only the given columns. Values already there are not logged. */
  update<T extends TableName>(table: T, id: number, values: Partial<Omit<Row<T>, 'id'>>): void {
    this.transaction(() => {
      const old = this.row(table, id) as unknown as Record<string, unknown>
      const changed = Object.entries(values).filter(
        ([column, value]) => value !== undefined && value !== old[column],
      )
      if (changed.length === 0) return
      this.sql.run(
        `UPDATE ${table} SET ${changed.map(([column]) => `${column} = ?`).join(', ')} WHERE id = ?`,
        [...changed.map(([, value]) => value as SqlValue), id],
      )
      this.log(
        'update',
        table,
        id,
        Object.fromEntries(changed.map(([column, value]) => [column, [old[column], value]])),
      )
    })
  }

  remove(table: TableName, id: number): void {
    this.transaction(() => {
      const old = this.row(table, id)
      this.sql.run(`DELETE FROM ${table} WHERE id = ?`, [id])
      this.log('delete', table, id, old)
    })
  }

  /** Runs everything or nothing. Can be nested: the outermost one decides. */
  transaction<T>(action: () => T): T {
    if (this.depth > 0) return action()
    this.sql.run('BEGIN')
    this.depth++
    try {
      const result = action()
      this.sql.run('COMMIT')
      return result
    } catch (error) {
      this.sql.run('ROLLBACK')
      throw error
    } finally {
      this.depth--
    }
  }

  /** Runs the action, returns its result and undoes every change. */
  preview<T>(action: () => T): T {
    if (this.depth > 0) throw new Error('Cannot preview during a transaction')
    this.sql.run('BEGIN')
    this.depth++
    try {
      return action()
    } finally {
      this.sql.run('ROLLBACK')
      this.depth--
    }
  }

  /** Who changed a row and how, oldest first. */
  history(table: TableName, id: number): AuditEntry[] {
    return this.all<AuditEntry>(
      'SELECT * FROM audit_log WHERE table_name = ? AND row_id = ? ORDER BY id',
      [table, id],
    )
  }

  /** The file content to save. */
  export(): Uint8Array {
    if (this.depth > 0) throw new Error('Cannot export during a transaction')
    return this.sql.export()
  }

  close(): void {
    this.sql.close()
  }

  private migrate(isNew: boolean): void {
    let version: number
    try {
      version = this.first<{ user_version: number }>('PRAGMA user_version')!.user_version
      const tables = this.first<{ n: number }>('SELECT count(*) AS n FROM sqlite_master')!.n
      if (!isNew && (version === 0 || tables === 0)) throw new Error('No version')
    } catch (error) {
      throw new InvalidDatabaseError('Not a rent-ledger database', { cause: error })
    }
    if (version > migrations.length) {
      throw new NewerDatabaseError(`Version ${version}, this app knows ${migrations.length}`)
    }
    // Off while migrating, so a migration can rebuild a table others refer to.
    this.sql.run('PRAGMA foreign_keys = OFF')
    for (; version < migrations.length; version++) {
      this.transaction(() => {
        this.sql.run(migrations[version]!)
        if (this.all('PRAGMA foreign_key_check').length > 0) {
          throw new Error(`Migration ${version + 1} breaks references`)
        }
        this.sql.run(`PRAGMA user_version = ${version + 1}`)
      })
    }
    this.sql.run('PRAGMA foreign_keys = ON')
  }

  private log(action: AuditEntry['action'], table: TableName, id: number, changes: object): void {
    this.sql.run(
      `INSERT INTO audit_log (at, user_id, user_name, action, table_name, row_id, changes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        this.now().toISOString(),
        this.user.id,
        this.user.name,
        action,
        table,
        id,
        JSON.stringify(changes),
      ],
    )
  }
}
