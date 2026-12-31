import { expect, test } from '@playwright/test'

test('works with a folder on this computer', async ({ page }) => {
  // The browser's private folder stands in for the one the user would choose.
  await page.addInitScript(() => {
    window.showDirectoryPicker = () => navigator.storage.getDirectory()
  })
  await page.goto('./')
  await page.getByRole('button', { name: 'Usa una cartella' }).click()
  await page.getByLabel('Nuova nota').fill('Nota locale')
  await page.getByRole('button', { name: 'Aggiungi' }).click()
  await expect(page.getByRole('status')).toHaveText('Salvato')

  await page.reload()
  await page.getByRole('button', { name: 'Apri il database' }).click()
  await expect(page.getByText('Nota locale')).toBeVisible()
})
