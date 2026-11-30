import type { SqlDb } from '../db/types';
import * as outbox from '../db/repositories/outboxRepo';
import { applyRemoteRecord, getRemotePayload, getRow, markSynced, setPhotoRemoteUrl } from '../db/repositories/entityRepo';
import { NetworkError, ServerError } from '../api/errors';
import type { PushOp, PushResult, RemoteApi } from '../api/types';
import { ENTITY_ORDER, type OutboxOp } from '../types/models';
import { uuid } from '../utils/uuid';
import { backoffDelay } from './backoff';
import { META_KEYS, type KeyValueStore } from './keyValueStore';

export type SyncOutcome = 'success' | 'offline' | 'partial' | 'error';

export interface SyncResult {
  outcome: SyncOutcome;
  pushed: number;
  pulled: number;
  conflicts: number;
  failed: number;
  durationMs: number;
  error?: string;
}

export interface SyncEngineDeps {
  db: SqlDb;
  api: RemoteApi;
  meta: KeyValueStore;
  now?: () => number;
  random?: () => number;
  batchSize?: number;
  pullPageSize?: number;
  maxAttempts?: number;
  log?: (msg: string, extra?: unknown) => void;
}

/**
 * Offline-first sync: push the local outbox, then pull remote changes.
 *
 * Guarantees
 *  - No data loss: ops leave the outbox only after the server confirms them, and only if they
 *    weren't superseded by a newer local edit while in flight (op_id compare-and-delete).
 *  - No duplicates: records use client-generated UUIDs (upserts are naturally idempotent) and
 *    every op carries an idempotency key the server deduplicates on — so a retry after a lost
 *    response is harmless.
 *  - Convergence: server-side last-write-wins on updatedAt; on conflict the client adopts the
 *    server record. Pull never overwrites a row that still has a queued local change.
 *  - Non-blocking: one sync at a time (concurrent calls share the in-flight run); the UI reads
 *    SQLite directly and never awaits the network.
 */
export class SyncEngine {
  private deps: Required<Omit<SyncEngineDeps, 'log'>> & { log: NonNullable<SyncEngineDeps['log']> };
  private running: Promise<SyncResult> | null = null;
  private rerun = false;

  constructor(deps: SyncEngineDeps) {
    this.deps = {
      now: Date.now,
      random: Math.random,
      batchSize: 50,
      pullPageSize: 200,
      maxAttempts: 8,
      log: () => {},
      ...deps,
    };
  }

  setApi(api: RemoteApi) {
    this.deps.api = api;
  }

  get api() {
    return this.deps.api;
  }

  get isRunning() {
    return this.running !== null;
  }

  /** Runs a sync, or joins the one in flight (and schedules one follow-up run). */
  sync(): Promise<SyncResult> {
    if (this.running) {
      this.rerun = true;
      return this.running;
    }
    this.running = (async () => {
      let result: SyncResult;
      do {
        this.rerun = false;
        result = await this.runOnce();
      } while (this.rerun && result.outcome === 'success');
      return result;
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  async getClientId(): Promise<string> {
    let id = await this.deps.meta.getItem(META_KEYS.clientId);
    if (!id) {
      id = uuid();
      await this.deps.meta.setItem(META_KEYS.clientId, id);
    }
    return id;
  }

  async resetCursor() {
    await this.deps.meta.removeItem(META_KEYS.cursor);
  }

  private async runOnce(): Promise<SyncResult> {
    const started = this.deps.now();
    const r: SyncResult = { outcome: 'success', pushed: 0, pulled: 0, conflicts: 0, failed: 0, durationMs: 0 };
    try {
      await this.pushAll(r);
      await this.pullAll(r);
      await this.deps.meta.setItem(META_KEYS.lastSyncAt, String(this.deps.now()));
      if (r.failed > 0) r.outcome = 'partial';
    } catch (e: any) {
      if (e instanceof NetworkError) {
        r.outcome = 'offline';
      } else {
        r.outcome = 'error';
        r.error = e?.message ?? String(e);
        this.deps.log('sync error', e);
      }
    }
    r.durationMs = this.deps.now() - started;
    return r;
  }

  // ---------------------------------------------------------------- push

  private async pushAll(r: SyncResult) {
    const { db, batchSize } = this.deps;
    const clientId = await this.getClientId();
    for (let guard = 0; guard < 1000; guard++) {
      const batch = await outbox.nextBatch(db, this.deps.now(), batchSize);
      if (!batch.length) return;

      const ready: { op: OutboxOp; push: PushOp }[] = [];
      for (const op of batch) {
        const push = await this.preparePushOp(op, r); // may throw NetworkError -> abort run
        if (push) ready.push({ op, push });
      }
      if (!ready.length) continue;

      let results: PushResult[];
      try {
        results = await this.deps.api.push(clientId, ready.map((x) => x.push));
      } catch (e) {
        if (e instanceof NetworkError) throw e; // offline: leave ops untouched, retry on reconnect
        const msg = e instanceof Error ? e.message : String(e);
        for (const { op } of ready) await this.fail(op, msg, r);
        if (e instanceof ServerError && e.retryable) return; // server is unhealthy; stop pushing for now
        continue;
      }

      const byOpId = new Map(results.map((x) => [x.opId, x]));
      for (const { op } of ready) {
        const res = byOpId.get(op.opId);
        if (!res) await this.fail(op, 'No result returned for op', r);
        else await this.handleResult(op, res, r);
      }
    }
  }

  /** Builds the wire op from the CURRENT row (always the freshest state); uploads photo files first. */
  private async preparePushOp(op: OutboxOp, r: SyncResult): Promise<PushOp | null> {
    const { db, api } = this.deps;
    const data = (await getRemotePayload(db, op.entity, op.entityId)) ?? op.payload;
    if (op.op === 'delete') data.deleted = true;

    if (op.entity === 'photos' && op.op === 'upsert' && !data.remoteUrl) {
      const row = await getRow(db, 'photos', op.entityId);
      if (row?.local_uri) {
        try {
          const url = await api.uploadPhoto(op.entityId, row.local_uri);
          await setPhotoRemoteUrl(db, op.entityId, url);
          data.remoteUrl = url;
        } catch (e) {
          if (e instanceof NetworkError) throw e;
          await this.fail(op, `Photo upload failed: ${e instanceof Error ? e.message : e}`, r);
          return null;
        }
      }
    }
    return { opId: op.opId, entity: op.entity, entityId: op.entityId, type: op.op, data };
  }

  private async handleResult(op: OutboxOp, res: PushResult, r: SyncResult) {
    const { db } = this.deps;
    const now = this.deps.now();
    if (res.status === 'error') {
      await this.fail(op, res.error ?? 'Rejected by server', r);
      return;
    }
    await db.transaction(async (tx) => {
      const acked = await outbox.ack(tx, op.seq, op.opId);
      if (res.status === 'conflict') {
        r.conflicts++;
        // Server holds a newer version: adopt it — unless the user edited again meanwhile,
        // in which case the newer local op stays queued and will be pushed next.
        if (acked && res.record) await applyRemoteRecord(tx, op.entity, res.record, now);
      } else {
        r.pushed++;
        if (res.record?.version != null) await markSynced(tx, op.entity, op.entityId, res.record.version, now);
      }
    });
  }

  private async fail(op: OutboxOp, message: string, r: SyncResult) {
    const attempts = op.attempts + 1;
    const dead = attempts >= this.deps.maxAttempts;
    const next = this.deps.now() + backoffDelay(op.attempts, { random: this.deps.random });
    await outbox.markFailed(this.deps.db, op.seq, op.opId, message, next, dead, this.deps.now());
    r.failed++;
    this.deps.log(`op ${op.entity}/${op.entityId} failed (${attempts}): ${message}`);
  }

  // ---------------------------------------------------------------- pull

  private async pullAll(r: SyncResult) {
    const { db, meta, api, pullPageSize } = this.deps;
    let since = Number((await meta.getItem(META_KEYS.cursor)) ?? 0) || 0;
    for (let guard = 0; guard < 10_000; guard++) {
      const page = await api.pull(since, pullPageSize);
      const ordered = [...page.changes].sort(
        (a, b) => ENTITY_ORDER.indexOf(a.entity) - ENTITY_ORDER.indexOf(b.entity) || (a.record.version ?? 0) - (b.record.version ?? 0),
      );
      const now = this.deps.now();
      await db.transaction(async (tx) => {
        for (const { entity, record } of ordered) {
          if (!ENTITY_ORDER.includes(entity)) continue;
          if (await outbox.hasPendingFor(tx, entity, record.id)) continue; // local change wins the race to the server
          const local = await getRow(tx, entity, record.id);
          if (local && (local.server_version ?? 0) >= (record.version ?? 0)) continue; // echo of our own write
          await applyRemoteRecord(tx, entity, record, now);
          r.pulled++;
        }
      });
      // Cursor is persisted only after the page is committed: a crash re-pulls, never skips.
      if (page.cursor > since) {
        since = page.cursor;
        await meta.setItem(META_KEYS.cursor, String(since));
      }
      if (!page.hasMore) return;
    }
  }
}
