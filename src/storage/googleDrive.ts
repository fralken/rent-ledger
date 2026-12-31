import { AuthError, NotFoundError, OfflineError } from './errors'
import type { Lock } from './lock'
import type { FileNames, FileState, StorageAdapter, User } from './StorageAdapter'

const API = 'https://www.googleapis.com/drive/v3'
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3'

export interface DriveFiles {
  mainId: string
  backupId: string
}

type Role = 'main' | 'backup'

interface DriveFile {
  id: string
  name: string
  headRevisionId: string
  appProperties?: Record<string, string>
}

type GetToken = () => string

async function request(getToken: GetToken, url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${getToken()}`)
  let response: Response
  try {
    response = await fetch(url, { ...init, headers, cache: 'no-store' })
  } catch (error) {
    throw new OfflineError('Google Drive cannot be reached', { cause: error })
  }
  if (response.ok) return response

  const details = `Google Drive answered ${response.status}: ${await response.text()}`
  if (response.status === 401) throw new AuthError(details)
  if (response.status === 404) throw new NotFoundError(details)
  if (response.status === 429 || response.status >= 500) throw new OfflineError(details)
  throw new Error(details)
}

const json = (body: unknown): RequestInit => ({
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export async function fetchUser(getToken: GetToken): Promise<User> {
  const response = await request(getToken, `${API}/about?fields=user(displayName,emailAddress)`)
  const { user } = (await response.json()) as { user: { displayName: string; emailAddress: string } }
  return { id: user.emailAddress, name: user.displayName || user.emailAddress }
}

async function createFile(
  getToken: GetToken,
  metadata: Record<string, unknown>,
  content: Uint8Array,
): Promise<string> {
  const boundary = crypto.randomUUID()
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    JSON.stringify(metadata),
    `\r\n--${boundary}\r\nContent-Type: ${String(metadata.mimeType)}\r\n\r\n`,
    content as Uint8Array<ArrayBuffer>,
    `\r\n--${boundary}--`,
  ])
  const response = await request(getToken, `${UPLOAD_API}/files?uploadType=multipart&fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  })
  return ((await response.json()) as { id: string }).id
}

/** Creates the folder with the database and its backup. The user then shares the folder. */
export async function createDriveFiles(
  getToken: GetToken,
  names: FileNames,
  content: Uint8Array,
): Promise<DriveFiles> {
  const response = await request(getToken, `${API}/files?fields=id`, {
    method: 'POST',
    ...json({ name: names.folder, mimeType: 'application/vnd.google-apps.folder' }),
  })
  const { id: folderId } = (await response.json()) as { id: string }
  const create = (name: string, role: Role) =>
    createFile(
      getToken,
      { name, mimeType: names.mimeType, parents: [folderId], appProperties: { role } },
      content,
    )
  const mainId = await create(names.main, 'main')
  const backupId = await create(names.backup, 'backup')
  return { mainId, backupId }
}

/** Recognises the two files among the picked ones, even if they were renamed. */
export async function identifyDriveFiles(
  getToken: GetToken,
  ids: string[],
): Promise<DriveFiles | null> {
  const files = await Promise.all(
    ids.map(async (id) => {
      const response = await request(getToken, `${API}/files/${id}?fields=id,appProperties`)
      return (await response.json()) as DriveFile
    }),
  )
  const find = (role: Role) => files.filter((file) => file.appProperties?.role === role)
  const [main, ...otherMains] = find('main')
  const [backup, ...otherBackups] = find('backup')
  if (!main || !backup || otherMains.length > 0 || otherBackups.length > 0) return null
  return { mainId: main.id, backupId: backup.id }
}

// The lock lives in hidden properties of the file: they do not change its content or revision.
// Google allows 124 bytes for each name and value together.
const LOCK_PROPERTIES = ['lockSession', 'lockUser', 'lockName', 'lockSince', 'lockActivity'] as const

function lockToProperties(lock: Lock | null): Record<string, string | null> {
  if (!lock) return Object.fromEntries(LOCK_PROPERTIES.map((name) => [name, null]))
  return {
    lockSession: lock.sessionId,
    lockUser: lock.userId.slice(0, 100),
    lockName: [...lock.userName].slice(0, 25).join(''),
    lockSince: String(lock.since),
    lockActivity: String(lock.lastActivity),
  }
}

function lockFromProperties(properties: Record<string, string> = {}): Lock | null {
  if (!properties.lockSession) return null
  return {
    sessionId: properties.lockSession,
    userId: properties.lockUser ?? '',
    userName: properties.lockName ?? '',
    since: Number(properties.lockSince),
    lastActivity: Number(properties.lockActivity),
  }
}

export function googleDriveAdapter(
  getToken: GetToken,
  user: User,
  { mainId, backupId }: DriveFiles,
): StorageAdapter {
  const download = async (id: string) => {
    const response = await request(getToken, `${API}/files/${id}?alt=media`)
    return new Uint8Array(await response.arrayBuffer())
  }
  const upload = async (id: string, bytes: Uint8Array) => {
    const response = await request(
      getToken,
      `${UPLOAD_API}/files/${id}?uploadType=media&fields=headRevisionId`,
      { method: 'PATCH', body: bytes as Uint8Array<ArrayBuffer> },
    )
    return ((await response.json()) as DriveFile).headRevisionId
  }
  const getState = async (): Promise<FileState> => {
    const fields = 'headRevisionId,appProperties,trashed'
    const response = await request(getToken, `${API}/files/${mainId}?fields=${fields}`)
    const file = (await response.json()) as DriveFile & { trashed?: boolean }
    if (file.trashed) throw new NotFoundError('The database is in the Drive bin')
    return { revision: file.headRevisionId, lock: lockFromProperties(file.appProperties) }
  }

  return {
    key: `drive:${mainId}`,
    user,
    getState,
    async read() {
      // The content and its revision come from two requests: make sure they match.
      for (let attempt = 0; attempt < 3; attempt++) {
        const { revision } = await getState()
        const bytes = await download(mainId)
        if ((await getState()).revision === revision) return { bytes, revision }
      }
      throw new OfflineError('The file keeps changing')
    },
    write: (bytes) => upload(mainId, bytes),
    readBackup: () => download(backupId),
    writeBackup: async (bytes) => void (await upload(backupId, bytes)),
    async writeLock(lock, { closing = false } = {}) {
      await request(getToken, `${API}/files/${mainId}?fields=id`, {
        method: 'PATCH',
        keepalive: closing,
        ...json({ appProperties: lockToProperties(lock) }),
      })
    },
  }
}
