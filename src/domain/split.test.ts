import { describe, expect, it } from 'vitest'
import { addTenancy, openTestDatabase } from '../db/testDatabase'
import { listCharges } from './allocations'
import { changeTerms } from './charges'
import { addSharedCharge, billShares, splitByShares } from './split'

describe('splitting by shares', () => {
  it('loses no cent with three shares of a third', () => {
    expect(splitByShares(10000, [3333, 3333, 3333])).toEqual({ parts: [3334, 3333, 3333], rest: 0 })
    expect(splitByShares(1, [3333, 3333, 3334])).toEqual({ parts: [0, 0, 1], rest: 0 })
  })

  it('leaves the rest to the owner when the shares do not reach 100%', () => {
    expect(splitByShares(10000, [5000, 2500])).toEqual({ parts: [5000, 2500], rest: 2500 })
    expect(splitByShares(10000, [])).toEqual({ parts: [], rest: 10000 })
    expect(splitByShares(10000, [0, 0])).toEqual({ parts: [0, 0], rest: 10000 })
  })

  it('never charges more than the bill', () => {
    expect(splitByShares(9000, [10000, 10000, 10000])).toEqual({ parts: [3000, 3000, 3000], rest: 0 })
  })

  it('always adds up', () => {
    for (let amount = 0; amount < 300; amount += 7) {
      for (const shares of [[3333, 3333, 3333], [1700, 2900], [1, 9999], [6000, 6000]]) {
        const { parts, rest } = splitByShares(amount, shares)
        expect(parts.reduce((a, b) => a + b, rest)).toBe(amount)
        expect(Math.min(rest, ...parts)).toBeGreaterThanOrEqual(0)
      }
    }
  })
})

describe('the bill of a property', () => {
  it('follows the days each tenant was there', () => {
    const db = openTestDatabase()
    const property_id = db.insert('property', { name: 'Shared flat' })
    const stays = addTenancy(db, { property_id })
    const leaves = addTenancy(db, { property_id, end_date: '2030-01-31' })
    const arrives = addTenancy(db, { property_id, start_date: '2030-02-01' })
    addTenancy(db, { property_id, start_date: '2030-06-01' })
    for (const id of [stays, leaves, arrives]) {
      changeTerms(db, id, '2030-01-01', { rent: 1, billShare: 5000 })
    }
    const shares = billShares(db, property_id, '2030-01-01', '2030-02-28')
    expect(shares.map((entry) => entry.tenancyId).sort()).toEqual([stays, leaves, arrives].sort())
    const { parts, rest } = splitByShares(
      5900,
      [stays, leaves, arrives].map((id) => shares.find((s) => s.tenancyId === id)!.share),
    )
    expect({ parts, rest }).toEqual({ parts: [2950, 1550, 1400], rest: 0 })
  })

  it('records the bill and what each one owes', () => {
    const db = openTestDatabase()
    const property_id = db.insert('property', { name: 'Shared flat' })
    const supplyId = db.insert('supply', { property_id, kind: 'both' })
    const [first, second] = [addTenancy(db, { property_id }), addTenancy(db, { property_id })]
    const bill = {
      propertyId: property_id,
      kind: 'gas' as const,
      amount: 5000,
      period_from: '2030-01-01',
      period_to: '2030-02-28',
      due_date: '2030-03-20',
      description: '',
      supplyId,
    }
    addSharedCharge(db, {
      ...bill,
      parts: [
        { tenancyId: first!, amount: 3000 },
        { tenancyId: second!, amount: 0 },
      ],
    })
    expect(db.all('SELECT amount, status, kind FROM bill')).toEqual([
      { amount: 5000, status: 'assigned', kind: 'gas' },
    ])
    expect(listCharges(db).map((c) => [c.tenancy_id, c.amount, c.bill_id])).toEqual([[first, 3000, 1]])
    const tooMuch = [{ tenancyId: first!, amount: 5001 }]
    expect(() => addSharedCharge(db, { ...bill, parts: tooMuch })).toThrow('split-does-not-match')
  })
})
