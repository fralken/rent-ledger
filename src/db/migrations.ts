// Each entry takes the database from version N to N+1 (PRAGMA user_version).
// Never edit an entry that has reached real data: add a new one.
//
// Money is integer cents. Dates are YYYY-MM-DD text. Months are the first day of the month.

const date = (column: string) => `${column} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`
const month = (column: string) => `${column} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-01'`

export const migrations: readonly string[] = [
  `
  CREATE TABLE property (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE CHECK (name <> ''),
    type TEXT NOT NULL DEFAULT 'apartment' CHECK (type IN ('apartment', 'garage', 'other')),
    waste_tax INTEGER NOT NULL DEFAULT 0 CHECK (waste_tax IN (0, 1)),
    in_owner_summary INTEGER NOT NULL DEFAULT 0 CHECK (in_owner_summary IN (0, 1)),
    archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
    notes TEXT NOT NULL DEFAULT ''
  ) STRICT;

  CREATE TABLE supply (
    id INTEGER PRIMARY KEY,
    property_id INTEGER NOT NULL REFERENCES property,
    kind TEXT NOT NULL CHECK (kind IN ('electricity', 'gas', 'both')),
    supplier TEXT NOT NULL DEFAULT '',
    customer_number TEXT NOT NULL DEFAULT '',
    pod TEXT NOT NULL DEFAULT '',
    pdr TEXT NOT NULL DEFAULT '' CHECK (pdr = '' OR length(pdr) = 14),
    meter_number TEXT NOT NULL DEFAULT '',
    direct_debit INTEGER NOT NULL DEFAULT 0 CHECK (direct_debit IN (0, 1)),
    valid_from TEXT CHECK (${date('valid_from')}),
    valid_to TEXT CHECK (${date('valid_to')}),
    notes TEXT NOT NULL DEFAULT ''
  ) STRICT;

  -- Tenants, and people who pay for a tenant.
  CREATE TABLE person (
    id INTEGER PRIMARY KEY,
    first_name TEXT NOT NULL DEFAULT '',
    last_name TEXT NOT NULL DEFAULT '',
    nickname TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    language TEXT NOT NULL DEFAULT 'it' CHECK (language IN ('it', 'en')),
    channel TEXT NOT NULL DEFAULT 'whatsapp' CHECK (channel IN ('whatsapp', 'email')),
    notes TEXT NOT NULL DEFAULT '',
    CHECK (first_name <> '' OR last_name <> '' OR nickname <> '')
  ) STRICT;

  -- Shared by the tenants who signed it.
  CREATE TABLE contract (
    id INTEGER PRIMARY KEY,
    property_id INTEGER NOT NULL REFERENCES property,
    start_date TEXT NOT NULL CHECK (${date('start_date')}),
    end_date TEXT CHECK (${date('end_date')}),
    notice_months INTEGER NOT NULL DEFAULT 6 CHECK (notice_months >= 0),
    notes TEXT NOT NULL DEFAULT ''
  ) STRICT;

  -- One person in one property.
  CREATE TABLE tenancy (
    id INTEGER PRIMARY KEY,
    property_id INTEGER NOT NULL REFERENCES property,
    person_id INTEGER NOT NULL REFERENCES person,
    payer_id INTEGER REFERENCES person,
    contract_id INTEGER REFERENCES contract,
    start_date TEXT NOT NULL CHECK (${date('start_date')}),
    end_date TEXT CHECK (${date('end_date')}),
    -- First month the app charges. Later than start_date for tenants already there
    -- when the app is first used.
    rent_from TEXT NOT NULL CHECK (${month('rent_from')}),
    pay_every_months INTEGER NOT NULL DEFAULT 1 CHECK (pay_every_months IN (1, 2, 3)),
    due_day INTEGER NOT NULL DEFAULT 1 CHECK (due_day BETWEEN 1 AND 28),
    agreed_deposit INTEGER NOT NULL DEFAULT 0 CHECK (agreed_deposit >= 0),
    notes TEXT NOT NULL DEFAULT '',
    CHECK (end_date IS NULL OR end_date >= start_date)
  ) STRICT;

  -- Rent and share of the bills, from a month on.
  CREATE TABLE tenancy_terms (
    id INTEGER PRIMARY KEY,
    tenancy_id INTEGER NOT NULL REFERENCES tenancy,
    valid_from TEXT NOT NULL CHECK (${month('valid_from')}),
    rent INTEGER NOT NULL CHECK (rent >= 0),
    -- Hundredths of a percent: 3333 is 33.33%.
    bill_share INTEGER NOT NULL CHECK (bill_share BETWEEN 0 AND 10000),
    UNIQUE (tenancy_id, valid_from)
  ) STRICT;

  CREATE TABLE bill (
    id INTEGER PRIMARY KEY,
    supply_id INTEGER REFERENCES supply,
    status TEXT NOT NULL CHECK (status IN ('to_download', 'to_verify', 'assigned')),
    kind TEXT CHECK (kind IN ('electricity', 'gas')),
    number TEXT NOT NULL DEFAULT '',
    issue_date TEXT CHECK (${date('issue_date')}),
    due_date TEXT CHECK (${date('due_date')}),
    period_from TEXT CHECK (${date('period_from')}),
    period_to TEXT CHECK (${date('period_to')}),
    -- Negative when the supplier gives money back.
    amount INTEGER,
    consumption REAL,
    -- JSON: unit prices read from the bill, for the settlement estimate.
    rates TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(rates)),
    direct_debit INTEGER NOT NULL DEFAULT 0 CHECK (direct_debit IN (0, 1)),
    message_id TEXT UNIQUE,
    link TEXT NOT NULL DEFAULT '',
    file_name TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    CHECK (status <> 'assigned' OR (supply_id IS NOT NULL AND kind IS NOT NULL AND amount IS NOT NULL))
  ) STRICT;

  CREATE TABLE meter_reading (
    id INTEGER PRIMARY KEY,
    supply_id INTEGER NOT NULL REFERENCES supply,
    kind TEXT NOT NULL CHECK (kind IN ('electricity', 'gas')),
    date TEXT NOT NULL CHECK (${date('date')}),
    value REAL NOT NULL CHECK (value >= 0),
    source TEXT NOT NULL CHECK (source IN ('bill', 'manual', 'estimate')),
    bill_id INTEGER REFERENCES bill
  ) STRICT;

  -- What a tenant owes. A tenant's share of a bill is a charge with bill_id.
  CREATE TABLE charge (
    id INTEGER PRIMARY KEY,
    tenancy_id INTEGER NOT NULL REFERENCES tenancy,
    kind TEXT NOT NULL CHECK (kind IN ('rent', 'electricity', 'gas', 'waste', 'expense')),
    period_from TEXT CHECK (${date('period_from')}),
    period_to TEXT CHECK (${date('period_to')}),
    due_date TEXT NOT NULL CHECK (${date('due_date')}),
    amount INTEGER NOT NULL CHECK (amount >= 0),
    estimated INTEGER NOT NULL DEFAULT 0 CHECK (estimated IN (0, 1)),
    -- The user typed the amount: the app no longer changes it.
    manual INTEGER NOT NULL DEFAULT 0 CHECK (manual IN (0, 1)),
    bill_id INTEGER REFERENCES bill,
    description TEXT NOT NULL DEFAULT '',
    CHECK (kind <> 'rent' OR (period_from IS NOT NULL AND ${month('period_from')}))
  ) STRICT;
  CREATE UNIQUE INDEX charge_rent_month ON charge (tenancy_id, period_from) WHERE kind = 'rent';
  CREATE INDEX charge_bill ON charge (bill_id);
  CREATE INDEX charge_tenancy ON charge (tenancy_id, due_date);

  CREATE TABLE owner_transfer (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL CHECK (${date('date')}),
    amount INTEGER NOT NULL CHECK (amount >= 0),
    method TEXT NOT NULL CHECK (method IN ('cash', 'transfer')),
    account TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT ''
  ) STRICT;

  -- Paid on the owner's behalf and deducted from a transfer.
  CREATE TABLE owner_expense (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL CHECK (${date('date')}),
    amount INTEGER NOT NULL CHECK (amount > 0),
    description TEXT NOT NULL,
    property_id INTEGER REFERENCES property,
    owner_transfer_id INTEGER REFERENCES owner_transfer
  ) STRICT;

  -- 'deposit': kept from the deposit already received.
  -- 'adjustment': no money moves (opening credit, discount, supplier refund).
  CREATE TABLE payment (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL CHECK (${date('date')}),
    amount INTEGER NOT NULL CHECK (amount > 0),
    method TEXT NOT NULL CHECK (method IN ('cash', 'transfer', 'deposit', 'adjustment')),
    payer_id INTEGER REFERENCES person,
    receiver TEXT NOT NULL DEFAULT '',
    account TEXT NOT NULL DEFAULT '',
    owner_transfer_id INTEGER REFERENCES owner_transfer,
    notes TEXT NOT NULL DEFAULT ''
  ) STRICT;
  CREATE INDEX payment_date ON payment (date);

  -- Where the money of a payment went. Without charge_id it is credit of that tenancy.
  -- Allocations plus deposits received with the payment always add up to its amount.
  CREATE TABLE payment_allocation (
    id INTEGER PRIMARY KEY,
    payment_id INTEGER NOT NULL REFERENCES payment,
    tenancy_id INTEGER NOT NULL REFERENCES tenancy,
    charge_id INTEGER REFERENCES charge,
    amount INTEGER NOT NULL CHECK (amount > 0)
  ) STRICT;
  CREATE UNIQUE INDEX allocation_charge ON payment_allocation (payment_id, charge_id)
    WHERE charge_id IS NOT NULL;
  CREATE UNIQUE INDEX allocation_credit ON payment_allocation (payment_id, tenancy_id)
    WHERE charge_id IS NULL;
  CREATE INDEX allocation_by_charge ON payment_allocation (charge_id);
  CREATE INDEX allocation_by_tenancy ON payment_allocation (tenancy_id);

  CREATE TABLE deposit_movement (
    id INTEGER PRIMARY KEY,
    tenancy_id INTEGER NOT NULL REFERENCES tenancy,
    date TEXT NOT NULL CHECK (${date('date')}),
    kind TEXT NOT NULL CHECK (kind IN ('received', 'returned', 'kept')),
    amount INTEGER NOT NULL CHECK (amount > 0),
    -- Who has the money, or gave it back.
    holder TEXT NOT NULL DEFAULT '',
    -- 'received': the payment that brought the money. 'kept': the payment it became.
    payment_id INTEGER REFERENCES payment,
    notes TEXT NOT NULL DEFAULT ''
  ) STRICT;
  CREATE INDEX deposit_tenancy ON deposit_movement (tenancy_id);

  CREATE TABLE message_log (
    id INTEGER PRIMARY KEY,
    tenancy_id INTEGER NOT NULL REFERENCES tenancy,
    kind TEXT NOT NULL CHECK (kind IN ('reminder', 'late', 'renewal', 'settlement', 'other')),
    date TEXT NOT NULL CHECK (${date('date')}),
    channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'email')),
    -- First day of the payment period the message is about.
    period_from TEXT CHECK (${date('period_from')}),
    text TEXT NOT NULL
  ) STRICT;

  CREATE TABLE setting (
    id INTEGER PRIMARY KEY,
    key TEXT NOT NULL UNIQUE,
    value TEXT NOT NULL CHECK (json_valid(value))
  ) STRICT;

  -- Written by Database on every change. No foreign key: rows outlive what they describe.
  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY,
    at TEXT NOT NULL,
    user_id TEXT NOT NULL,
    user_name TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('insert', 'update', 'delete')),
    table_name TEXT NOT NULL,
    row_id INTEGER NOT NULL,
    -- JSON: inserted or deleted values, or {column: [old, new]}.
    changes TEXT NOT NULL
  ) STRICT;
  CREATE INDEX audit_row ON audit_log (table_name, row_id);
  `,
]
