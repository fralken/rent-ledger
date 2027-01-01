# Phase 4: the screens

After this phase the app is usable for real, with bills typed in by hand until phase 5.

## Navigation

- Five sections: Home, Immobili, Inquilini, Incassi, Altro. At the bottom on phones, on the left
  on computers. "Registra pagamento" is always visible. The phone's back button works.
- At the top: saved, not saved or read-only. In read-only mode, editing buttons are not shown.

## Screens

- **Home**: owed, received and missing for what is due this month; older debts apart. Then the
  to-do list: late tenants, deposits not received, tenancies ending within 60 days, deposits to
  return. Each row opens the payment already filled in.
- **Immobili**: list with current tenants and missing amount. Page: current and past tenants,
  supplies, waste tax, in the owner's summary, notes. Deleted only if empty, otherwise archived.
- **Add a bill or expense** (from the property): amount, period, due date. Split by the bill
  shares, each one editable. What is not assigned stays with the owner.
- **Inquilini**: list with search, current and past. Page: balance, charges, payments, deposit,
  contacts. Actions: change rent or share, correct an amount, end the tenancy.
- **New tenant**: one page in three parts (contacts, reminders, rent), with the payer if it is
  someone else. For who already lives there: first month to charge, opening debt or credit,
  deposit already received. At most 4 active per property.
- **Record payment**: payer, amount (proposed: all that is due), method, date, receiver, account.
  Below, the proposed split, editable, with "add a month in advance", deposit and credit.
  After saving, "undo".
- **Incassi**: total of the year, per month and per property, by payment date; cash and transfers
  apart. Deposits and money kept from deposits are shown separately. Figures open the payments.
- **Deposits** (from Altro and from the tenant): agreed, received, left, who holds it; total per
  holder. Button to record a return.
- **Altro**: deposits, download backup, restore the previous version, owner's name, lists of
  receivers and accounts, close.

## Decisions

- No new libraries: `#/...` addresses with a small router, native forms and dialogs, plain CSS.
- `src/app/AppDatabase.ts` joins `Session` and `Database`. Every operation is one transaction
  followed by a save. After a reload or a restore it opens the database again.
- On opening, `chargeRentDue` charges rent up to 10 days ahead, in memory only: opening the app
  writes nothing, and the charges are saved with the next change.
- `Database.preview()` always rolls back. It computes the proposal for months paid in advance
  without writing them. Parts for future months name the month; `recordPayment` creates the
  charges in the same transaction.
- The proposal covers what is due first, then the missing deposit. The rest is credit.
- Date, notes, receiver and account of a payment are edited in place. To change amount or split,
  the app opens the form filled in and replaces the old payment in one operation.
- Bill shares: if they add up to 100% within 0.10%, the whole amount is split and the leftover
  cents are spread. Otherwise the rest stays with the owner.
- Files `affitti.db` and `affitti.backup.db` in the folder `Affitti`, marked `format: sqlite` in
  Drive. Files without the mark are ignored.
- Amounts accept `600`, `600,50` and `1.200,50`. `src/ui/messages.ts` turns `RuleError` codes into
  Italian messages.

## Steps, one commit each

1. **Structure.** `src/app/`, `src/ui/`, and the browser tests moved to the real database.
   Verify: lock, conflict, no network and restore pass; trial files are ignored.
2. **Rules.** `src/domain/tenancies.ts`, `properties.ts`, `split.ts`, `overview.ts`, preview and
   months in advance. Verify with unit tests: fifth tenant refused, three shares of a third,
   opening balance, three months in advance with credit already there, end of tenancy.
3. **Properties and tenants.** `src/screens/properties/`, `src/screens/tenants/`. Verify in the
   browser: a property with supplies and two tenants, a rent change, a bill split.
4. **Record payment.** `src/screens/payments/`. Verify in the browser: one person pays for two,
   three months in advance, a month partly from the deposit, undo.
5. **Home, income, deposits, more.** Verify: totals match the payments entered in the test.
6. **A full month.** One test on Chrome, Firefox and phone; visual check at 360 px and on a
   computer, light and dark, and with the keyboard.

Each step ends with `npm run check` and `npm run test:e2e`.
