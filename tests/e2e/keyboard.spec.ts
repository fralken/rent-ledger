import { expect, test } from '@playwright/test'
import { addProperty, addTenant, startApp } from './helpers'

test('a payment can be recorded with the keyboard alone', async ({ browser }) => {
  const { page } = await startApp(browser, '2030-02-10')
  await addProperty(page, 'Mansarda')
  await addTenant(page, { name: 'Bruna', property: 'Mansarda', rent: '600' })

  await page.getByRole('link', { name: 'Registra un suo pagamento' }).focus()
  await page.keyboard.press('Enter')
  const amount = page.getByLabel('Importo')
  await expect(amount).toHaveValue('600')
  // From the payer to the amount: a list, then one stop for the methods.
  await page.getByLabel('Chi paga').focus()
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Contanti')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByLabel('Bonifico')).toBeChecked()
  await page.keyboard.press('Tab')
  await expect(amount).toBeFocused()
  await page.keyboard.type('0')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(amount).toBeFocused()
  await amount.fill('600')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Pagamento di 600,00' })).toBeVisible()

  await page.getByRole('button', { name: 'Elimina' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Elimina' })).toBeFocused()
})
