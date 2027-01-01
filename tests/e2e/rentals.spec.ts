import { expect, test } from '@playwright/test'
import { addProperty, addTenant, click, query, row, saved, section, startApp } from './helpers'

test('a property with supplies, two tenants, a rent change and a split bill', async ({ browser }) => {
  const { google, page } = await startApp(browser, '2030-02-10')
  await addProperty(page, 'Mansarda')
  await expect(page.getByRole('heading', { level: 1, name: 'Mansarda' })).toBeVisible()

  await page.getByRole('link', { name: 'Aggiungi fornitura' }).click()
  await page.getByLabel('Fornitore').fill('Luce Spa')
  await page.getByLabel('POD').fill('sbagliato')
  await click(page, 'Salva')
  await expect(page.getByRole('alert')).toContainText('Il POD non è valido')
  await page.getByLabel('POD').fill('it999e 12345678')
  await click(page, 'Salva')
  await expect(row(page, 'POD IT999E12345678')).toBeVisible()

  await addTenant(page, { name: 'Bruna', property: 'Mansarda', rent: '600', share: '50' })
  await expect(page.getByLabel('Saldo')).toContainText('600,00')
  await expect(row(page, 'Affitto febbraio 2030')).toContainText('In ritardo')
  // The second one is offered what is left of the bills.
  await addTenant(page, { name: 'Carlo', property: 'Mansarda', rent: '550,50' })
  await expect(page.getByLabel('Affitto', { exact: true })).toContainText('50%')

  await click(page, 'Cambia canone o quota')
  await page.getByLabel('A partire da').selectOption('Febbraio 2030')
  await page.getByLabel('Canone mensile').fill('500')
  await click(page, 'Salva')
  await expect(page.getByLabel('Saldo')).toContainText('500,00')

  await page.getByRole('link', { name: 'Mansarda' }).click()
  await page.getByRole('link', { name: 'Aggiungi bolletta o spesa' }).click()
  await page.getByLabel('Importo totale').fill('100,01')
  await page.getByLabel('Periodo dal').fill('2030-02-10')
  await page.getByLabel('al', { exact: true }).fill('2030-02-28')
  await expect(page.getByLabel('Bruna (50%)')).toHaveValue('50,01')
  await expect(page.getByLabel('Carlo (50%)')).toHaveValue('50')
  await page.getByLabel('Bruna (50%)').fill('40')
  await expect(page.getByText('A carico del proprietario: 10,01')).toBeVisible()
  await click(page, 'Aggiungi')
  await expect(row(page, 'Bruna')).toContainText('640,00')
  await expect(row(page, 'Carlo')).toContainText('550,00')

  await saved(page)
  const content = google.file('affitti.db').content
  expect(query(content, 'SELECT kind, amount, supply_id, status FROM bill')).toEqual([
    ['electricity', 10001, 1, 'assigned'],
  ])
})

test('someone who already lives there, paid for by a parent', async ({ browser }) => {
  const { page } = await startApp(browser, '2030-02-10')
  await addProperty(page, 'Mansarda')
  await section(page, 'Inquilini')
  await page.getByRole('link', { name: 'Nuovo inquilino' }).click()
  await page.getByLabel('Nome', { exact: true }).fill('Dora')
  await page.getByLabel('Inizio', { exact: true }).fill('2028-09-15')
  await page.getByLabel('Canone mensile').fill('700')
  await page.getByText('Un’altra persona').click()
  await page.getByRole('group', { name: 'Persona che paga' }).getByLabel('Nome', { exact: true }).fill('Zia')
  await page.getByLabel('Primo mese da contare').selectOption('Gennaio 2030')
  await page.getByLabel('Aveva pagato in più').fill('15')
  await page.getByText('La cauzione è già stata versata').click()
  await page.getByLabel('Cauzione già versata').fill('1.400')
  await page.getByLabel('Chi la tiene').fill('Ada')
  await click(page, 'Aggiungi inquilino')

  await expect(page.getByText('Paga Zia.')).toBeVisible()
  await expect(page.getByLabel('Saldo')).toContainText('1.385,00')
  await expect(page.getByLabel('Cauzione', { exact: true })).toContainText('1.400,00')

  // A half month agreed in person, then the tenancy ends.
  await row(page, 'Affitto febbraio 2030').getByRole('button').click()
  await page.getByLabel('Importo').fill('350')
  await click(page, 'Salva')
  await expect(page.getByLabel('Saldo')).toContainText('1.035,00')
  await click(page, 'Segna la fine dell’affitto')
  await page.getByLabel('Ultimo giorno').fill('2030-01-31')
  await click(page, 'Salva')
  await expect(page.getByText('Terminato')).toBeVisible()
  await expect(page.getByLabel('Saldo')).toContainText('685,00')

  await section(page, 'Inquilini')
  await expect(page.getByText('Passati (1)')).toBeVisible()
  await page.getByLabel('Cerca').fill('zìa')
  await expect(row(page, 'Dora')).toBeVisible()
})
