export type RuleCode =
  | 'invalid-amount'
  | 'split-does-not-match'
  | 'more-than-due'
  | 'wrong-tenancy'
  | 'month-not-charged'
  | 'not-enough-deposit'
  | 'deposit-already-used'
  | 'not-first-of-month'
  | 'too-many-tenants'
  | 'already-tenant'
  | 'end-before-start'
  | 'property-in-use'
  | 'tenancy-in-use'
  | 'invalid-pod'
  | 'invalid-pdr'

/** The operation breaks a rule. The code picks the message to show. */
export class RuleError extends Error {
  constructor(
    readonly code: RuleCode,
    message: string = code,
  ) {
    super(message)
  }
}
