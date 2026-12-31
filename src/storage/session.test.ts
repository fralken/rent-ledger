import { beforeEach, describe, expect, it } from 'vitest'
import { OfflineError } from './errors'
import type { LocalStore } from './localStore'
import { LOCK_EXPIRY_MS, LOCK_REFRESH_MS, type Lock } from './lock'
import { Session, type OpenOptions } from './session'
import type { StorageAdapter } from './StorageAdapter'

const encode = (text: string) => new TextEncoder().encode(text)
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

/** The shared file, as the storage service sees it. */
class FakeCloud {
  content = 'v0'
  backup = ''
  revision = 0
  lock: Lock | null = null
  offline = false
  loseNextAnswer = false

  adapterFor(name: string): StorageAdapter {
    const call = async <T>(action: () => T): Promise<T> => {
      if (this.offline) throw new OfflineError('offline')
      return action()
    }
    return {
      key: 'fake',
      user: { id: `${name}@example.com`, name },
      getState: () => call(() => ({ revision: String(this.revision), lock: this.lock })),
      read: () =>
        call(() => ({ bytes: encode(this.content), revision: String(this.revision) })),
      write: (bytes) =>
        call(() => {
          this.content = decode(bytes)
          this.revision++
          if (this.loseNextAnswer) {
            this.loseNextAnswer = false
            throw new OfflineError('answer lost')
          }
          return String(this.revision)
        }),
      readBackup: () => call(() => encode(this.backup)),
      writeBackup: (bytes) => call(() => void (this.backup = decode(bytes))),
      writeLock: (lock) => call(() => void (this.lock = lock)),
    }
  }
}

function memoryStore(): LocalStore {
  const values = new Map<string, unknown>()
  return {
    get: async <T>(key: string) => values.get(key) as T | undefined,
    set: async (key, value) => void values.set(key, value),
    delete: async (key) => void values.delete(key),
  }
}

let cloud: FakeCloud
let time: number
let stores: Record<string, LocalStore>

const open = (name: string, options: Partial<OpenOptions> = {}) =>
  Session.open({
    adapter: cloud.adapterFor(name),
    sessionId: `${name}-1`,
    store: (stores[name] ??= memoryStore()),
    now: () => time,
    ...options,
  })

async function openSession(name: string, options?: Partial<OpenOptions>): Promise<Session> {
  const result = await open(name, options)
  if (result.status !== 'open') throw new Error('in use')
  return result.session
}

beforeEach(() => {
  cloud = new FakeCloud()
  time = 1_000_000_000
  stores = {}
})

describe('lock', () => {
  it('tells the second user who is using the file, and lets them read', async () => {
    await openSession('Ada')
    const result = await open('Bob')
    expect(result).toMatchObject({ status: 'in-use', lock: { userName: 'Ada', since: time } })

    const reader = await openSession('Bob', { readOnly: true })
    expect(reader.canEdit).toBe(false)
    expect(reader.getSnapshot().otherLock?.userName).toBe('Ada')
    await expect(reader.change(encode('x'))).rejects.toThrow()
    expect(cloud.content).toBe('v0')
    expect(cloud.lock?.userName).toBe('Ada')
  })

  it('is released on close', async () => {
    const ada = await openSession('Ada')
    await ada.close()
    expect(cloud.lock).toBeNull()
    expect((await open('Bob')).status).toBe('open')
  })

  it('expires without activity, and activity keeps it alive', async () => {
    const ada = await openSession('Ada')
    time += LOCK_REFRESH_MS
    await ada.touch()
    time += LOCK_EXPIRY_MS - 1
    expect((await open('Bob')).status).toBe('in-use')
    time += 1
    expect((await open('Bob')).status).toBe('open')
  })

  it('is taken back by the same window after a reload', async () => {
    await openSession('Ada')
    expect((await open('Ada')).status).toBe('open')
    expect((await open('Ada', { sessionId: 'Ada-2' })).status).toBe('in-use')
  })

  it('can be forced, and the first user can no longer write', async () => {
    const ada = await openSession('Ada')
    const bob = await openSession('Bob', { force: true })
    await ada.change(encode('from Ada'))
    expect(ada.getSnapshot()).toMatchObject({ problem: 'lock-lost', saved: 'unsaved' })
    expect(ada.canEdit).toBe(false)
    expect(cloud.content).toBe('v0')

    await bob.change(encode('from Bob'))
    expect(cloud.content).toBe('from Bob')
    await ada.close()
    expect(cloud.lock?.userName).toBe('Bob')
  })
})

describe('saving', () => {
  it('writes each change and backs up once per session', async () => {
    const ada = await openSession('Ada')
    await ada.change(encode('v1'))
    await ada.change(encode('v2'))
    expect(cloud).toMatchObject({ content: 'v2', backup: 'v0' })
    expect(ada.getSnapshot().saved).toBe('saved')
  })

  it('saves the last of several quick changes', async () => {
    const ada = await openSession('Ada')
    await Promise.all([ada.change(encode('v1')), ada.change(encode('v2'))])
    expect(cloud.content).toBe('v2')
    expect(ada.getSnapshot().saved).toBe('saved')
  })

  it('never overwrites a newer version, even after the lock expired', async () => {
    const ada = await openSession('Ada')
    time += LOCK_EXPIRY_MS
    const bob = await openSession('Bob')
    await bob.change(encode('from Bob'))
    await bob.close()

    await ada.change(encode('from Ada'))
    expect(ada.getSnapshot()).toMatchObject({ problem: 'conflict', saved: 'unsaved' })
    expect(cloud.content).toBe('from Bob')

    await ada.reload()
    expect(decode(ada.getSnapshot().bytes)).toBe('from Bob')
    await ada.change(encode('from Bob and Ada'))
    expect(cloud).toMatchObject({ content: 'from Bob and Ada', backup: 'from Bob' })
  })

  it('keeps a change made offline and saves it later', async () => {
    const ada = await openSession('Ada')
    cloud.offline = true
    await ada.change(encode('v1'))
    expect(ada.getSnapshot()).toMatchObject({ problem: 'offline', saved: 'unsaved' })
    cloud.offline = false
    await ada.retry()
    expect(cloud.content).toBe('v1')
    expect(ada.getSnapshot()).toMatchObject({ problem: null, saved: 'saved' })
  })

  it('saves an offline change after the page was closed and opened again', async () => {
    const ada = await openSession('Ada')
    cloud.offline = true
    await ada.change(encode('v1'))
    cloud.offline = false
    const again = await openSession('Ada')
    expect(cloud.content).toBe('v1')
    expect(again.getSnapshot().saved).toBe('saved')
  })

  it('does not apply an old offline change over a newer version', async () => {
    const ada = await openSession('Ada')
    cloud.offline = true
    await ada.change(encode('from Ada'))
    cloud.offline = false
    const bob = await openSession('Bob', { force: true })
    await bob.change(encode('from Bob'))
    await bob.close()

    const again = await openSession('Ada')
    expect(again.getSnapshot()).toMatchObject({ problem: 'conflict', saved: 'unsaved' })
    expect(cloud.content).toBe('from Bob')
  })

  it('recognises its own save when the answer got lost', async () => {
    const ada = await openSession('Ada')
    cloud.loseNextAnswer = true
    await ada.change(encode('v1'))
    expect(ada.getSnapshot().problem).toBe('offline')
    await ada.retry()
    expect(ada.getSnapshot()).toMatchObject({ problem: null, saved: 'saved' })
    expect(cloud).toMatchObject({ content: 'v1', revision: 1 })
  })

  it('restores the previous version, and can undo it', async () => {
    const ada = await openSession('Ada')
    await ada.change(encode('v1'))
    await ada.restoreBackup()
    expect(cloud).toMatchObject({ content: 'v0', backup: 'v1' })
    await ada.restoreBackup()
    expect(cloud).toMatchObject({ content: 'v1', backup: 'v0' })
  })
})
