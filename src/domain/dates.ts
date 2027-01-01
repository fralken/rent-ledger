// Calendar arithmetic on ISO text, so time zones never matter.
import type { IsoDate, IsoMonth } from '../db/schema'

const pad = (value: number, length = 2) => String(value).padStart(length, '0')

const monthIndex = (date: IsoDate) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1

export const monthOf = (date: IsoDate): IsoMonth => `${date.slice(0, 7)}-01`

export function addMonths(month: IsoMonth, count: number): IsoMonth {
  const index = monthIndex(month) + count
  return `${pad(Math.floor(index / 12), 4)}-${pad((index % 12) + 1)}-01`
}

/** How many months from the first to the second: 0 within the same month. */
export const monthsBetween = (from: IsoDate, to: IsoDate) => monthIndex(to) - monthIndex(from)

export function lastDayOf(month: IsoMonth): IsoDate {
  const days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0))
  return `${month.slice(0, 8)}${pad(days.getUTCDate())}`
}

export function addDays(date: IsoDate, count: number): IsoDate {
  const day = new Date(`${date}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() + count)
  return day.toISOString().slice(0, 10)
}

/** Today where the user is. */
export function today(now = new Date()): IsoDate {
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}
