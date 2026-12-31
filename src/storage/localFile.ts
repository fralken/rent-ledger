import { CancelledError, NotFoundError } from './errors'
import type { Lock } from './lock'
import type { FileNames, StorageAdapter } from './StorageAdapter'

// Not in the standard DOM types yet. Firefox and Safari do not have the folder picker.
declare global {
  interface Window {
    showDirectoryPicker?: (options?: { mode?: 'readwrite' }) => Promise<FileSystemDirectoryHandle>
  }
  interface FileSystemHandle {
    requestPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState>
  }
}

const LOCK_FILE = 'lock.json'

export const canUseLocalFolder = () => typeof window.showDirectoryPicker === 'function'

export async function pickLocalFolder(): Promise<FileSystemDirectoryHandle> {
  try {
    return await window.showDirectoryPicker!({ mode: 'readwrite' })
  } catch (error) {
    throw new CancelledError('No folder chosen', { cause: error })
  }
}

const isMissing = (error: unknown) =>
  error instanceof DOMException && error.name === 'NotFoundError'

async function readFile(folder: FileSystemDirectoryHandle, name: string): Promise<Uint8Array> {
  try {
    const file = await (await folder.getFileHandle(name)).getFile()
    return new Uint8Array(await file.arrayBuffer())
  } catch (error) {
    if (isMissing(error)) throw new NotFoundError(`${name} is missing`, { cause: error })
    throw error
  }
}

async function writeFile(folder: FileSystemDirectoryHandle, name: string, bytes: Uint8Array) {
  const handle = await folder.getFileHandle(name, { create: true })
  const stream = await handle.createWritable()
  await stream.write(bytes as Uint8Array<ArrayBuffer>)
  await stream.close()
}

async function hash(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)
  return new Uint8Array(digest).toHex()
}

/** Opens the database in a folder of this computer, creating it if the folder has none. */
export async function openLocalFolder(
  folder: FileSystemDirectoryHandle,
  names: FileNames,
  emptyContent: Uint8Array,
): Promise<StorageAdapter> {
  const permission = await folder.requestPermission?.({ mode: 'readwrite' })
  if (permission && permission !== 'granted') throw new CancelledError('Folder access refused')

  try {
    await readFile(folder, names.main)
  } catch (error) {
    if (!(error instanceof NotFoundError)) throw error
    await writeFile(folder, names.backup, emptyContent)
    await writeFile(folder, names.main, emptyContent)
  }

  const read = async () => {
    const bytes = await readFile(folder, names.main)
    return { bytes, revision: await hash(bytes) }
  }
  const readLock = async (): Promise<Lock | null> => {
    try {
      return JSON.parse(new TextDecoder().decode(await readFile(folder, LOCK_FILE))) as Lock | null
    } catch (error) {
      // An unreadable lock must not keep everyone out.
      if (error instanceof NotFoundError || error instanceof SyntaxError) return null
      throw error
    }
  }

  return {
    key: `local:${folder.name}`,
    user: { id: 'local', name: 'Questo computer' },
    read,
    getState: async () => ({ revision: (await read()).revision, lock: await readLock() }),
    async write(bytes) {
      await writeFile(folder, names.main, bytes)
      return hash(bytes)
    },
    readBackup: () => readFile(folder, names.backup),
    writeBackup: (bytes) => writeFile(folder, names.backup, bytes),
    writeLock: (lock) =>
      writeFile(folder, LOCK_FILE, new TextEncoder().encode(JSON.stringify(lock))),
  }
}
