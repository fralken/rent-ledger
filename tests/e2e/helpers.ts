import { expect, type Browser, type Page } from '@playwright/test'
import initSqlJs from 'sql.js'
import type { FakeGoogle } from './fakeGoogle'

const sqlJs = await initSqlJs()

export async function openApp(browser: Browser, google: FakeGoogle, name: string): Promise<Page> {
  const context = await browser.newContext()
  await google.signIn(context, name)
  const page = await context.newPage()
  await page.goto('./')
  return page
}

export const click = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).click()

export const badge = (page: Page) => page.getByRole('status')
export const saved = (page: Page) => expect(badge(page)).toHaveText('Salvato')

export const section = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Sezioni' }).getByRole('link', { name }).click()

export async function addProperty(page: Page, name: string) {
  await section(page, 'Immobili')
  await page.getByRole('link', { name: 'Aggiungi immobile' }).click()
  await page.getByLabel('Nome').fill(name)
  await click(page, 'Aggiungi')
}

/** Rows of a database file, as another program would read them. */
export function query(content: Buffer, sql: string): unknown[][] {
  const db = new sqlJs.Database(content)
  try {
    return db.exec(sql)[0]?.values ?? []
  } finally {
    db.close()
  }
}
