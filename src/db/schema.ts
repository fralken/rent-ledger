// Row types, one per table in migrations.ts. Money is integer cents, flags are 0 or 1.

type Flag = 0 | 1
/** YYYY-MM-DD */
export type IsoDate = string
/** First day of a month, YYYY-MM-01 */
export type IsoMonth = string

export type SupplyKind = 'electricity' | 'gas'
export type ChargeKind = 'rent' | 'electricity' | 'gas' | 'waste' | 'expense'
export type PaymentMethod = 'cash' | 'transfer' | 'deposit' | 'adjustment'

export interface Tables {
  property: {
    id: number
    name: string
    type: 'apartment' | 'garage' | 'other'
    waste_tax: Flag
    in_owner_summary: Flag
    archived: Flag
    notes: string
  }
  supply: {
    id: number
    property_id: number
    kind: SupplyKind | 'both'
    supplier: string
    customer_number: string
    pod: string
    pdr: string
    meter_number: string
    direct_debit: Flag
    valid_from: IsoDate | null
    valid_to: IsoDate | null
    notes: string
  }
  person: {
    id: number
    first_name: string
    last_name: string
    nickname: string
    email: string
    phone: string
    language: 'it' | 'en'
    channel: 'whatsapp' | 'email'
    notes: string
  }
  contract: {
    id: number
    property_id: number
    start_date: IsoDate
    end_date: IsoDate | null
    notice_months: number
    notes: string
  }
  tenancy: {
    id: number
    property_id: number
    person_id: number
    payer_id: number | null
    contract_id: number | null
    start_date: IsoDate
    end_date: IsoDate | null
    rent_from: IsoMonth
    pay_every_months: 1 | 2 | 3
    due_day: number
    agreed_deposit: number
    notes: string
  }
  tenancy_terms: {
    id: number
    tenancy_id: number
    valid_from: IsoMonth
    rent: number
    bill_share: number
  }
  bill: {
    id: number
    supply_id: number | null
    status: 'to_download' | 'to_verify' | 'assigned'
    kind: SupplyKind | null
    number: string
    issue_date: IsoDate | null
    due_date: IsoDate | null
    period_from: IsoDate | null
    period_to: IsoDate | null
    amount: number | null
    consumption: number | null
    rates: string
    direct_debit: Flag
    message_id: string | null
    link: string
    file_name: string
    notes: string
  }
  meter_reading: {
    id: number
    supply_id: number
    kind: SupplyKind
    date: IsoDate
    value: number
    source: 'bill' | 'manual' | 'estimate'
    bill_id: number | null
  }
  charge: {
    id: number
    tenancy_id: number
    kind: ChargeKind
    period_from: IsoDate | null
    period_to: IsoDate | null
    due_date: IsoDate
    amount: number
    estimated: Flag
    manual: Flag
    bill_id: number | null
    description: string
  }
  owner_transfer: {
    id: number
    date: IsoDate
    amount: number
    method: 'cash' | 'transfer'
    account: string
    notes: string
  }
  owner_expense: {
    id: number
    date: IsoDate
    amount: number
    description: string
    property_id: number | null
    owner_transfer_id: number | null
  }
  payment: {
    id: number
    date: IsoDate
    amount: number
    method: PaymentMethod
    payer_id: number | null
    receiver: string
    account: string
    owner_transfer_id: number | null
    notes: string
  }
  payment_allocation: {
    id: number
    payment_id: number
    tenancy_id: number
    charge_id: number | null
    amount: number
  }
  deposit_movement: {
    id: number
    tenancy_id: number
    date: IsoDate
    kind: 'received' | 'returned' | 'kept'
    amount: number
    holder: string
    payment_id: number | null
    notes: string
  }
  message_log: {
    id: number
    tenancy_id: number
    kind: 'reminder' | 'late' | 'renewal' | 'settlement' | 'other'
    date: IsoDate
    channel: 'whatsapp' | 'email'
    period_from: IsoDate | null
    text: string
  }
  setting: { id: number; key: string; value: string }
}

export type TableName = keyof Tables
export type Row<T extends TableName> = Tables[T]

export interface AuditEntry {
  id: number
  at: string
  user_id: string
  user_name: string
  action: 'insert' | 'update' | 'delete'
  table_name: TableName
  row_id: number
  changes: string
}
