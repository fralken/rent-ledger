import { describe, expect, it } from 'vitest'
import type { Database } from '../db/database'
import { openTestDatabase } from '../db/testDatabase'
import { listCharges, tenancyBalance } from './allocations'
import { depositHeld, recordPayment } from './payments'
import { createTenancy, removeTenancy, updateTenancy, type NewTenancy } from './tenancies'
import { chargeRentDue } from './upkeep'

const TODAY = '2030-03-15'

const setup = () => {
  const db = openTestDatabase()
  const propertyId = db.insert('property', { name: 'Attic' })
  const add = (values: Partial<NewTenancy> = {}) =>
    createTenancy(
      db,
      {
        propertyId,
        person: { first_name: 'Tenant' },
        payer: null,
        start_date: '2030-03-01',
        end_date: null,
        rent_from: '2030-03-01',
        pay_every_months: 1,
        due_day: 1,
        rent: 60000,
        billShare: 10000,
        agreed_deposit: 0,
        notes: '',
        ...values,
      },
      TODAY,
    )
  return { db, add }
}

const months = (db: Database, tenancyId: number) =>
  listCharges(db, { tenancyId }).map((charge) => charge.period_from?.slice(0, 7))

describe('a new tenancy', () => {
  it('is charged right away', () => {
    const { db, add } = setup()
    expect(months(db, add())).toEqual(['2030-03'])
  })

  it('can start from what was owed before the app', () => {
    const { db, add } = setup()
    const opening = { debt: 5000, credit: 0, description: 'Before' }
    const id = add({ start_date: '2028-01-10', opening, depositHeld: { amount: 90000, holder: 'Owner' } })
    expect(listCharges(db, { tenancyId: id }).map((c) => [c.kind, c.due])).toEqual([
      ['rent', 60000],
      ['expense', 5000],
    ])
    expect(depositHeld(db, id)).toBe(90000)
  })

  it('can start from a credit, used for the first rent and not counted as money received', () => {
    const { db, add } = setup()
    const id = add({ opening: { debt: 0, credit: 2000, description: 'Before' } })
    expect(tenancyBalance(db, id)).toMatchObject({ due: 58000, credit: 0 })
  })

  it('can have a payer who is someone else, unless it is the same person', () => {
    const { db, add } = setup()
    const parent = db.insert('person', { first_name: 'Parent' })
    expect(db.row('tenancy', add({ payer: parent })).payer_id).toBe(parent)
    expect(db.row('tenancy', add({ person: parent, payer: parent })).payer_id).toBeNull()
  })
})

describe('room in a property', () => {
  it('is for 4 tenants at a time', () => {
    const { db, add } = setup()
    for (let i = 0; i < 4; i++) add({ end_date: '2030-08-31' })
    expect(() => add()).toThrow('too-many-tenants')
    expect(() => add({ start_date: '2030-01-01' })).toThrow('too-many-tenants')
    expect(db.all('SELECT * FROM person')).toHaveLength(4)
    add({ start_date: '2030-09-01', rent_from: '2030-09-01' })
    add({ start_date: '2029-01-01', end_date: '2030-02-28' })
  })

  it('counts who is there together, not who follows one another', () => {
    const { add } = setup()
    for (let i = 0; i < 3; i++) add()
    add({ start_date: '2029-01-01', end_date: '2029-06-30' })
    add({ start_date: '2029-07-01', end_date: '2029-12-31' })
    expect(() => add({ start_date: '2029-01-01' })).not.toThrow()
  })

  it('is checked again when an end date is moved', () => {
    const { db, add } = setup()
    const first = add({ end_date: '2030-08-31' })
    for (let i = 0; i < 3; i++) add()
    add({ start_date: '2030-09-01', rent_from: '2030-09-01' })
    expect(() => updateTenancy(db, first, { end_date: null }, TODAY)).toThrow('too-many-tenants')
    expect(db.row('tenancy', first).end_date).toBe('2030-08-31')
  })

  it('refuses the same person twice and an end before the start', () => {
    const { db, add } = setup()
    const person = db.insert('person', { first_name: 'Twice' })
    add({ person, end_date: '2030-08-31' })
    expect(() => add({ person })).toThrow('already-tenant')
    add({ person, start_date: '2030-09-01' })
    expect(() => add({ end_date: '2030-02-01' })).toThrow('end-before-start')
  })
})

describe('the end of a tenancy', () => {
  it('removes the rent after it and keeps the money as credit', () => {
    const { db, add } = setup()
    const tenancyId = add()
    recordPayment(db, {
      date: TODAY,
      amount: 180000,
      method: 'cash',
      parts: ['2030-03-01', '2030-04-01', '2030-05-01'].map((month) => ({
        to: 'rent',
        month,
        tenancyId,
        amount: 60000,
      })),
    })
    updateTenancy(db, tenancyId, { end_date: '2030-04-10' }, TODAY)
    expect(months(db, tenancyId)).toEqual(['2030-03', '2030-04'])
    expect(tenancyBalance(db, tenancyId)).toMatchObject({ due: 0, credit: 60000 })
  })

  it('still charges the last months if the app stayed closed meanwhile', () => {
    const { db, add } = setup()
    const id = add({ end_date: '2030-05-31' })
    chargeRentDue(db, '2030-09-01')
    expect(months(db, id)).toEqual(['2030-03', '2030-04', '2030-05'])
  })
})

describe('a tenancy entered by mistake', () => {
  it('can be deleted until money moves', () => {
    const { db, add } = setup()
    const wrong = add()
    removeTenancy(db, wrong)
    expect(db.all('SELECT * FROM charge')).toEqual([])
    const paid = add({ depositHeld: { amount: 100, holder: '' } })
    expect(() => removeTenancy(db, paid)).toThrow('tenancy-in-use')
  })
})
