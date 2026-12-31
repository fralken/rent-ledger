import { googleConfig } from '../config'
import { loadScript } from './googleAuth'

/**
 * Lets the user choose the database and its backup in Drive. Choosing a file is what gives the
 * app access to it: choosing a folder would not give access to what is inside.
 */
export async function pickDriveFiles(token: string): Promise<string[] | null> {
  await loadScript('https://apis.google.com/js/api.js')
  await new Promise<void>((resolve, reject) =>
    gapi.load('picker', { callback: () => resolve(), onerror: reject }),
  )

  const { DocsView, Feature, PickerBuilder, Action, ViewId } = google.picker
  const view = (label: string, ownedByMe: boolean) => {
    const docsView = new DocsView(ViewId.DOCS).setIncludeFolders(true).setOwnedByMe(ownedByMe)
    docsView.setLabel(label)
    return docsView
  }

  return new Promise((resolve) => {
    const picker = new PickerBuilder()
      .setAppId(googleConfig.appId)
      .setDeveloperKey(googleConfig.apiKey)
      .setOAuthToken(token)
      .setLocale('it')
      .setTitle('Seleziona il database e il suo backup')
      .enableFeature(Feature.MULTISELECT_ENABLED)
      .addView(view('Condivisi con me', false))
      .addView(view('Il mio Drive', true))
      .setCallback((response: google.picker.ResponseObject) => {
        if (response.action === Action.CANCEL) {
          picker.dispose()
          resolve(null)
        } else if (response.action === Action.PICKED) {
          picker.dispose()
          resolve((response.docs ?? []).map((document) => document.id))
        }
      })
      .build()
    picker.setVisible(true)
  })
}
