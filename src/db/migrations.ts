import type { SqlDb } from './types';

const SYNC_COLUMNS = `
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  server_version INTEGER,
  dirty INTEGER NOT NULL DEFAULT 1,
  synced_at INTEGER`;

/**
 * Ordered schema migrations. Each entry upgrades PRAGMA user_version from index -> index+1.
 * Append new migrations; never edit shipped ones.
 *
 * Note: no FOREIGN KEY constraints. Pulled changes may arrive child-before-parent (a photo
 * whose trip was edited later has a lower server version), and sync must never fail on that.
 */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS trips (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    start_date TEXT,
    end_date TEXT,
    cover_photo_id TEXT,${SYNC_COLUMNS}
  );
  CREATE TABLE IF NOT EXISTS photos (
    id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL,
    local_uri TEXT,
    remote_url TEXT,
    caption TEXT NOT NULL DEFAULT '',
    latitude REAL,
    longitude REAL,
    altitude REAL,
    taken_at INTEGER NOT NULL,
    width INTEGER,
    height INTEGER,${SYNC_COLUMNS}
  );
  CREATE INDEX IF NOT EXISTS idx_photos_trip ON photos(trip_id, deleted);
  CREATE TABLE IF NOT EXISTS route_points (
    id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL,
    latitude REAL NOT NULL,
    longitude REAL NOT NULL,
    altitude REAL,
    accuracy REAL,
    recorded_at INTEGER NOT NULL,${SYNC_COLUMNS}
  );
  CREATE INDEX IF NOT EXISTS idx_route_trip ON route_points(trip_id, deleted, recorded_at);
  CREATE TABLE IF NOT EXISTS outbox (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    op_id TEXT NOT NULL UNIQUE,
    entity TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    op TEXT NOT NULL,
    payload TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    last_error TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  -- At most one queued operation per entity: later edits are coalesced into it.
  CREATE UNIQUE INDEX IF NOT EXISTS idx_outbox_entity ON outbox(entity, entity_id);
  CREATE INDEX IF NOT EXISTS idx_outbox_ready ON outbox(status, next_attempt_at, seq);
  `,
];

export async function migrate(db: SqlDb): Promise<number> {
  const row = await db.first<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  while (version < MIGRATIONS.length) {
    const sql = MIGRATIONS[version];
    const next = version + 1;
    await db.transaction(async (tx) => {
      await tx.exec(sql);
      await tx.exec(`PRAGMA user_version = ${next}`);
    });
    version = next;
  }
  return version;
}
