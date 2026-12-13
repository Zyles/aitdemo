/**
 * Classifies SQLite constraint errors thrown by the driver (better-sqlite3 sets `code` to the
 * extended result code name, for example `SQLITE_CONSTRAINT_PRIMARYKEY`).
 */

export type ConstraintKind = 'unique' | 'foreignKey' | 'check' | 'notNull' | 'immutable' | 'other';

/** The message of the `transactions_no_update` / `transactions_no_delete` triggers. */
export const IMMUTABLE_TRIGGER_MESSAGE = 'transactions are immutable';

function stringProperty(error: unknown, key: 'code' | 'message'): string | undefined {
  if (typeof error === 'object' && error !== null && key in error) {
    const value: unknown = Reflect.get(error, key);
    return typeof value === 'string' ? value : undefined;
  }
  return undefined;
}

/**
 * `ON DELETE RESTRICT` and `RAISE(ABORT, ...)` both surface as `SQLITE_CONSTRAINT_TRIGGER`;
 * the message tells them apart.
 */
function triggerKind(message: string | undefined): ConstraintKind {
  if (message?.includes('FOREIGN KEY constraint failed') === true) {
    return 'foreignKey';
  }
  if (message?.includes(IMMUTABLE_TRIGGER_MESSAGE) === true) {
    return 'immutable';
  }
  return 'other';
}

/** Returns the kind of constraint that failed, or `null` when `error` is not a constraint error. */
export function constraintKind(error: unknown): ConstraintKind | null {
  const code = stringProperty(error, 'code');
  if (code === undefined || !code.startsWith('SQLITE_CONSTRAINT')) {
    return null;
  }
  switch (code) {
    case 'SQLITE_CONSTRAINT_PRIMARYKEY':
    case 'SQLITE_CONSTRAINT_UNIQUE':
      return 'unique';
    case 'SQLITE_CONSTRAINT_FOREIGNKEY':
      return 'foreignKey';
    case 'SQLITE_CONSTRAINT_CHECK':
      return 'check';
    case 'SQLITE_CONSTRAINT_NOTNULL':
      return 'notNull';
    case 'SQLITE_CONSTRAINT_TRIGGER':
      return triggerKind(stringProperty(error, 'message'));
    default:
      return 'other';
  }
}

export function isUniqueViolation(error: unknown): boolean {
  return constraintKind(error) === 'unique';
}
