import { expect, test, type Browser, type Page } from '@playwright/test'
import { FakeGoogle } from './fakeGoogle'

async function openApp(browser: Browser, google: FakeGoogle, name: string): Promise<Page> {
  const context = await browser.newContext()
  await google.signIn(context, name)
  const page = await context.newPage()
  await page.goto('./')
  return page
}

async function addNote(page: Page, text: string) {
  await page.getByLabel('Nuova nota').fill(text)
  await page.getByRole('button', { name: 'Aggiungi' }).click()
  await expect(page.getByText(text)).toBeVisible()
}

const click = (page: Page, name: string) => page.getByRole('button', { name }).click()
const badge = (page: Page) => page.getByRole('status')

test('two people share a database, one at a time', async ({ browser }) => {
  const google = new FakeGoogle()
  const ada = await openApp(browser, google, 'Ada')
  await click(ada, 'Crea un nuovo database')
  await addNote(ada, 'Affitto di gennaio è pagato')
  await expect(badge(ada)).toHaveText('Salvato')
  expect(google.file('affitti-prova.json').content).toContain('è pagato')

  const bob = await openApp(browser, google, 'Bob')
  await click(bob, 'Apri un database esistente')
  await click(bob, 'Scegli da Drive')
  await expect(bob.getByText('Lo sta usando Ada')).toBeVisible()

  await click(bob, 'Consulta senza modificare')
  await expect(bob.getByText('Affitto di gennaio è pagato')).toBeVisible()
  await expect(badge(bob)).toHaveText('Sola lettura')
  await expect(bob.getByLabel('Nuova nota')).toHaveCount(0)
  await click(bob, 'Chiudi')

  // Ada closes the page without using the button. Only the event is simulated, because requests
  // sent while a page really closes do not reach the fake Google.
  await ada.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')))
  await expect
    .poll(() => google.file('affitti-prova.json').appProperties.lockSession)
    .toBeUndefined()

  await click(bob, 'Apri il database')
  await addNote(bob, 'Nota di Bob')
  await expect(badge(bob)).toHaveText('Salvato')
  expect(google.file('affitti-prova.json').appProperties.lockName).toBe('Bob')
})

test('a forced unlock never loses the newer data', async ({ browser }) => {
  const google = new FakeGoogle()
  const ada = await openApp(browser, google, 'Ada')
  await click(ada, 'Crea un nuovo database')
  await addNote(ada, 'Prima nota')
  await expect(badge(ada)).toHaveText('Salvato')

  const bob = await openApp(browser, google, 'Bob')
  await click(bob, 'Apri un database esistente')
  await click(bob, 'Scegli da Drive')
  await click(bob, 'Forza lo sblocco')
  await addNote(bob, 'Nota di Bob')
  await expect(badge(bob)).toHaveText('Salvato')

  await addNote(ada, 'Nota tardiva')
  await expect(ada.getByRole('alert')).toContainText('non è stata salvata')
  expect(google.file('affitti-prova.json').content).not.toContain('Nota tardiva')
  await click(ada, 'Scarta la mia modifica e ricarica')
  await expect(ada.getByText('Nota di Bob')).toBeVisible()
  await expect(badge(ada)).toHaveText('Sola lettura')
})

test('a change made without network survives closing the page', async ({ browser }) => {
  const google = new FakeGoogle()
  const page = await openApp(browser, google, 'Ada')
  await click(page, 'Crea un nuovo database')
  await expect(badge(page)).toHaveText('Salvato')

  google.offline.add('Ada')
  await addNote(page, 'Senza rete')
  await expect(badge(page)).toHaveText('Non salvato')
  google.offline.clear()

  await page.reload()
  await click(page, 'Apri il database')
  await expect(page.getByText('Senza rete')).toBeVisible()
  await expect(badge(page)).toHaveText('Salvato')
  expect(google.file('affitti-prova.json').content).toContain('Senza rete')
})

test('the previous version can be restored', async ({ browser }) => {
  const google = new FakeGoogle()
  const page = await openApp(browser, google, 'Ada')
  await click(page, 'Crea un nuovo database')
  await addNote(page, 'Da annullare')
  await expect(badge(page)).toHaveText('Salvato')
  await click(page, 'Ripristina la versione precedente')
  await expect(page.getByText('Nessuna nota.')).toBeVisible()
  await expect.poll(() => google.file('affitti-prova.json').content).toBe('[]')
  expect(google.file('affitti-prova.backup.json').content).toContain('Da annullare')
})

test('files can be chosen one at a time, once for all devices', async ({ browser }) => {
  const google = new FakeGoogle()
  const ada = await openApp(browser, google, 'Ada')
  await click(ada, 'Crea un nuovo database')
  await addNote(ada, 'Nota condivisa')
  await expect(badge(ada)).toHaveText('Salvato')
  await click(ada, 'Chiudi')

  google.picks = [['affitti-prova.backup.json'], ['affitti-prova.json']]
  const bobPhone = await openApp(browser, google, 'Bob')
  await click(bobPhone, 'Apri un database esistente')
  await click(bobPhone, 'Scegli da Drive')
  await expect(bobPhone.getByText('✓ affitti-prova.backup.json')).toBeVisible()
  await click(bobPhone, 'Scegli l’altro file')
  await expect(bobPhone.getByText('Nota condivisa')).toBeVisible()
  await click(bobPhone, 'Chiudi')

  const bobComputer = await openApp(browser, google, 'Bob')
  await click(bobComputer, 'Apri un database esistente')
  await expect(bobComputer.getByText('Nota condivisa')).toBeVisible()
})

test('with two databases, the user chooses which one to open', async ({ browser }) => {
  const google = new FakeGoogle()
  for (let i = 0; i < 2; i++) {
    const page = await openApp(browser, google, 'Ada')
    await click(page, 'Crea un nuovo database')
    await expect(badge(page)).toHaveText('Salvato')
  }
  const page = await openApp(browser, google, 'Ada')
  await click(page, 'Apri un database esistente')
  await expect(page.getByRole('heading', { name: 'Scegli i file del database' })).toBeVisible()
})
