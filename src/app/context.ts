import { createContext, use } from 'react'
import type { Database } from '../db/database'
import type { AppDatabase, AppSnapshot } from './AppDatabase'

export interface Notice {
  text: string
  undo?: () => void
}

export interface AppContextValue extends AppSnapshot {
  app: AppDatabase
  change: <T>(action: (db: Database) => T) => T
  /** Shows a short message at the bottom of the screen. */
  notify: (notice: Notice) => void
  close: () => void
}

export const AppContext = createContext<AppContextValue | null>(null)

/** The open database and what screens can do with it. */
export function useApp(): AppContextValue {
  const value = use(AppContext)
  if (!value) throw new Error('No open database')
  return value
}
