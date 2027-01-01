import { describe, expect, it } from 'vitest'
import { addTenancy, openTestDatabase, proposedParts } from '../db/testDatabase'
import { addCharge, syncRent } from './charges'
import {
  depositsByMonth,
  fullName,
  incomeByMonth,
  listDeposits,
  listPayments,
  listTenancies,
  listTodos,
  monthSummary,
} from './overview'
import { recordPayment } from './payments'
import { canRemoveProperty, normalizePdr, normalizePod, removeProperty } from './properties'
import { getSettings, saveSettings } from './settings'

const setup = () => {
  const db = openTestDatabase()
  const attic = db.insert('property', { name: 'Attic' })
  const loft = db.insert('property', { name: 'Loft' })
  const person = (first_name: string) => db.insert('person', { first_name })
  const ada = addTenancy(db, { property_id: attic, person_id: person('Ada'), agreed_deposit: 90000 })
  const bob = addTenancy(db, { property_id: loft, person_id: person('Bob'), rent: 50000 })
  for (const id of [ada, bob]) syncRent(db, id, '2030-02-01')
  const pay = (
    tenancyIds: number[],
    amount: number,
    date: string,
    method: 'cash' | 'transfer' | 'deposit' | 'adjustment' = 'cash',
  ) => recordPayment(db, { date, amount, method, receiver: 'Owner', parts: proposedParts(db, tenancyIds, amount) })
  return { db, attic, loft, ada, bob, pay }
}

describe('the month', () => {
  it('keeps older debts apart', () => {
    const { db, ada, bob, pay } = setup()
    pay([ada], 120000, '2030-02-01')
    pay([bob], 10000, '2030-02-01')
    expect(monthSummary(db, '2030-02-01')).toEqual({
      owed: 110000,
      received: 60000,
      missing: 50000,
      arrears: 40000,
    })
    expect(monthSummary(db, '2030-07-01')).toMatchObject({ owed: 0, missing: 0, arrears: 90000 })
  })
})

describe('the to-do list', () => {
  it('shows who has to pay, then deposits and endings', () => {
    const { db, ada, bob, pay } = setup()
    pay([ada], 60000, '2030-01-02')
    db.update('tenancy', bob, { end_date: '2030-03-31' })
    const todos = listTodos(db, '2030-02-01').map(({ tenancy, ...todo }) => [tenancy.name, todo])
    expect(todos).toEqual([
      ['Bob', { kind: 'unpaid', amount: 100000, overdue: 50000, since: '2030-01-01' }],
      ['Ada', { kind: 'unpaid', amount: 60000, overdue: 0, since: '2030-02-01' }],
      ['Ada', { kind: 'deposit-missing', amount: 90000 }],
      ['Bob', { kind: 'ending', date: '2030-03-31' }],
    ])
  })

  it('asks for the deposit back only when the tenancy is over', () => {
    const { db, ada, pay } = setup()
    pay([ada], 210000, '2030-01-02')
    db.update('tenancy', ada, { end_date: '2030-02-28' })
    const about = (today: string) =>
      listTodos(db, today).flatMap((todo) => (todo.tenancy.id === ada ? [todo.kind] : []))
    expect(about('2030-02-28')).toEqual(['ending'])
    expect(about('2030-03-01')).toEqual(['deposit-to-return'])
  })
})

describe('income', () => {
  it('counts the money received, without deposits and corrections', () => {
    const { db, attic, loft, ada, bob, pay } = setup()
    pay([ada], 210000, '2030-01-31') // 120000 rent and 90000 deposit
    pay([bob], 50000, '2030-02-10', 'transfer')
    pay([bob], 1000, '2030-02-11', 'adjustment')
    pay([bob], 99000, '2030-02-12') // 50000 in excess
    addCharge(db, { tenancy_id: ada, kind: 'gas', due_date: '2030-02-20', amount: 3000 })
    pay([ada], 3000, '2030-02-20', 'deposit')
    expect(incomeByMonth(db, 2030)).toEqual([
      { month: '2030-01-01', propertyId: attic, propertyName: 'Attic', cash: 120000, transfer: 0, kept: 0 },
      { month: '2030-02-01', propertyId: attic, propertyName: 'Attic', cash: 0, transfer: 0, kept: 3000 },
      { month: '2030-02-01', propertyId: loft, propertyName: 'Loft', cash: 99000, transfer: 50000, kept: 0 },
    ])
    expect(depositsByMonth(db, 2030)).toEqual([{ month: '2030-01-01', amount: 90000 }])
    expect(incomeByMonth(db, 2031)).toEqual([])
    expect(listDeposits(db, '2030-02-20')).toMatchObject([
      { received: 90000, kept: 3000, held: 87000, holder: 'Owner' },
    ])
  })

  it('finds the payments behind a figure', () => {
    const { db, loft, ada, bob, pay } = setup()
    const shared = pay([ada, bob], 110000, '2030-01-05')
    const later = pay([ada], 60000, '2030-02-05')
    const ids = (filter: Parameters<typeof listPayments>[1]) =>
      listPayments(db, filter).map(({ id }) => id)
    expect(ids({})).toEqual([later, shared])
    expect(ids({ year: 2030, month: '2030-01-01' })).toEqual([shared])
    expect(ids({ propertyId: loft })).toEqual([shared])
    expect(ids({ tenancyId: ada })).toEqual([later, shared])
    expect(ids({ year: 2029 })).toEqual([])
    expect(listPayments(db, { id: shared })[0]!.tenants).toEqual(['Ada', 'Bob'])
  })
})

describe('tenancies', () => {
  it('have a status that follows the day', () => {
    const { db, ada } = setup()
    db.update('tenancy', ada, { end_date: '2030-02-28' })
    const status = (today: string) => listTenancies(db, today, { id: ada })[0]!.status
    expect(['2029-12-31', '2030-01-01', '2030-02-28', '2030-03-01'].map(status)).toEqual([
      'future',
      'current',
      'current',
      'past',
    ])
  })

  it('show names and nicknames', () => {
    const name = { first_name: 'Ada', last_name: 'L.', nickname: '' }
    expect(fullName(name)).toBe('Ada L.')
    expect(fullName({ ...name, nickname: 'Ace' })).toBe('Ada L. (Ace)')
    expect(fullName({ first_name: '', last_name: '', nickname: 'Ace' })).toBe('Ace')
  })
})

describe('properties', () => {
  it('can be deleted only if nothing happened there', () => {
    const { db, attic } = setup()
    const empty = db.insert('property', { name: 'Empty' })
    db.insert('supply', { property_id: empty, kind: 'gas' })
    expect(canRemoveProperty(db, attic)).toBe(false)
    expect(() => removeProperty(db, attic)).toThrow('property-in-use')
    removeProperty(db, empty)
    expect(db.all('SELECT * FROM supply')).toEqual([])
  })

  it('accept meter codes as they are copied', () => {
    expect(normalizePod(' it999e 12345678 ')).toBe('IT999E12345678')
    const short = '9912345678901' // as a spreadsheet leaves it
    expect(normalizePdr(short)).toBe(`0${short}`)
    expect([normalizePod(''), normalizePdr('')]).toEqual(['', ''])
    expect(() => normalizePod('IT99')).toThrow('invalid-pod')
    expect(() => normalizePdr('123')).toThrow('invalid-pdr')
  })
})

describe('settings', () => {
  it('have defaults and remember changes', () => {
    const { db } = setup()
    expect(getSettings(db).receivers).toEqual([])
    saveSettings(db, { receivers: ['Ada'], ownerName: 'Owner' })
    saveSettings(db, { receivers: ['Ada', 'Bob'] })
    expect(getSettings(db)).toEqual({ ownerName: 'Owner', receivers: ['Ada', 'Bob'], accounts: [] })
  })
})
