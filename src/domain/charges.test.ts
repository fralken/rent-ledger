import { describe, expect, it } from 'vitest'
import { addTenancy, openTestDatabase, proposedParts } from '../db/testDatabase'
import { listCharges, tenancyBalance } from './allocations'
import { addCharge, changeTerms, removeCharge, setChargeAmount, syncRent } from './charges'
import { addMonths, lastDayOf, monthsBetween } from './dates'
import { recordPayment } from './payments'

const setup = (values?: Parameters<typeof addTenancy>[1]) => {
  const db = openTestDatabase()
  const tenancy = addTenancy(db, values)
  const charges = () => listCharges(db, { tenancyId: tenancy })
  const months = () => charges().map((c) => [c.period_from!.slice(0, 7), c.amount])
  const pay = (amount: number, date = '2030-01-02') =>
    recordPayment(db, { date, amount, method: 'cash', parts: proposedParts(db, [tenancy], amount) })
  return { db, tenancy, charges, months, pay }
}

describe('dates', () => {
  it('counts months across years and knows leap years', () => {
    expect(addMonths('2030-11-01', 3)).toBe('2031-02-01')
    expect(addMonths('2030-01-01', -1)).toBe('2029-12-01')
    expect(monthsBetween('2029-11-20', '2030-02-01')).toBe(3)
    expect([lastDayOf('2028-02-01'), lastDayOf('2030-12-01')]).toEqual(['2028-02-29', '2030-12-31'])
  })
})

describe('monthly rent', () => {
  it('charges each month once', () => {
    const { db, tenancy, months } = setup()
    syncRent(db, tenancy, '2030-02-10')
    syncRent(db, tenancy, '2030-03-01')
    syncRent(db, tenancy, '2030-01-01')
    expect(months()).toEqual([['2030-01', 60000], ['2030-02', 60000], ['2030-03', 60000]])
  })

  it('charges nothing before the first month', () => {
    const { db, tenancy, months } = setup({ rent_from: '2030-04-01' })
    syncRent(db, tenancy, '2030-03-31')
    expect(months()).toEqual([])
  })

  it('charges whole periods, due when the period starts', () => {
    const { db, tenancy, charges } = setup({
      rent_from: '2030-02-01',
      pay_every_months: 3,
      due_day: 5,
    })
    syncRent(db, tenancy, '2030-05-01')
    expect(charges().map((c) => [c.period_from, c.due_date])).toEqual([
      ['2030-02-01', '2030-02-05'],
      ['2030-03-01', '2030-02-05'],
      ['2030-04-01', '2030-02-05'],
      ['2030-05-01', '2030-05-05'],
      ['2030-06-01', '2030-05-05'],
      ['2030-07-01', '2030-05-05'],
    ])
  })

  it('stops at the end of the tenancy and keeps as credit what was paid beyond it', () => {
    const { db, tenancy, months, pay } = setup()
    syncRent(db, tenancy, '2030-03-01')
    pay(180000)
    db.update('tenancy', tenancy, { end_date: '2030-02-15' })
    syncRent(db, tenancy, '2030-06-01')
    expect(months()).toEqual([['2030-01', 60000], ['2030-02', 60000]])
    expect(tenancyBalance(db, tenancy)).toMatchObject({ due: 0, credit: 60000 })
  })
})

describe('rent change', () => {
  it('applies from its month and leaves the earlier ones', () => {
    const { db, tenancy, months } = setup()
    changeTerms(db, tenancy, '2030-03-01', { rent: 65000 })
    syncRent(db, tenancy, '2030-04-01')
    expect(months().map(([, amount]) => amount)).toEqual([60000, 60000, 65000, 65000])
  })

  it('corrects months already charged and paid', () => {
    const { db, tenancy, charges, pay } = setup()
    syncRent(db, tenancy, '2030-03-01')
    pay(180000)
    changeTerms(db, tenancy, '2030-02-01', { rent: 65000 })
    expect(charges().map((c) => c.due)).toEqual([0, 5000, 5000])
    changeTerms(db, tenancy, '2030-02-01', { rent: 55000 })
    expect(tenancyBalance(db, tenancy)).toMatchObject({ due: 0, credit: 10000 })
  })

  it('keeps the bill share unless a new one is given', () => {
    const { db, tenancy } = setup()
    changeTerms(db, tenancy, '2030-02-01', { rent: 60000, billShare: 3333 })
    changeTerms(db, tenancy, '2030-03-01', { rent: 65000 })
    expect(
      db.all('SELECT rent, bill_share FROM tenancy_terms ORDER BY valid_from'),
    ).toEqual([
      { rent: 60000, bill_share: 10000 },
      { rent: 60000, bill_share: 3333 },
      { rent: 65000, bill_share: 3333 },
    ])
  })

  it('must start on the first of a month', () => {
    const { db, tenancy } = setup()
    expect(() => changeTerms(db, tenancy, '2030-02-10', { rent: 1 })).toThrow('not-first-of-month')
  })
})

describe('typed amounts', () => {
  it('are not overwritten by a rent change', () => {
    const { db, tenancy, charges, months } = setup()
    syncRent(db, tenancy, '2030-02-01')
    setChargeAmount(db, charges()[0]!.id, 30000)
    changeTerms(db, tenancy, '2030-01-01', { rent: 70000 })
    expect(months()).toEqual([['2030-01', 30000], ['2030-02', 70000]])
  })

  it('replace an estimate, and the excess pays what is left', () => {
    const { db, tenancy, charges, pay } = setup()
    const gas = addCharge(db, {
      tenancy_id: tenancy,
      kind: 'gas',
      due_date: '2030-01-10',
      amount: 5000,
      estimated: 1,
    })
    pay(5000)
    const light = addCharge(db, {
      tenancy_id: tenancy,
      kind: 'electricity',
      due_date: '2030-01-20',
      amount: 4000,
    })
    setChargeAmount(db, gas, 3500)
    const byId = new Map(charges().map((c) => [c.id, c]))
    expect(byId.get(gas)).toMatchObject({ estimated: 0, amount: 3500, due: 0 })
    expect(byId.get(light)).toMatchObject({ paid: 1500, due: 2500 })
  })

  it('removing a paid charge gives the money back as credit', () => {
    const { db, tenancy, pay } = setup()
    const expense = addCharge(db, {
      tenancy_id: tenancy,
      kind: 'expense',
      due_date: '2030-01-10',
      amount: 5000,
    })
    pay(5000)
    removeCharge(db, expense)
    expect(tenancyBalance(db, tenancy)).toEqual({ charged: 0, paid: 0, due: 0, credit: 5000 })
  })
})
