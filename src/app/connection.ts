import {
  createDriveFiles,
  fetchUser,
  findDriveFiles,
  googleDriveAdapter,
  identifyDriveFiles,
  isComplete,
  type DriveFiles,
} from '../storage/googleDrive'
import { getToken, hasToken, signIn } from '../storage/googleAuth'
import { pickDriveFiles } from '../storage/googlePicker'
import { openLocalFolder, pickLocalFolder } from '../storage/localFile'
import { indexedDbStore } from '../storage/localStore'
import type { FileNames, StorageAdapter } from '../storage/StorageAdapter'
import { FormError } from '../ui/messages'
import { Database } from '../db/database'
import { loadSqlJs } from '../db/loadSqlJs'

export const databaseFiles: FileNames = {
  folder: 'Affitti',
  main: 'affitti.db',
  backup: 'affitti.backup.db',
}

export const store = indexedDbStore()

/** An empty database. Nobody is named: it has no changes to sign yet. */
async function emptyDatabase(): Promise<Uint8Array> {
  const db = Database.open(await loadSqlJs(), null, { user: { id: '', name: '' } })
  try {
    return db.export()
  } finally {
    db.close()
  }
}

/** What this device remembers, so that the next time one click is enough. */
export type SavedConnection =
  | { kind: 'drive'; files: DriveFiles; email: string }
  | { kind: 'local'; folder: FileSystemDirectoryHandle }

const KEY = 'connection'

export const loadConnection = () => store.get<SavedConnection>(KEY)
export const forgetConnection = () => store.delete(KEY)

/** Survives a page reload but not a new window, so that each window has its own lock. */
export function getSessionId(): string {
  let id = sessionStorage.getItem('session-id')
  if (!id) {
    id = crypto.randomUUID()
    sessionStorage.setItem('session-id', id)
  }
  return id
}

async function connectDrive(files: DriveFiles): Promise<StorageAdapter> {
  const user = await fetchUser(getToken)
  await store.set(KEY, { kind: 'drive', files, email: user.id } satisfies SavedConnection)
  return googleDriveAdapter(getToken, user, files)
}

export async function createOnDrive(): Promise<StorageAdapter> {
  await signIn()
  return connectDrive(await createDriveFiles(getToken, databaseFiles, await emptyDatabase()))
}

/** Returns null when the user has to choose the files. */
export async function findOnDrive(): Promise<StorageAdapter | null> {
  await signIn()
  const files = await findDriveFiles(getToken)
  return files && connectDrive(files)
}

export type PickResult =
  | { status: 'connected'; adapter: StorageAdapter }
  /** Phones let the user choose one file at a time: ask for the other one. */
  | { status: 'incomplete'; files: Partial<DriveFiles> }
  | { status: 'cancelled' }

export async function pickOnDrive(already: Partial<DriveFiles>): Promise<PickResult> {
  if (!hasToken()) await signIn()
  const ids = await pickDriveFiles(getToken())
  if (!ids) return { status: 'cancelled' }
  const picked = await identifyDriveFiles(getToken, ids)
  if (!picked.mainId && !picked.backupId) {
    throw new FormError(
      `Questo file non è un database. Scegli ${databaseFiles.main} o ${databaseFiles.backup}.`,
    )
  }
  const files = {
    mainId: picked.mainId ?? already.mainId,
    backupId: picked.backupId ?? already.backupId,
  }
  return isComplete(files)
    ? { status: 'connected', adapter: await connectDrive(files) }
    : { status: 'incomplete', files }
}

export async function openFromFolder(): Promise<StorageAdapter> {
  const folder = await pickLocalFolder()
  const adapter = await openLocalFolder(folder, databaseFiles, await emptyDatabase())
  await store.set(KEY, { kind: 'local', folder } satisfies SavedConnection)
  return adapter
}

export async function reconnect(connection: SavedConnection): Promise<StorageAdapter> {
  if (connection.kind === 'local') {
    return openLocalFolder(connection.folder, databaseFiles, await emptyDatabase())
  }
  await signIn(connection.email)
  return connectDrive(connection.files)
}
