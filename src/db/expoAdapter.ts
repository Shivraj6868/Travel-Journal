import * as SQLite from 'expo-sqlite';
import { normalizeParams, type SqlDb, type SqlParam } from './types';

function wrap(db: SQLite.SQLiteDatabase, inTx: boolean): SqlDb {
  const adapter: SqlDb = {
    async run(sql, params) {
      const r = await db.runAsync(sql, normalizeParams(params));
      return { changes: r.changes };
    },
    all: (sql, params) => db.getAllAsync(sql, normalizeParams(params)) as Promise<any[]>,
    first: (sql, params) => db.getFirstAsync(sql, normalizeParams(params)) as Promise<any>,
    exec: (sql) => db.execAsync(sql),
    async transaction(fn) {
      if (inTx) return fn(adapter); // nested: join the outer transaction
      let result: any;
      // Exclusive transaction: no other query can interleave (unlike withTransactionAsync).
      await db.withExclusiveTransactionAsync(async (txn) => {
        result = await fn(wrap(txn, true));
      });
      return result;
    },
  };
  return adapter;
}

export async function openExpoDatabase(name = 'traveljournal.db'): Promise<SqlDb> {
  const db = await SQLite.openDatabaseAsync(name);
  await db.execAsync('PRAGMA journal_mode = WAL;');
  return wrap(db, false);
}

export type { SqlParam };
