export type SqlParam = string | number | null | boolean | undefined;

/**
 * Minimal async SQL interface. The app uses an expo-sqlite adapter; tests use Node's built-in
 * sqlite. Keeping repositories behind this interface makes the whole offline/sync core testable
 * without a device.
 */
export interface SqlDb {
  run(sql: string, params?: SqlParam[]): Promise<{ changes: number }>;
  all<T = any>(sql: string, params?: SqlParam[]): Promise<T[]>;
  first<T = any>(sql: string, params?: SqlParam[]): Promise<T | null>;
  exec(sql: string): Promise<void>;
  /** Runs fn atomically; everything inside commits or rolls back together. */
  transaction<T>(fn: (tx: SqlDb) => Promise<T>): Promise<T>;
}

export function normalizeParams(params: SqlParam[] = []): (string | number | null)[] {
  return params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));
}
