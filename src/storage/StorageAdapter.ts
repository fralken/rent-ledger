import type { Lock } from './lock'

export interface User {
  id: string
  name: string
}

export interface FileState {
  /** Changes every time the content changes, and only then. */
  revision: string
  lock: Lock | null
}

/**
 * One database file and its backup, in some storage service.
 * Adapters only move bytes: the rules on locking and saving are in session.ts.
 */
export interface StorageAdapter {
  /** Identifies the file on this device, to keep unsaved changes apart. */
  readonly key: string
  readonly user: User
  getState(): Promise<FileState>
  read(): Promise<{ bytes: Uint8Array; revision: string }>
  /** Replaces the content and returns the new revision. */
  write(bytes: Uint8Array): Promise<string>
  readBackup(): Promise<Uint8Array>
  writeBackup(bytes: Uint8Array): Promise<void>
  /** With `closing`, the request must survive the page being closed. */
  writeLock(lock: Lock | null, options?: { closing?: boolean }): Promise<void>
}

export interface FileNames {
  folder: string
  main: string
  backup: string
  mimeType: string
}
