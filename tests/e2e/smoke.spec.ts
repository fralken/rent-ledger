import { expect, test } from '@playwright/test'

test('opens without errors and can be installed', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))

  await page.goto('./')
  await expect(page.getByRole('heading', { name: 'Affitti' })).toBeVisible()

  const manifestUrl = await page.locator('link[rel=manifest]').getAttribute('href')
  const manifest = await page.request.get(manifestUrl!)
  expect((await manifest.json()).name).toBe('Affitti')
  expect(errors).toEqual([])
})
