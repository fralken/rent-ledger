import { expect, test, type Page } from '@playwright/test'
import { addProperty, addTenant, click, query, row, saved, section, startApp } from './helpers'

const openForm = (page: Page) => page.getByRole('link', { name: 'Registra pagamento' }).click()
const line = (page: Page, label: string) => page.getByLabel(label, { exact: true })
const balance = (page: Page) => page.getByLabel('Saldo')

test('one person pays for two, then corrects the split', async ({ browser }) => {
  const { google, page } = await startApp(browser, '2030-02-10')
  await addProperty(page, 'Mansarda')
  await addTenant(page, { name: 'Bruna', property: 'Mansarda', rent: '600', share: '50' })
  await section(page, 'Inquilini')
  await page.getByRole('link', { name: 'Nuovo inquilino' }).click()
  await page.getByLabel('Nome', { exact: true }).fill('Carlo')
  await page.getByLabel('Canone mensile').fill('400')
  await page.getByText('Un’altra persona').click()
  await click(page, 'Aggiungi inquilino')
  // The payer is required: nothing is saved until it is chosen.
  await expect(page.getByRole('alert')).toContainText('Scrivi almeno un nome')
  await page.getByLabel('Chi è').selectOption('Bruna')
  await click(page, 'Aggiungi inquilino')
  await expect(page.getByText('Paga Bruna.')).toBeVisible()

  await openForm(page)
  await page.getByLabel('Chi paga').selectOption('Bruna')
  await expect(page.getByLabel('Importo')).toHaveValue('1000')
  await expect(line(page, 'Affitto febbraio 2030, Bruna')).toHaveValue('600')
  await expect(line(page, 'Affitto febbraio 2030, Carlo')).toHaveValue('400')
  await page.getByLabel('Importo').fill('1.010')
  await expect(page.getByRole('paragraph').filter({ hasText: 'Resta a credito' })).toContainText('10,00')
  await page.getByLabel('Chi ha ricevuto').fill('Ada')
  await click(page, 'Registra')
  await expect(page.getByRole('heading', { name: 'Pagamento di 1.010,00' })).toBeVisible()
  await expect(row(page, 'Credito')).toContainText('10,00')
  await expect(page.getByText('Registrato da Ada')).toBeVisible()

  await page.getByRole('link', { name: 'Correggi importo o divisione' }).click()
  await expect(line(page, 'Affitto febbraio 2030, Carlo')).toHaveValue('400')
  await page.getByLabel('Importo').fill('700')
  await line(page, 'Affitto febbraio 2030, Bruna').fill('300')
  await line(page, 'Affitto febbraio 2030, Carlo').fill('401')
  await click(page, 'Salva la correzione')
  await expect(page.getByRole('alert')).toContainText('il massimo è 400,00')
  await line(page, 'Affitto febbraio 2030, Carlo').fill('400')
  await click(page, 'Salva la correzione')
  await expect(page.getByRole('heading', { name: 'Pagamento di 700,00' })).toBeVisible()

  await section(page, 'Inquilini')
  await expect(row(page, 'Bruna')).toContainText('Mancano 300,00')
  await expect(row(page, 'Carlo')).toContainText('In regola')
  await saved(page)
  expect(query(google.file('affitti.db').content, 'SELECT amount, receiver FROM payment')).toEqual([
    [70000, 'Ada'],
  ])
})

test('three months in advance, and undo', async ({ browser }) => {
  const { page } = await startApp(browser, '2030-02-10')
  await addProperty(page, 'Mansarda')
  await addTenant(page, { name: 'Bruna', property: 'Mansarda', rent: '600' })
  await page.getByRole('link', { name: 'Registra un suo pagamento' }).click()
  await page.getByText('Bonifico').click()
  await click(page, 'Aggiungi un mese in anticipo')
  await click(page, 'Aggiungi un mese in anticipo')
  await expect(page.getByLabel('Importo')).toHaveValue('1800')
  await expect(line(page, 'Affitto aprile 2030')).toHaveValue('600')
  await page.getByLabel('Su quale conto').fill('Conto comune')
  await click(page, 'Registra')
  await expect(row(page, 'Affitto aprile 2030')).toContainText('600,00')

  await page.getByRole('link', { name: 'Correggi importo o divisione' }).click()
  await expect(line(page, 'Affitto aprile 2030')).toHaveValue('600')
  await page.goBack()

  await click(page, 'Annulla')
  await expect(balance(page)).toContainText('Da pagare600,00')
  await expect(page.getByText('Nessun pagamento.')).toBeVisible()
  await expect(row(page, 'Affitto marzo 2030')).toHaveCount(0)
})

test('the deposit comes with the first rent and later covers part of a month', async ({ browser }) => {
  const { page } = await startApp(browser, '2030-02-10')
  await addProperty(page, 'Mansarda')
  await addTenant(page, {
    name: 'Bruna',
    property: 'Mansarda',
    rent: '600',
    more: { 'Cauzione concordata': '500' },
  })
  await page.getByRole('link', { name: 'Registra un suo pagamento' }).click()
  await page.getByLabel('Importo').fill('800')
  await expect(line(page, 'Affitto febbraio 2030')).toHaveValue('600')
  await expect(line(page, 'Cauzione')).toHaveValue('200')
  await line(page, 'Affitto febbraio 2030').fill('300')
  await line(page, 'Cauzione').fill('500')
  await page.getByLabel('Chi ha ricevuto').fill('Ada')
  await click(page, 'Registra')
  await page.getByRole('link', { name: /Affitto febbraio 2030/ }).click()
  await expect(balance(page)).toContainText('300,00')
  await expect(page.getByLabel('Cauzione', { exact: true })).toContainText('La tieneAda')

  await page.getByRole('link', { name: 'Registra un suo pagamento' }).click()
  await page.getByText('Da cauzione').click()
  await expect(page.getByLabel('Importo')).toHaveValue('300')
  await page.getByLabel('Importo').fill('501')
  await click(page, 'Registra')
  await expect(page.getByRole('alert')).toContainText('La cauzione rimasta non basta')
  await page.getByLabel('Importo').fill('300')
  await click(page, 'Registra')
  await page.getByRole('link', { name: /Affitto febbraio 2030/ }).click()
  await expect(balance(page)).toContainText('0,00')
  await expect(page.getByLabel('Cauzione', { exact: true })).toContainText('200,00')

  await click(page, 'Restituisci')
  await click(page, 'Registra')
  await expect(page.getByLabel('Cauzione', { exact: true })).toContainText('Restituita200,00')
})
