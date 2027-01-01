import { expect, type Browser, type Page } from '@playwright/test'
import initSqlJs from 'sql.js'
import { FakeGoogle } from './fakeGoogle'

const sqlJs = await initSqlJs()

export async function openApp(browser: Browser, google: FakeGoogle, name: string): Promise<Page> {
  const context = await browser.newContext()
  await google.signIn(context, name)
  const page = await context.newPage()
  await page.goto('./')
  return page
}

/** Ada with a new database, on a day that does not change. */
export async function startApp(browser: Browser, day: string) {
  const google = new FakeGoogle()
  const context = await browser.newContext()
  await google.signIn(context, 'Ada')
  const page = await context.newPage()
  await page.clock.setFixedTime(`${day}T10:00:00`)
  // A broken screen must fail the test, even if the app recovers.
  page.on('pageerror', (error) => {
    throw error
  })
  await page.goto('./')
  await click(page, 'Crea un nuovo database')
  await expect(page.getByRole('navigation', { name: 'Sezioni' })).toBeVisible()
  return { google, page }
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

interface Tenant {
  name: string
  property: string
  rent: string
  share?: string
  /** Fields by label, filled in as they are. */
  more?: Record<string, string>
  /** Options to press, by label. */
  choices?: string[]
}

export async function addTenant(page: Page, tenant: Tenant) {
  await section(page, 'Inquilini')
  await page.getByRole('link', { name: 'Nuovo inquilino' }).click()
  await page.getByLabel('Nome', { exact: true }).fill(tenant.name)
  await page.getByLabel('Immobile').selectOption(tenant.property)
  await page.getByLabel('Canone mensile').fill(tenant.rent)
  if (tenant.share) await page.getByLabel('Quota bollette (%)').fill(tenant.share)
  for (const choice of tenant.choices ?? []) await page.getByText(choice, { exact: true }).click()
  for (const [label, value] of Object.entries(tenant.more ?? {})) {
    await page.getByLabel(label, { exact: true }).fill(value)
  }
  await click(page, 'Aggiungi inquilino')
  await expect(page.getByRole('heading', { level: 1, name: tenant.name })).toBeVisible()
}

/** A line of a list, by its text. */
export const row = (page: Page, text: string | RegExp) =>
  page.getByRole('listitem').filter({ hasText: text })
