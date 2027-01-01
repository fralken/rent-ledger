import type { Database } from '../db/database'

/** What the two users can change, with the values used until they do. */
export interface Settings {
  /** Whose monthly summary it is. */
  ownerName: string
  /** Who can receive money. */
  receivers: string[]
  /** Where transfers arrive. */
  accounts: string[]
}

const DEFAULTS: Settings = { ownerName: '', receivers: [], accounts: [] }

export function getSettings(db: Database): Settings {
  const rows = db.all<{ key: string; value: string }>('SELECT key, value FROM setting')
  const saved = Object.fromEntries(rows.map(({ key, value }) => [key, JSON.parse(value)]))
  return { ...DEFAULTS, ...saved }
}

export function saveSettings(db: Database, changes: Partial<Settings>): void {
  db.transaction(() => {
    for (const [key, value] of Object.entries(changes)) {
      const row = { key, value: JSON.stringify(value) }
      const old = db.first<{ id: number }>('SELECT id FROM setting WHERE key = ?', [key])
      if (old) db.update('setting', old.id, row)
      else db.insert('setting', row)
    }
  })
}
