import { describe, expect, it } from 'vitest'
import { InvalidDatabaseError, NewerDatabaseError } from './database'
import { migrations } from './migrations'
import { openTestDatabase, sqlJs } from './testDatabase'

describe('Database', () => {
  it('keeps the data through export and reopening', () => {
    const db = openTestDatabase()
    const id = db.insert('property', { name: 'Attic', waste_tax: 1 })
    const reopened = openTestDatabase(db.export())
    expect(reopened.row('property', id)).toMatchObject({ name: 'Attic', waste_tax: 1, archived: 0 })
  })

  it('treats an empty file as a new database', () => {
    expect(openTestDatabase(new Uint8Array()).all('SELECT * FROM property')).toEqual([])
  })

  it('refuses files that are not its own', () => {
    expect(() => openTestDatabase(new TextEncoder().encode('[] not SQLite'))).toThrow(
      InvalidDatabaseError,
    )
    const other = new sqlJs.Database()
    other.run('CREATE TABLE something (id INTEGER)')
    expect(() => openTestDatabase(other.export())).toThrow(InvalidDatabaseError)
  })

  it('refuses a file written by a newer app', () => {
    const newer = new sqlJs.Database(openTestDatabase().export())
    newer.run(`PRAGMA user_version = ${migrations.length + 1}`)
    expect(() => openTestDatabase(newer.export())).toThrow(NewerDatabaseError)
  })

  it('checks references, also after an export', () => {
    const db = openTestDatabase()
    const orphan = () => db.insert('supply', { property_id: 99, kind: 'gas' })
    expect(orphan).toThrow(/FOREIGN KEY/)
    db.export()
    expect(orphan).toThrow(/FOREIGN KEY/)
  })

  it('refuses invalid values', () => {
    const db = openTestDatabase()
    const payment = { date: '2030-01-01', amount: 100, method: 'cash' } as const
    expect(() => db.insert('payment', { ...payment, date: '01/01/2030' })).toThrow(/CHECK/)
    expect(() => db.insert('payment', { ...payment, amount: 10.5 })).toThrow()
    expect(() => db.insert('payment', { ...payment, method: 'card' as 'cash' })).toThrow(/CHECK/)
  })

  it('records who changed what', () => {
    const db = openTestDatabase()
    const id = db.insert('property', { name: 'Attic' })
    db.update('property', id, { name: 'Loft', archived: 0 })
    db.update('property', id, { name: 'Loft' })
    db.remove('property', id)
    const history = db.history('property', id)
    expect(history.map(({ action, changes }) => [action, JSON.parse(changes)])).toEqual([
      ['insert', { name: 'Attic' }],
      ['update', { name: ['Attic', 'Loft'] }],
      ['delete', expect.objectContaining({ name: 'Loft' })],
    ])
    expect(history[0]).toMatchObject({ user_name: 'Ada', at: '2030-01-15T10:00:00.000Z' })
  })

  it('undoes everything when a step fails, log included', () => {
    const db = openTestDatabase()
    expect(() =>
      db.transaction(() => {
        db.insert('property', { name: 'Attic' })
        db.transaction(() => db.insert('property', { name: 'Attic' }))
      }),
    ).toThrow(/UNIQUE/)
    expect(db.all('SELECT * FROM property')).toEqual([])
    expect(db.all('SELECT * FROM audit_log')).toEqual([])
    db.insert('property', { name: 'Attic' }) // still usable
  })
})
