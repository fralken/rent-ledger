// Temporary content to try storage with two real accounts. Phase 3 replaces it with SQLite.
// The file names differ from the final ones, so the real database starts clean.
import type { FileNames } from '../storage/StorageAdapter'

export const trialFiles: FileNames = {
  folder: 'Affitti (prova)',
  main: 'affitti-prova.json',
  backup: 'affitti-prova.backup.json',
  mimeType: 'application/json',
}

export interface TrialNote {
  text: string
  by: string
  at: string
}

export const encodeNotes = (notes: TrialNote[]) => new TextEncoder().encode(JSON.stringify(notes))
export const decodeNotes = (bytes: Uint8Array) =>
  JSON.parse(new TextDecoder().decode(bytes)) as TrialNote[]
