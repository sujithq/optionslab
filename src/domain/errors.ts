export class DomainError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
  }
}

export class ValidationError extends DomainError {
  constructor(message: string) {
    super('VALIDATION_ERROR', message);
  }
}

export class FinancialInvariantError extends DomainError {
  constructor(message: string) {
    super('FINANCIAL_INVARIANT_ERROR', message);
  }
}
