import {
  createDriveFiles,
  fetchUser,
  googleDriveAdapter,
  identifyDriveFiles,
  type DriveFiles,
} from '../storage/googleDrive'
import { getToken, signIn } from '../storage/googleAuth'
import { pickDriveFiles } from '../storage/googlePicker'
import { openLocalFolder, pickLocalFolder } from '../storage/localFile'
import { indexedDbStore } from '../storage/localStore'
import type { StorageAdapter } from '../storage/StorageAdapter'
import { encodeNotes, trialFiles } from './trialData'

export const store = indexedDbStore()

/** What this device remembers, so that the next time one click is enough. */
export type SavedConnection =
  | { kind: 'drive'; files: DriveFiles; email: string }
  | { kind: 'local'; folder: FileSystemDirectoryHandle }

const KEY = 'trial-connection'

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
  return connectDrive(await createDriveFiles(getToken, trialFiles, encodeNotes([])))
}

/** Returns null when the user closed the file window. */
export async function openFromDrive(): Promise<StorageAdapter | null> {
  await signIn()
  const ids = await pickDriveFiles(getToken())
  if (!ids) return null
  const files = await identifyDriveFiles(getToken, ids)
  if (!files) {
    throw new WrongFilesError(`Seleziona insieme ${trialFiles.main} e ${trialFiles.backup}.`)
  }
  return connectDrive(files)
}

export async function openFromFolder(): Promise<StorageAdapter> {
  const folder = await pickLocalFolder()
  const adapter = await openLocalFolder(folder, trialFiles, encodeNotes([]))
  await store.set(KEY, { kind: 'local', folder } satisfies SavedConnection)
  return adapter
}

export async function reconnect(connection: SavedConnection): Promise<StorageAdapter> {
  if (connection.kind === 'local') {
    return openLocalFolder(connection.folder, trialFiles, encodeNotes([]))
  }
  await signIn(connection.email)
  return connectDrive(connection.files)
}

/** Its message is shown to the user as it is. */
export class WrongFilesError extends Error {}
