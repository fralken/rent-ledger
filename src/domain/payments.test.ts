import { describe, expect, it } from 'vitest'
import type { Database } from '../db/database'
import { addTenancy, openTestDatabase, proposedParts } from '../db/testDatabase'
import { listCharges, tenancyBalance } from './allocations'
import { addCharge, changeTerms, removeCharge, setChargeAmount, syncRent } from './charges'
import { depositHeld, recordPayment, removePayment } from './payments'

const dues = (db: Database, tenancyId: number) =>
  listCharges(db, { tenancyId }).map((charge) => charge.due)

const pay = (db: Database, tenancyIds: number[], amount: number, date = '2030-01-02') =>
  recordPayment(db, {
    date,
    amount,
    method: 'transfer',
    parts: proposedParts(db, tenancyIds, amount),
  })

describe('one payment', () => {
  it('covers several months and people', () => {
    const db = openTestDatabase()
    const parent = db.insert('person', { first_name: 'Parent' })
    const property_id = db.insert('property', { name: 'Shared flat' })
    const first = addTenancy(db, { property_id, payer_id: parent, rent: 50000 })
    const second = addTenancy(db, { property_id, payer_id: parent, rent: 40000 })
    for (const id of [first, second]) syncRent(db, id, '2030-03-01')

    recordPayment(db, {
      date: '2030-01-02',
      amount: 270000,
      method: 'transfer',
      payer_id: parent,
      receiver: 'Owner',
      account: 'Bank A',
      parts: proposedParts(db, [first, second], 270000),
    })
    expect([dues(db, first), dues(db, second)]).toEqual([[0, 0, 0], [0, 0, 0]])
    expect(db.all('SELECT count(*) AS n FROM payment')).toEqual([{ n: 1 }])
  })

  it('pays the oldest first and leaves the rest due', () => {
    const db = openTestDatabase()
    const first = addTenancy(db, { rent: 50000 })
    const second = addTenancy(db, { rent: 40000 })
    for (const id of [first, second]) syncRent(db, id, '2030-02-01')
    pay(db, [first, second], 100000)
    expect([dues(db, first), dues(db, second)]).toEqual([[0, 40000], [0, 40000]])
  })

  it('follows a split chosen by hand', () => {
    const db = openTestDatabase()
    const tenancyId = addTenancy(db)
    syncRent(db, tenancyId, '2030-02-01')
    const february = listCharges(db, { tenancyId })[1]!
    recordPayment(db, {
      date: '2030-02-01',
      amount: 60000,
      method: 'cash',
      parts: [{ to: 'charge', tenancyId, chargeId: february.id, amount: 60000 }],
    })
    expect(dues(db, tenancyId)).toEqual([60000, 0])
  })

  it('is refused, leaving nothing behind, when the parts are wrong', () => {
    const db = openTestDatabase()
    const tenancyId = addTenancy(db)
    const other = addTenancy(db)
    syncRent(db, tenancyId, '2030-01-01')
    const chargeId = listCharges(db, { tenancyId })[0]!.id
    const attempt = (amount: number, part: { tenancyId: number; amount: number }) => () =>
      recordPayment(db, {
        date: '2030-01-02',
        amount,
        method: 'cash',
        parts: [{ to: 'charge', chargeId, ...part }],
      })
    expect(attempt(50000, { tenancyId, amount: 60000 })).toThrow('split-does-not-match')
    expect(attempt(70000, { tenancyId, amount: 70000 })).toThrow('more-than-due')
    expect(attempt(60000, { tenancyId: other, amount: 60000 })).toThrow('wrong-tenancy')
    expect(attempt(0.5, { tenancyId, amount: 0.5 })).toThrow('invalid-amount')
    expect(db.all('SELECT * FROM payment')).toEqual([])
  })
})

describe('credit', () => {
  it('is carried forward to the next charge', () => {
    const db = openTestDatabase()
    const tenancyId = addTenancy(db)
    syncRent(db, tenancyId, '2030-01-01')
    pay(db, [tenancyId], 61000)
    expect(tenancyBalance(db, tenancyId)).toMatchObject({ due: 0, credit: 1000 })
    syncRent(db, tenancyId, '2030-02-01')
    expect(dues(db, tenancyId)).toEqual([0, 59000])
    expect(tenancyBalance(db, tenancyId).credit).toBe(0)
  })

  it('can come from a payment made before anything is due', () => {
    const db = openTestDatabase()
    const tenancyId = addTenancy(db)
    pay(db, [tenancyId], 150000)
    syncRent(db, tenancyId, '2030-03-01')
    expect(dues(db, tenancyId)).toEqual([0, 0, 30000])
  })
})

describe('a charge that gets smaller', () => {
  it('gives back the latest payment first', () => {
    const db = openTestDatabase()
    const tenancyId = addTenancy(db)
    syncRent(db, tenancyId, '2030-01-01')
    // Recorded out of order: the date counts, not the order of entry.
    const late = pay(db, [tenancyId], 30000, '2030-01-20')
    pay(db, [tenancyId], 30000, '2030-01-05')
    setChargeAmount(db, listCharges(db, { tenancyId })[0]!.id, 40000)
    expect(
      db.all('SELECT payment_id, amount FROM payment_allocation WHERE charge_id IS NULL'),
    ).toEqual([{ payment_id: late, amount: 20000 }])
  })
})

describe('deposit', () => {
  const withDeposit = () => {
    const db = openTestDatabase()
    const tenancyId = addTenancy(db)
    syncRent(db, tenancyId, '2030-01-01')
    const chargeId = listCharges(db, { tenancyId })[0]!.id
    const payment = recordPayment(db, {
      date: '2030-01-01',
      amount: 180000,
      method: 'transfer',
      receiver: 'Owner',
      parts: [
        { to: 'charge', tenancyId, chargeId, amount: 60000 },
        { to: 'deposit', tenancyId, amount: 120000 },
      ],
    })
    return { db, tenancyId, payment }
  }

  it('arrives with the first rent and is not credit', () => {
    const { db, tenancyId } = withDeposit()
    expect(depositHeld(db, tenancyId)).toBe(120000)
    expect(tenancyBalance(db, tenancyId)).toMatchObject({ due: 0, credit: 0 })
    expect(db.all('SELECT kind, holder FROM deposit_movement')).toEqual([
      { kind: 'received', holder: 'Owner' },
    ])
  })

  it('pays the rest of a month already paid in part, up to what is held', () => {
    const { db, tenancyId } = withDeposit()
    syncRent(db, tenancyId, '2030-04-01')
    pay(db, [tenancyId], 25000)
    const keep = (amount: number) =>
      recordPayment(db, {
        date: '2030-02-01',
        amount,
        method: 'deposit',
        parts: proposedParts(db, [tenancyId], amount),
      })
    keep(35000)
    expect(dues(db, tenancyId)).toEqual([0, 0, 60000, 60000])
    expect(depositHeld(db, tenancyId)).toBe(85000)
    expect(() => keep(85001)).toThrow('not-enough-deposit')
    expect(depositHeld(db, tenancyId)).toBe(85000)
  })

  it('cannot lose its payment once used', () => {
    const { db, tenancyId, payment } = withDeposit()
    db.insert('deposit_movement', {
      tenancy_id: tenancyId,
      date: '2030-02-01',
      kind: 'returned',
      amount: 120000,
    })
    expect(() => removePayment(db, payment)).toThrow('deposit-already-used')
    expect(dues(db, tenancyId)).toEqual([0])
  })
})

describe('removing a payment', () => {
  it('makes its charges due again, using credit from other payments', () => {
    const db = openTestDatabase()
    const tenancyId = addTenancy(db)
    syncRent(db, tenancyId, '2030-01-01')
    const mistake = pay(db, [tenancyId], 60000)
    pay(db, [tenancyId], 10000)
    removePayment(db, mistake)
    expect(dues(db, tenancyId)).toEqual([50000])
    expect(tenancyBalance(db, tenancyId).credit).toBe(0)
  })
})

describe('any sequence of operations', () => {
  // Small repeatable generator, so a failure can be reproduced from its seed.
  const generator = (seed: number) => () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }

  it('never loses or invents a cent', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const random = generator(seed)
      const upTo = (max: number) => Math.floor(random() * max)
      const db = openTestDatabase()
      const tenancies = [addTenancy(db), addTenancy(db, { pay_every_months: 2, rent: 45000 })]
      const payments: number[] = []

      for (let step = 0; step < 25; step++) {
        const tenancyId = tenancies[upTo(2)]!
        const month = `2030-${String(1 + upTo(12)).padStart(2, '0')}-01`
        const charge = listCharges(db, { tenancyId })[upTo(6)]
        const action = upTo(7)
        if (action === 0) syncRent(db, tenancyId, month)
        if (action === 1) changeTerms(db, tenancyId, month, { rent: upTo(80000) })
        if (action === 2 && charge) setChargeAmount(db, charge.id, upTo(80000))
        if (action === 3 && charge && charge.kind !== 'rent') removeCharge(db, charge.id)
        if (action === 4) {
          addCharge(db, { tenancy_id: tenancyId, kind: 'gas', due_date: month, amount: upTo(9000) })
        }
        if (action === 5) payments.push(pay(db, tenancies, 1 + upTo(200000), month))
        if (action === 6 && payments.length > 0) {
          removePayment(db, payments.splice(upTo(payments.length), 1)[0]!)
        }

        const received = db.first<{ n: number }>(
          'SELECT coalesce(sum(amount), 0) AS n FROM payment',
        )!.n
        const balances = tenancies.map((id) => tenancyBalance(db, id))
        const placed = balances.reduce((total, b) => total + b.paid + b.credit, 0)
        expect(placed, `seed ${seed}, step ${step}`).toBe(received)
        for (const charge of listCharges(db)) expect(charge.due).toBeGreaterThanOrEqual(0)
        for (const { due, credit } of balances) expect(Math.min(due, credit)).toBe(0)
      }
    }
  }, 30_000)
})
