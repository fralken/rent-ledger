import { describe, expect, it } from 'vitest'
import { addTenancy, openTestDatabase, proposedParts } from '../db/testDatabase'
import { listCharges, tenancyBalance } from './allocations'
import { syncRent } from './charges'
import { depositHeld, recordPayment, removePayment, replacePayment, returnDeposit } from './payments'
import { depositMissing, proposePayment } from './proposal'

const setup = (values?: Parameters<typeof addTenancy>[1]) => {
  const db = openTestDatabase()
  const tenancyId = addTenancy(db, values)
  const pay = (amount: number) =>
    recordPayment(db, {
      date: '2030-01-02',
      amount,
      method: 'cash',
      parts: proposedParts(db, [tenancyId], amount),
    })
  return { db, tenancyId, pay }
}

describe('a payment proposal', () => {
  it('writes nothing', () => {
    const { db, tenancyId } = setup()
    const count = () => db.all('SELECT * FROM charge').length + db.all('SELECT * FROM audit_log').length
    const before = count()
    proposePayment(db, { tenancyIds: [tenancyId], amount: null, advance: { [tenancyId]: '2030-06-01' } })
    expect(count()).toBe(before)
  })

  it('covers three months in advance, less the credit already there', () => {
    const { db, tenancyId, pay } = setup()
    syncRent(db, tenancyId, '2030-01-01')
    pay(61000)
    const { amount, lines } = proposePayment(db, {
      tenancyIds: [tenancyId],
      amount: null,
      advance: { [tenancyId]: '2030-04-01' },
    })
    expect(amount).toBe(179000)
    expect(lines.map((line) => [line.key, line.due, line.part.amount])).toEqual([
      [`charge-${tenancyId}-2030-02-01`, 59000, 59000],
      [`charge-${tenancyId}-2030-03-01`, 60000, 60000],
      [`charge-${tenancyId}-2030-04-01`, 60000, 60000],
      [`credit-${tenancyId}`, null, 0],
    ])
    recordPayment(db, {
      date: '2030-01-20',
      amount,
      method: 'transfer',
      parts: lines.map(({ part }) => part).filter((part) => part.amount > 0),
    })
    expect(listCharges(db, { tenancyId }).map((c) => c.due)).toEqual([0, 0, 0, 0])
    expect(tenancyBalance(db, tenancyId).credit).toBe(0)
  })

  it('puts the deposit after the charges, and in the total only on request', () => {
    const { db, tenancyId } = setup({ agreed_deposit: 120000 })
    syncRent(db, tenancyId, '2030-01-01')
    const propose = (amount: number | null, withDeposit = false) =>
      proposePayment(db, { tenancyIds: [tenancyId], amount, withDeposit })
    expect(propose(null).amount).toBe(60000)
    expect(propose(null, true).amount).toBe(180000)
    expect(propose(200000).lines.map(({ part }) => [part.to, part.amount])).toEqual([
      ['rent', 60000],
      ['deposit', 120000],
      ['credit', 20000],
    ])
  })

  it('takes from the deposit no more than what is held', () => {
    const { db, tenancyId, pay } = setup({ agreed_deposit: 50000 })
    pay(50000)
    syncRent(db, tenancyId, '2030-01-01')
    const { amount, lines } = proposePayment(db, {
      tenancyIds: [tenancyId],
      amount: null,
      fromDeposit: true,
    })
    expect(amount).toBe(50000)
    expect(lines.map(({ part }) => [part.to, part.amount])).toEqual([
      ['rent', 50000],
      ['credit', 0],
    ])
  })

  it('shows what stays unpaid', () => {
    const { db, tenancyId } = setup()
    syncRent(db, tenancyId, '2030-02-01')
    const { lines } = proposePayment(db, { tenancyIds: [tenancyId], amount: 50000 })
    expect(lines.map(({ part }) => part.amount)).toEqual([50000, 0, 0])
  })
})

describe('months in a payment', () => {
  it('must be inside the tenancy', () => {
    const { db, tenancyId } = setup({ end_date: '2030-02-28' })
    const pay = () =>
      recordPayment(db, {
        date: '2030-01-02',
        amount: 100,
        method: 'cash',
        parts: [{ to: 'rent', month: '2030-03-01', tenancyId, amount: 100 }],
      })
    expect(pay).toThrow('month-not-charged')
    expect(listCharges(db)).toEqual([])
  })
})

describe('deleting a payment made in advance', () => {
  const inAdvance = () => {
    const { db, tenancyId, pay } = setup()
    syncRent(db, tenancyId, '2030-01-01')
    const advance = { [tenancyId]: '2030-04-01' }
    const { amount, lines } = proposePayment(db, { tenancyIds: [tenancyId], amount: null, advance })
    const parts = lines.map(({ part }) => part).filter((part) => part.amount > 0)
    const id = recordPayment(db, { date: '2030-01-02', amount, method: 'cash', parts })
    const months = () => listCharges(db, { tenancyId }).map((c) => c.period_from!.slice(5, 7))
    return { db, id, pay, months }
  }

  it('forgets the months charged for it', () => {
    const { db, id, months } = inAdvance()
    expect(months()).toEqual(['01', '02', '03', '04'])
    removePayment(db, id)
    expect(months()).toEqual(['01'])
  })

  it('keeps the months covered by another payment', () => {
    const { db, id, pay, months } = inAdvance()
    pay(70000)
    removePayment(db, id)
    expect(months()).toEqual(['01', '02'])
  })
})

describe('correcting a payment', () => {
  it('proposes as if it did not exist, then takes its place', () => {
    const { db, tenancyId, pay } = setup({ agreed_deposit: 120000 })
    syncRent(db, tenancyId, '2030-01-01')
    const wrong = pay(180000)
    expect(depositHeld(db, tenancyId)).toBe(120000)
    returnDeposit(db, { tenancyId, date: '2030-02-01', amount: 20000, holder: '', notes: '' })

    const correct = (amount: number) => {
      const { lines } = proposePayment(db, { tenancyIds: [tenancyId], amount, replacing: wrong })
      const parts = lines.map(({ part }) => part).filter((part) => part.amount > 0)
      return () =>
        replacePayment(db, wrong, { date: '2030-01-03', amount, method: 'transfer', parts })
    }
    expect(correct(70000)).toThrow('deposit-already-used')
    expect(db.row('payment', wrong).amount).toBe(180000)
    correct(170000)()
    expect(depositHeld(db, tenancyId)).toBe(90000)
    expect(depositMissing(db, tenancyId)).toBe(10000)
    expect(db.all('SELECT amount, method FROM payment')).toEqual([
      { amount: 170000, method: 'transfer' },
    ])
  })
})
