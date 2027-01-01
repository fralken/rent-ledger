import type { BrowserContext, Route } from '@playwright/test'

interface FakeFile {
  id: string
  name: string
  content: Buffer
  revision: number
  appProperties: Record<string, string>
  /** Users whose app can open the file: who created it, and who picked it. */
  granted: Set<string>
}

/** Google Drive with the few requests the app makes, shared by several browser contexts. */
export class FakeGoogle {
  files = new Map<string, FakeFile>()
  offline = new Set<string>()
  /** File names chosen at each opening of the file window. By default, all of them. */
  picks: string[][] = []
  private nextId = 1

  /** Signs a browser context in as this user. */
  async signIn(context: BrowserContext, name: string) {
    await context.route('https://accounts.google.com/gsi/client', (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: `window.google = { ...window.google, accounts: { oauth2: {
          initTokenClient: (config) => ({
            requestAccessToken: () =>
              setTimeout(() => config.callback({ access_token: '${name}', expires_in: '3600' })),
          }),
          hasGrantedAllScopes: () => true,
        } } }`,
      }),
    )
    // Choosing a file in the window is what gives the app access to it.
    await context.exposeFunction('fakePick', () => {
      const names = this.picks.shift()
      const files = [...this.files.values()].filter((file) => !names || names.includes(file.name))
      files.forEach((file) => file.granted.add(name))
      return files.map(({ id }) => ({ id }))
    })
    await context.route('https://apis.google.com/js/api.js', (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: `window.gapi = { load: (name, options) => options.callback() }
          const chain = (own) => new Proxy(own, {
            get: (target, key, self) => key in target ? target[key] : () => self,
          })
          let callback
          window.google.picker = {
            Action: { PICKED: 'picked', CANCEL: 'cancel' }, Feature: {}, ViewId: {},
            DocsView: function () { return chain({}) },
            PickerBuilder: function () {
              return chain({
                setCallback(value) { callback = value; return this },
                build: () => ({
                  dispose() {},
                  setVisible: () =>
                    window.fakePick().then((docs) => callback({ action: 'picked', docs })),
                }),
              })
            },
          }`,
      }),
    )
    await context.route('https://www.googleapis.com/**', (route) => this.answer(route, name))
  }

  file(name: string): FakeFile {
    return [...this.files.values()].find((file) => file.name === name)!
  }

  private async answer(route: Route, name: string) {
    if (this.offline.has(name)) return route.abort('internetdisconnected')
    const request = route.request()
    const { pathname, searchParams } = new URL(request.url())
    const id = pathname.split('/files/')[1]

    if (pathname.endsWith('/about')) {
      return route.fulfill({
        json: { user: { displayName: name, emailAddress: `${name.toLowerCase()}@example.com` } },
      })
    }
    if (!id && request.method() === 'GET') {
      const files = [...this.files.values()].filter((file) => file.granted.has(name))
      return route.fulfill({ json: { files } })
    }
    if (!id) return route.fulfill({ json: this.create(request, name) })

    const file = this.files.get(id)
    if (!file?.granted.has(name)) return route.fulfill({ status: 404, body: 'not found' })
    if (request.method() === 'PATCH' && pathname.startsWith('/upload/')) {
      file.content = request.postDataBuffer() ?? Buffer.alloc(0)
      file.revision++
    } else if (request.method() === 'PATCH') {
      const { appProperties } = request.postDataJSON() as {
        appProperties: Record<string, string | null>
      }
      for (const [key, value] of Object.entries(appProperties)) {
        if (value === null) delete file.appProperties[key]
        else file.appProperties[key] = value
      }
    } else if (searchParams.get('alt') === 'media') {
      return route.fulfill({ body: file.content })
    }
    return route.fulfill({
      json: {
        id,
        name: file.name,
        headRevisionId: `r${file.revision}`,
        appProperties: file.appProperties,
      },
    })
  }

  private create(request: ReturnType<Route['request']>, user: string) {
    const id = `file-${this.nextId++}`
    const contentType = request.headers()['content-type'] ?? ''
    if (!contentType.startsWith('multipart/related')) return { id: `folder-${id}` }
    // Each part is: headers, an empty line, content, a line break and the boundary.
    const body = request.postDataBuffer()!
    const boundary = `--${contentType.split('boundary=')[1]!}`
    const parts: Buffer[] = []
    for (let start = body.indexOf(boundary); ; ) {
      const end = body.indexOf(boundary, start + boundary.length)
      if (end < 0) break
      const content = body.indexOf('\r\n\r\n', start) + 4
      parts.push(body.subarray(content, end - 2))
      start = end
    }
    const { name, appProperties } = JSON.parse(parts[0]!.toString('utf8')) as FakeFile
    const granted = new Set([user])
    this.files.set(id, { id, name, appProperties, content: parts[1]!, revision: 1, granted })
    return { id }
  }
}
