import { googleConfig } from '../config'
import { AuthError, CancelledError, OfflineError } from './errors'

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file'
/** Stop using a token a little before Google does. */
const EXPIRY_MARGIN_MS = 60_000

const scripts = new Map<string, Promise<void>>()

export function loadScript(src: string): Promise<void> {
  let loading = scripts.get(src)
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = src
      script.onload = () => resolve()
      script.onerror = () => {
        scripts.delete(src)
        script.remove()
        reject(new OfflineError(`Cannot load ${src}`))
      }
      document.head.append(script)
    })
    scripts.set(src, loading)
  }
  return loading
}

/** Call early: a sign-in window opens only if it directly follows a click. */
export const prepareSignIn = () => loadScript('https://accounts.google.com/gsi/client')

let token: { value: string; expiresAt: number } | null = null

/** Opens the Google sign-in window. Call it from a click. */
export async function signIn(emailHint?: string): Promise<void> {
  await prepareSignIn()
  token = await new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: googleConfig.clientId,
      scope: DRIVE_SCOPE,
      login_hint: emailHint,
      callback: (response) => {
        if (response.error) {
          reject(new CancelledError(response.error))
        } else if (!google.accounts.oauth2.hasGrantedAllScopes(response, DRIVE_SCOPE)) {
          reject(new CancelledError('Drive access was not granted'))
        } else {
          resolve({
            value: response.access_token,
            expiresAt: Date.now() + Number(response.expires_in) * 1000 - EXPIRY_MARGIN_MS,
          })
        }
      },
      error_callback: (error) => reject(new CancelledError(error.type)),
    })
    // An empty prompt asks for consent only the first time.
    client.requestAccessToken({ prompt: '' })
  })
}

export const hasToken = () => token !== null && Date.now() < token.expiresAt

export function getToken(): string {
  if (!token || !hasToken()) throw new AuthError('Sign in again')
  return token.value
}
