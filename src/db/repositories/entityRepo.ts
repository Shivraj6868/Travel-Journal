import type { SqlDb } from '../types';
import { ENTITY_COLUMNS, rowToRemote } from '../mappers';
import type { EntityName, RemoteRecord } from '../../types/models';

/**
 * Generic, entity-agnostic operations the sync engine needs. Domain-specific reads live in
 * tripRepo / photoRepo / routeRepo.
 */
export async function getRow(db: SqlDb, entity: EntityName, id: string) {
  return db.first<Record<string, any>>(`SELECT * FROM ${entity} WHERE id = ?`, [id]);
}

export async function getRemotePayload(db: SqlDb, entity: EntityName, id: string): Promise<RemoteRecord | null> {
  const row = await getRow(db, entity, id);
  return row ? rowToRemote(entity, row) : null;
}

/** Marks a row as confirmed by the server. Clears `dirty` only when no op is still queued for it. */
export async function markSynced(db: SqlDb, entity: EntityName, id: string, version: number, now: number) {
  await db.run(
    `UPDATE ${entity}
        SET server_version = MAX(COALESCE(server_version, 0), ?),
            synced_at = ?,
            dirty = CASE WHEN EXISTS (SELECT 1 FROM outbox WHERE entity = ? AND entity_id = ?) THEN 1 ELSE 0 END
      WHERE id = ?`,
    [version, now, entity, id, id],
  );
}

/**
 * Writes a server record into the local table (insert or overwrite domain fields), marking it
 * clean. Local-only columns such as photos.local_uri are preserved on update.
 */
export async function applyRemoteRecord(db: SqlDb, entity: EntityName, rec: RemoteRecord, now: number) {
  const mapping = ENTITY_COLUMNS[entity];
  const cols = ['id', 'created_at', 'updated_at', 'deleted', 'server_version', 'dirty', 'synced_at'];
  const vals: (string | number | null)[] = [
    rec.id,
    Number(rec.createdAt ?? rec.updatedAt),
    Number(rec.updatedAt),
    rec.deleted ? 1 : 0,
    rec.version ?? null,
    0,
    now,
  ];
  for (const [key, col] of Object.entries(mapping)) {
    cols.push(col);
    const v = rec[key];
    vals.push(v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : (v as any));
  }
  if (entity === 'trips' && (vals[cols.indexOf('title')] == null)) vals[cols.indexOf('title')] = 'Untitled trip';
  if (entity !== 'trips') {
    const ci = cols.indexOf('caption');
    if (ci >= 0 && vals[ci] == null) vals[ci] = '';
  }
  const updates = cols.filter((c) => c !== 'id' && c !== 'created_at').map((c) => `${c} = excluded.${c}`);
  await db.run(
    `INSERT INTO ${entity} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
     ON CONFLICT(id) DO UPDATE SET ${updates.join(', ')}`,
    vals,
  );
}

export async function setPhotoRemoteUrl(db: SqlDb, photoId: string, url: string) {
  // Local-only bookkeeping: does not bump updated_at or create an outbox op.
  await db.run('UPDATE photos SET remote_url = ? WHERE id = ?', [url, photoId]);
}
