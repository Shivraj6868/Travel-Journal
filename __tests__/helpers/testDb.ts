import { normalizeParams, type SqlDb } from '../../src/db/types';
import { migrate } from '../../src/db/migrations';

/**
 * SqlDb backed by Node's built-in SQLite (Node >= 22.13). Loaded via process.getBuiltinModule
 * so Jest's module resolver is bypassed. Gives tests a real SQL engine with the exact
 * schema/migrations the app ships.
 */
export async function createTestDb(): Promise<SqlDb & { close(): void }> {
  const getBuiltin = (process as any).getBuiltinModule as ((id: string) => any) | undefined;
  const sqlite = getBuiltin?.('node:sqlite');
  if (!sqlite) throw new Error('Tests need Node >= 22.13 (built-in node:sqlite). Run `node -v` and upgrade.');
  const raw = new sqlite.DatabaseSync(':memory:');

  let queue: Promise<unknown> = Promise.resolve();
  const make = (inTx: boolean): SqlDb => {
    const db: SqlDb = {
      async run(sql, params) {
        const r = raw.prepare(sql).run(...normalizeParams(params));
        return { changes: Number(r.changes) };
      },
      async all(sql, params) {
        return raw.prepare(sql).all(...normalizeParams(params)).map((r: any) => ({ ...r }));
      },
      async first(sql, params) {
        const r = raw.prepare(sql).get(...normalizeParams(params));
        return r ? { ...r } : null;
      },
      async exec(sql) {
        raw.exec(sql);
      },
      async transaction(fn) {
        if (inTx) return fn(db);
        // Serialize transactions like expo-sqlite's exclusive transactions.
        const run = queue.then(async () => {
          raw.exec('BEGIN');
          try {
            const result = await fn(make(true));
            raw.exec('COMMIT');
            return result;
          } catch (e) {
            raw.exec('ROLLBACK');
            throw e;
          }
        });
        queue = run.catch(() => {});
        return run as any;
      },
    };
    return db;
  };
  const db = make(false);
  await migrate(db);
  return Object.assign(db, { close: () => raw.close() });
}

/** Deterministic clock for tests. */
export function fakeClock(start = 1_700_000_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms), set: (v: number) => (t = v) };
}
