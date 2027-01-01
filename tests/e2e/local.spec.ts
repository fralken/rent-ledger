import { expect, test } from '@playwright/test'
import { addProperty, click, saved, section } from './helpers'

test('works with a folder on this computer', async ({ page }) => {
  // The browser's private folder stands in for the one the user would choose.
  await page.addInitScript(() => {
    window.showDirectoryPicker = () => navigator.storage.getDirectory()
  })
  await page.goto('./')
  await click(page, 'Usa una cartella')
  await addProperty(page, 'Mansarda')
  await saved(page)

  await page.reload()
  await click(page, 'Apri il database')
  await section(page, 'Immobili')
  await expect(page.getByText('Mansarda')).toBeVisible()
})
