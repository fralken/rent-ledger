import { expect, test, type Page } from '@playwright/test'
import { FakeGoogle } from './fakeGoogle'
import { addProperty, badge, click, openApp, query, saved, section } from './helpers'

const MAIN = 'affitti.db'
const BACKUP = 'affitti.backup.db'

const properties = (google: FakeGoogle, file = MAIN) =>
  query(google.file(file).content, 'SELECT name FROM property ORDER BY id').flat()

async function close(page: Page) {
  await section(page, 'Altro')
  await click(page, 'Chiudi')
  await expect(page.getByRole('button', { name: 'Apri il database' })).toBeVisible()
}

async function seesProperty(page: Page, name: string) {
  await section(page, 'Immobili')
  await expect(page.getByRole('list').getByText(name)).toBeVisible()
}

test('two people share a database, one at a time', async ({ browser }) => {
  const google = new FakeGoogle()
  const ada = await openApp(browser, google, 'Ada')
  await click(ada, 'Crea un nuovo database')
  await addProperty(ada, 'Mansarda è in città')
  await saved(ada)
  expect(properties(google)).toEqual(['Mansarda è in città'])

  const bob = await openApp(browser, google, 'Bob')
  await click(bob, 'Apri un database esistente')
  await click(bob, 'Scegli da Drive')
  await expect(bob.getByText('Lo sta usando Ada')).toBeVisible()

  await click(bob, 'Consulta senza modificare')
  await seesProperty(bob, 'Mansarda è in città')
  await expect(badge(bob)).toHaveText('Sola lettura')
  await expect(bob.getByRole('link', { name: 'Aggiungi immobile' })).toHaveCount(0)
  await close(bob)

  // Ada closes the page without using the button. Only the event is simulated, because requests
  // sent while a page really closes do not reach the fake Google.
  await ada.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')))
  await expect.poll(() => google.file(MAIN).appProperties.lockSession).toBeUndefined()

  await click(bob, 'Apri il database')
  await addProperty(bob, 'Cantina')
  await saved(bob)
  expect(google.file(MAIN).appProperties.lockName).toBe('Bob')
  expect(
    query(
      google.file(MAIN).content,
      "SELECT user_name FROM audit_log WHERE table_name = 'property' ORDER BY id",
    ).flat(),
  ).toEqual(['Ada', 'Bob'])
})

test('a forced unlock never loses the newer data', async ({ browser }) => {
  const google = new FakeGoogle()
  const ada = await openApp(browser, google, 'Ada')
  await click(ada, 'Crea un nuovo database')
  await addProperty(ada, 'Mansarda')
  await saved(ada)

  const bob = await openApp(browser, google, 'Bob')
  await click(bob, 'Apri un database esistente')
  await click(bob, 'Scegli da Drive')
  await click(bob, 'Forza lo sblocco')
  await addProperty(bob, 'Di Bob')
  await saved(bob)

  await addProperty(ada, 'Tardivo')
  await expect(ada.getByRole('alert')).toContainText('non è stata salvata')
  expect(properties(google)).toEqual(['Mansarda', 'Di Bob'])
  await click(ada, 'Scarta la mia modifica e ricarica')
  await seesProperty(ada, 'Di Bob')
  await expect(ada.getByText('Tardivo')).toHaveCount(0)
  await expect(badge(ada)).toHaveText('Sola lettura')
})

test('a change made without network survives closing the page', async ({ browser }) => {
  const google = new FakeGoogle()
  const page = await openApp(browser, google, 'Ada')
  await click(page, 'Crea un nuovo database')
  await saved(page)

  google.offline.add('Ada')
  await addProperty(page, 'Senza rete')
  await expect(badge(page)).toHaveText('Non salvato')
  google.offline.clear()

  await page.reload()
  await click(page, 'Apri il database')
  await seesProperty(page, 'Senza rete')
  await saved(page)
  expect(properties(google)).toEqual(['Senza rete'])
})

test('the previous version can be restored', async ({ browser }) => {
  const google = new FakeGoogle()
  const page = await openApp(browser, google, 'Ada')
  await click(page, 'Crea un nuovo database')
  await addProperty(page, 'Da annullare')
  await saved(page)
  await section(page, 'Altro')
  await click(page, 'Ripristina la versione precedente')
  await click(page, 'Ripristina')
  await section(page, 'Immobili')
  await expect(page.getByText('Nessun immobile.')).toBeVisible()
  await expect.poll(() => properties(google)).toEqual([])
  expect(properties(google, BACKUP)).toEqual(['Da annullare'])
})

test('files can be chosen one at a time, once for all devices', async ({ browser }) => {
  const google = new FakeGoogle()
  const ada = await openApp(browser, google, 'Ada')
  await click(ada, 'Crea un nuovo database')
  await addProperty(ada, 'Mansarda')
  await saved(ada)
  await close(ada)

  google.picks = [[BACKUP], [MAIN]]
  const bobPhone = await openApp(browser, google, 'Bob')
  await click(bobPhone, 'Apri un database esistente')
  await click(bobPhone, 'Scegli da Drive')
  await expect(bobPhone.getByText(`✓ ${BACKUP}`)).toBeVisible()
  await click(bobPhone, 'Scegli l’altro file')
  await seesProperty(bobPhone, 'Mansarda')
  await close(bobPhone)

  const bobComputer = await openApp(browser, google, 'Bob')
  await click(bobComputer, 'Apri un database esistente')
  await seesProperty(bobComputer, 'Mansarda')
})

test('with two databases, the user chooses which one to open', async ({ browser }) => {
  const google = new FakeGoogle()
  for (let i = 0; i < 2; i++) {
    const page = await openApp(browser, google, 'Ada')
    await click(page, 'Crea un nuovo database')
    await saved(page)
  }
  const page = await openApp(browser, google, 'Ada')
  await click(page, 'Apri un database esistente')
  await expect(page.getByRole('heading', { name: 'Scegli i file del database' })).toBeVisible()
})

test('files left from the trial are ignored', async ({ browser }) => {
  const google = new FakeGoogle()
  const addTrial = (name: string, role: string) =>
    google.files.set(name, {
      id: name,
      name,
      content: Buffer.from('[]'),
      revision: 1,
      appProperties: { role, database: 'trial' },
      granted: new Set(['Ada']),
    })
  addTrial('affitti-prova.json', 'main')
  addTrial('affitti-prova.backup.json', 'backup')

  const page = await openApp(browser, google, 'Ada')
  await click(page, 'Apri un database esistente')
  await click(page, 'Scegli da Drive')
  await expect(page.getByRole('alert')).toContainText('non è un database')
  await click(page, 'Annulla')
  await click(page, 'Crea un nuovo database')
  await addProperty(page, 'Mansarda')
  await saved(page)

  const other = await openApp(browser, google, 'Ada')
  await click(other, 'Apri un database esistente')
  await expect(other.getByRole('heading', { name: 'Database in uso' })).toBeVisible()
})
