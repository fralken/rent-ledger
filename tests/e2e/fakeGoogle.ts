import type { BrowserContext, Route } from '@playwright/test'

interface FakeFile {
  id: string
  name: string
  content: string
  revision: number
  appProperties: Record<string, string>
}

/** Google Drive with the few requests the app makes, shared by several browser contexts. */
export class FakeGoogle {
  files = new Map<string, FakeFile>()
  offline = new Set<string>()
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
    // The file window: "picks" every file there is.
    await context.route('https://apis.google.com/js/api.js', (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: `window.gapi = { load: (name, options) => options.callback() }
          const chain = (own) => new Proxy(own, {
            get: (target, key, self) => key in target ? target[key] : () => self,
          })
          let callback
          const docs = ${JSON.stringify([...this.files.keys()].map((id) => ({ id })))}
          window.google.picker = {
            Action: { PICKED: 'picked', CANCEL: 'cancel' }, Feature: {}, ViewId: {},
            DocsView: function () { return chain({}) },
            PickerBuilder: function () {
              return chain({
                setCallback(value) { callback = value; return this },
                build: () => ({
                  dispose() {},
                  setVisible: () => setTimeout(() => callback({ action: 'picked', docs })),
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
    if (!id) return route.fulfill({ json: this.create(request) })

    const file = this.files.get(id)
    if (!file) return route.fulfill({ status: 404, body: 'not found' })
    if (request.method() === 'PATCH' && pathname.startsWith('/upload/')) {
      file.content = request.postData() ?? ''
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

  private create(request: ReturnType<Route['request']>) {
    const id = `file-${this.nextId++}`
    const contentType = request.headers()['content-type'] ?? ''
    if (!contentType.startsWith('multipart/related')) return { id: `folder-${id}` }
    const body = (request.postDataBuffer() ?? Buffer.from('')).toString('utf8')
    const boundary = contentType.split('boundary=')[1]!
    const [metadata, content] = body
      .split(`--${boundary}`)
      .slice(1, 3)
      .map((part) => part.slice(part.indexOf('\r\n\r\n') + 4, -2))
    const { name, appProperties } = JSON.parse(metadata!) as FakeFile
    this.files.set(id, { id, name, appProperties, content: content!, revision: 1 })
    return { id }
  }
}
