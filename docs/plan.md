# Plan

One phase at a time, in order. A phase is done when its **Verify** line holds.
If a decision proves wrong or is missing, stop and go back to planning.

## Decisions

- TypeScript, React, Vite, PWA on GitHub Pages. `sql.js` for SQLite, `pdfjs-dist` for bills,
  `exceljs` for Excel, the browser's print for PDF. Vitest and Playwright for tests.
- No server, so nothing runs while the app is closed. Bill checks, reminders and late notices
  appear on the home screen the next time someone opens the app.
- **Files in Drive**: `affitti.db` and `affitti.backup.db`, updated in place and never recreated,
  because the `drive.file` scope is granted per file. The second user picks both once,
  on any device: access belongs to the account.
- **Lock**: user, start time and last activity in the database file's `appProperties`. It expires
  after 30 minutes without activity. The other user can open read-only or force the unlock.
- **Saving**: after each operation, compare `headRevisionId`. If it changed, do not write: reload.
  With no network, keep the change in IndexedDB and show "not saved". The short race between
  check and upload is accepted, because the two users do not work at the same time.
- **Backup**: before the first save of a session, copy the previous version to the backup file.
- **Gmail**: `gmail.readonly`, requested only when checking bills. The mailbox and the list of
  senders are settings, and the mailbox may differ from the Drive account.
- `PRAGMA user_version` holds the schema version. Migrations run in order when the file opens.
- Both users can edit everything. Every change records who made it and when.
- Properties are added in the app, never predefined.

## Data

- `property`: type (apartment, garage, other), waste tax, notes, `in_owner_summary`.
  Deleted only when empty, otherwise archived.
- `supply`: electricity, gas or both; supplier, customer number, POD, PDR (padded to 14 digits),
  valid from and to.
- `person`, `tenancy` (one person in one property, at most 4 active per property),
  `tenancy_terms` (rent and bill share over time), `contract` (deadlines).
- `charge`: what is owed. Rent, electricity, gas, waste tax or expense; certain or estimated.
  A tenant's share of a bill is a charge with `bill_id`: what is not charged stays with the owner.
- `payment`: cash, bank transfer, kept from deposit, or adjustment (no money moves: opening
  credit, discount, supplier refund); payer, receiver, account.
- `payment_allocation`: splits a payment over charges, months and people. Without a charge it is
  credit of that tenancy.
- `deposit_movement`: received, returned or kept, and who holds the money.
- `bill`, `meter_reading`, `owner_transfer`, `owner_expense`, `message_log`, `setting`.
- `audit_log`: written by `Database` on every change. Never write with plain SQL.

## Rules

- Rent charges are created by `syncRent`, one per month, up to the payment period that includes
  the given day. It can run at any time: it adds what is missing and corrects what changed.
- Rent changes start on the first of a month. The first and last month are charged in full: the
  user types a part month in, and the app never overwrites a typed amount.
- A payment period is due on its first month, on the tenancy's due day. Periods are counted from
  `rent_from`, the first month the app charges, which may be later than the start of the tenancy.
- Credit always pays the oldest unpaid charge of the same tenancy. When a charge gets smaller,
  the excess of the latest payment goes back to credit.
- The parts of a payment, deposit included, always add up to its amount.
- Months paid in advance are charged when the payment is recorded. Deleting it removes them,
  unless another payment covers them.
- `chargeRentDue` runs on opening and after every change, so charges always match the day.
- A bill is split by each tenant's share and by the days spent in the property during its period.
- Broken rules throw `RuleError`: the screens pick the message from its code.

## Phases

1. **Skeleton.** Project, private data check, CI, documentation.
   Verify: `npm run check` and `npm run test:e2e` pass, the hook blocks a PDF, the page is online.
2. **Google Drive.** `src/storage/StorageAdapter.ts`, `googleDrive.ts`, `localFile.ts`, `lock.ts`,
   and a temporary screen to try them. Pass the `VITE_GOOGLE_*` variables to the CI build.
   The rules on locking, saving and backup are in `session.ts`, the same for every adapter.
   Verify with two real accounts, on computer and phone: create, share, open, lock, force unlock,
   conflict, restore. Check how often Google asks to sign in again. If this fails, replan.
3. **Database and rules.** `src/db/database.ts`, `migrations.ts`, `schema.ts`,
   `src/domain/charges.ts`, `payments.ts`, `allocations.ts`. Verify with unit tests: one payment
   over several months and people, credit carried forward, rent change.
4. **Main screens.** `src/screens/`: home, properties, tenants, record payment, income, deposits.
   Details in [phase-4.md](phase-4.md).
   Check here that a property has at most 4 active tenancies: the database does not.
   Verify: a full month entered from computer and phone.
5. **Bills.** `src/bills/extract.ts`, `rules.ts`, `match.ts`, `split.ts`, `src/mail/gmail.ts`.
   Match by POD, PDR or customer number anywhere in the text. Extraction rules are editable.
   E-mail with a PDF: download and read it. E-mail with only a link: show "bill to download" with
   the link, and the user drops the PDF in the app. Doubtful bills are completed by hand next to
   the PDF. Direct debit bills are "to be reimbursed". Warn about missing bills and about daily
   consumption 40% above average (editable).
   Verify: the sample bills kept outside the repository give the right amount, period and property.
6. **Reminders.** `src/reminders/`: 7 days before month end check bills, 5 days before reminders
   are ready, late notices after 7 days (editable), summary at month end. Periods of 1, 2 or 3
   months. Renewal question in early May, waste tax every 6 months. Buttons to copy, open
   WhatsApp, open e-mail and mark as sent. Verify with simulated dates.
7. **Settlement.** `src/domain/settlement.ts`: final readings at the last bill's rates, or the
   average of the last 6 months without readings. Free expense lines. Certain and estimated
   amounts apart. Verify against a past settlement kept outside the repository.
8. **Summaries.** `src/export/`: monthly summary for the owner (property, cash, transfer, name,
   notes, totals), history per property, full export, in Excel and PDF. Verify against a past
   monthly summary kept outside the repository.
9. **Extras and trial.** Receipts, yearly rent indexation with the index typed in, contract
   deadlines. Verify: one month of real use next to the current spreadsheet.

## Not in the first version

Import of past years, Dropbox and OneDrive, meter photos, sending messages automatically.
