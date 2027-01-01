import { expect, test } from '@playwright/test'
import { addProperty, addTenant, badge, click, openApp, row, saved, section, startApp } from './helpers'

test('a full month: bills, payments in cash and by transfer, a late tenant, totals', async ({ browser }) => {
  const { google, page } = await startApp(browser, '2030-03-10')
  await expect(page.getByRole('heading', { name: 'Benvenuti' })).toBeVisible()
  await addProperty(page, 'Mansarda')
  await addProperty(page, 'Cantina')
  await addTenant(page, {
    name: 'Bruna',
    property: 'Mansarda',
    rent: '600',
    share: '50',
    more: { Inizio: '2030-03-01', 'Cauzione concordata': '1200' },
  })
  await addTenant(page, {
    name: 'Carlo',
    property: 'Mansarda',
    rent: '500',
    more: { Inizio: '2030-03-01' },
  })
  await addTenant(page, {
    name: 'Dora',
    property: 'Cantina',
    rent: '80',
    more: { Inizio: '2030-03-01', 'Fine, se già decisa': '2030-04-30' },
  })

  await section(page, 'Immobili')
  await row(page, 'Mansarda').click()
  await page.getByRole('link', { name: 'Aggiungi bolletta o spesa' }).click()
  await page.getByText('Gas', { exact: true }).click()
  await page.getByLabel('Importo totale').fill('90')
  await page.getByLabel('Periodo dal').fill('2030-03-01')
  await page.getByLabel('al', { exact: true }).fill('2030-03-31')
  await click(page, 'Aggiungi')

  await section(page, 'Home')
  const month = page.getByLabel('Questo mese')
  await expect(page.getByRole('heading', { name: 'Marzo 2030' })).toBeVisible()
  await expect(month).toContainText('Dovuto1.270,00')
  await expect(month).toContainText('Manca1.270,00')
  await expect(row(page, 'L’affitto sta per finire')).toContainText('Dora')

  // Bruna pays everything in cash, deposit included.
  await row(page, 'Cauzione da ricevere').click()
  await expect(page.getByLabel('Importo')).toHaveValue('1845')
  await page.getByLabel('Chi ha ricevuto').fill('Ada')
  await click(page, 'Registra')
  await expect(page.getByRole('heading', { name: 'Pagamento di 1.845,00' })).toBeVisible()

  // Carlo pays the bill only, by transfer.
  await section(page, 'Home')
  await row(page, 'Carlo').click()
  await page.getByText('Bonifico').click()
  await page.getByLabel('Importo').fill('45')
  await page.getByLabel(/^Affitto marzo/).fill('')
  await page.getByLabel(/^Gas/).fill('45')
  await click(page, 'Registra')
  await expect(page.getByRole('heading', { name: 'Pagamento di 45,00' })).toBeVisible()

  await section(page, 'Home')
  await expect(month).toContainText('Incassato690,00')
  await expect(month).toContainText('Manca580,00')
  await expect(row(page, 'Carlo')).toContainText('Scaduto dal 1 mar 2030')
  await expect(row(page, 'Bruna')).toHaveCount(0)

  await section(page, 'Incassi')
  const total = page.getByLabel('Totale', { exact: true })
  await expect(total).toContainText('Incassato690,00')
  await expect(total).toContainText('Contanti645,00')
  await expect(total).toContainText('Bonifici45,00')
  await expect(total).toContainText('Cauzioni ricevute, non comprese1.200,00')
  await expect(page.getByRole('row', { name: /Mansarda/ })).toContainText('690,00')
  await page.getByRole('link', { name: 'Marzo' }).click()
  await expect(row(page, 'Bruna')).toContainText('1.845,00')
  await expect(row(page, 'Carlo')).toContainText('45,00')
  await page.goBack()
  await page.getByRole('link', { name: '2029' }).click()
  await expect(total).toContainText('Incassato0,00')

  await section(page, 'Altro')
  await page.getByRole('link', { name: 'Cauzioni' }).click()
  await expect(total).toContainText('In custodia1.200,00')
  await expect(total).toContainText('Ada1.200,00')
  await section(page, 'Altro')
  await expect(page.getByLabel('Chi può ricevere i pagamenti')).toHaveValue('Ada')
  await page.getByLabel('Nome del proprietario').fill('Berta')
  await click(page, 'Salva')
  await saved(page)

  // The other person looks at the same figures, without being able to change them.
  const bob = await openApp(browser, google, 'Bob')
  await bob.clock.setFixedTime('2030-03-12T10:00:00')
  await click(bob, 'Apri un database esistente')
  await click(bob, 'Scegli da Drive')
  const readOnly = bob.getByRole('button', { name: 'Consulta senza modificare' })
  await expect(readOnly.or(badge(bob))).toBeVisible()
  if (await readOnly.isVisible()) await readOnly.click()
  await expect(bob.getByLabel('Questo mese')).toContainText('Manca580,00')
})

test('the next month starts by itself, and opening the app writes nothing', async ({ browser }) => {
  const { google, page } = await startApp(browser, '2030-03-10')
  await addProperty(page, 'Mansarda')
  await addTenant(page, { name: 'Bruna', property: 'Mansarda', rent: '600', more: { Inizio: '2030-03-01' } })
  await saved(page)
  await section(page, 'Altro')
  await click(page, 'Chiudi')
  const { revision } = google.file('affitti.db')

  await page.clock.setFixedTime('2030-03-25T10:00:00')
  await click(page, 'Apri il database')
  await section(page, 'Home')
  await expect(row(page, 'Bruna')).toContainText('1.200,00')
  await expect(page.getByLabel('Questo mese')).toContainText('Dovuto600,00')
  await page.clock.setFixedTime('2030-04-02T10:00:00')
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByRole('heading', { name: 'Aprile 2030' })).toBeVisible()
  await expect(page.getByLabel('Questo mese')).toContainText('Arretrati dei mesi precedenti: 600,00')
  expect(google.file('affitti.db').revision).toBe(revision)
})
