import type { IsoDate } from '../db/schema'

const time = new Intl.DateTimeFormat('it', { hour: '2-digit', minute: '2-digit' })
const dateTime = new Intl.DateTimeFormat('it', { dateStyle: 'short', timeStyle: 'short' })
// Dates without a time are read and written as UTC, so they never move by a day.
const day = new Intl.DateTimeFormat('it', { dateStyle: 'medium', timeZone: 'UTC' })
const shortDay = new Intl.DateTimeFormat('it', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const month = new Intl.DateTimeFormat('it', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const money = new Intl.NumberFormat('it', {
  style: 'currency',
  currency: 'EUR',
  useGrouping: 'always',
})

export const formatTime = (value: number) => time.format(value)
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso))
export const formatDate = (date: IsoDate) => day.format(new Date(date))
/** Without the year, when it is the same as the other date's. */
export const formatNearDate = (date: IsoDate, near: IsoDate) =>
  (date.slice(0, 4) === near.slice(0, 4) ? shortDay : day).format(new Date(date))
export const formatMonth = (date: IsoDate) => month.format(new Date(date))
export const formatMoney = (cents: number) => money.format(cents / 100)
export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
