import type { SqlDb } from '../types';
import { rowToRemote } from '../mappers';
import type { EntityName, OutboxOp, OutboxOpType, RemoteRecord } from '../../types/models';
import { uuid } from '../../utils/uuid';

const rowToOp = (r: any): OutboxOp => ({
  seq: r.seq,
  opId: r.op_id,
  entity: r.entity,
  entityId: r.entity_id,
  op: r.op,
  payload: JSON.parse(r.payload),
  attempts: r.attempts,
  nextAttemptAt: r.next_attempt_at,
  status: r.status,
  lastError: r.last_error,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/**
 * Enqueues a change. MUST be called inside the same transaction as the row write, so a
 * crash can never leave a local change without its outbox entry (no silent data loss).
 *
 * Coalescing: if an op for this entity is already queued, it is updated in place —
 * keeping its queue position (so a trip's creation still precedes its photos) — and gets a
 * NEW op_id. The fresh op_id matters: if the old version was already sent and applied but the
 * response got lost, re-sending under the old idempotency key would make the server drop the
 * newer payload as a "duplicate". A dead op that is edited again is revived.
 */
export async function enqueue(
  db: SqlDb,
  entity: EntityName,
  entityId: string,
  op: OutboxOpType,
  payload: RemoteRecord,
  now: number,
): Promise<void> {
  await db.run(
    `INSERT INTO outbox (op_id, entity, entity_id, op, payload, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(entity, entity_id) DO UPDATE SET
       op_id = excluded.op_id,
       op = CASE WHEN outbox.op = 'delete' THEN 'delete' ELSE excluded.op END,
       payload = excluded.payload,
       attempts = 0,
       next_attempt_at = 0,
       status = 'pending',
       last_error = NULL,
       updated_at = excluded.updated_at`,
    [uuid(), entity, entityId, op, JSON.stringify(payload), now, now],
  );
}

/** Ready ops in FIFO order, parents (trips) before children within the same batch. */
export async function nextBatch(db: SqlDb, now: number, limit: number): Promise<OutboxOp[]> {
  const rows = await db.all(
    `SELECT * FROM outbox WHERE status = 'pending' AND next_attempt_at <= ? ORDER BY seq ASC LIMIT ?`,
    [now, limit],
  );
  return rows.map(rowToOp);
}

/**
 * Removes an op only if it hasn't been coalesced with a newer edit while the request was in
 * flight (op_id unchanged). Returns true if removed.
 */
export async function ack(db: SqlDb, seq: number, opId: string): Promise<boolean> {
  const r = await db.run('DELETE FROM outbox WHERE seq = ? AND op_id = ?', [seq, opId]);
  return r.changes > 0;
}

export async function markFailed(
  db: SqlDb,
  seq: number,
  opId: string,
  error: string,
  nextAttemptAt: number,
  dead: boolean,
  now: number,
) {
  await db.run(
    `UPDATE outbox SET attempts = attempts + 1, last_error = ?, next_attempt_at = ?,
            status = ?, updated_at = ?
      WHERE seq = ? AND op_id = ?`,
    [error.slice(0, 500), nextAttemptAt, dead ? 'dead' : 'pending', now, seq, opId],
  );
}

export async function counts(db: SqlDb): Promise<{ pending: number; dead: number }> {
  const rows = await db.all<{ status: string; n: number }>('SELECT status, COUNT(*) AS n FROM outbox GROUP BY status');
  const out = { pending: 0, dead: 0 };
  for (const r of rows) if (r.status === 'pending' || r.status === 'dead') out[r.status] = r.n;
  return out;
}

export async function hasPendingFor(db: SqlDb, entity: EntityName, entityId: string): Promise<boolean> {
  const r = await db.first('SELECT 1 AS x FROM outbox WHERE entity = ? AND entity_id = ?', [entity, entityId]);
  return !!r;
}

/** User-initiated retry of dead / backed-off ops. */
export async function retryAll(db: SqlDb, now: number) {
  await db.run(`UPDATE outbox SET status = 'pending', attempts = 0, next_attempt_at = 0, updated_at = ?`, [now]);
}

export async function listAll(db: SqlDb): Promise<OutboxOp[]> {
  return (await db.all('SELECT * FROM outbox ORDER BY seq ASC')).map(rowToOp);
}

/**
 * Re-enqueue every local row (used when switching to a different backend, whose server has
 * never seen this device's data). Idempotent thanks to coalescing.
 */
export async function requeueAll(db: SqlDb, now: number) {
  await db.transaction(async (tx) => {
    for (const entity of ['trips', 'photos', 'route_points'] as EntityName[]) {
      const rows = await tx.all(`SELECT * FROM ${entity}`);
      for (const row of rows) {
        if (entity === 'photos') await tx.run('UPDATE photos SET remote_url = NULL WHERE id = ?', [row.id]);
        const payload = rowToRemote(entity, { ...row, remote_url: null });
        await enqueue(tx, entity, row.id, row.deleted ? 'delete' : 'upsert', payload, now);
      }
      await tx.run(`UPDATE ${entity} SET dirty = 1, server_version = NULL`);
    }
  });
}
