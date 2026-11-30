import type { EntityName, RemoteRecord } from '../types/models';
import type { PullResponse, PushOp, PushResult } from './types';

const ENTITIES: EntityName[] = ['trips', 'photos', 'route_points'];
const MAX_REMEMBERED_OPS = 20_000;

export interface MockBackendState {
  seq: number;
  records: Record<EntityName, Record<string, RemoteRecord>>;
  processedOps: Record<string, { entity: EntityName; id: string }>;
  files: Record<string, string>;
}

export const emptyState = (): MockBackendState => ({
  seq: 0,
  records: { trips: {}, photos: {}, route_points: {} },
  processedOps: {},
  files: {},
});

/**
 * Reference server implementation of the sync protocol. Used three ways:
 *  1. In-app via MockRemoteApi, so the app works out of the box with no server.
 *  2. Wrapped in HTTP by mock-server/server.ts for real network testing with Axios.
 *  3. In Jest tests as the "remote" side of end-to-end sync scenarios.
 *
 * Rules:
 *  - Idempotency: an opId is applied at most once; replays return status "duplicate".
 *  - Last-write-wins on client `updatedAt`: an incoming write older than the stored record is
 *    rejected with "conflict" and the current record, which the client then adopts.
 *  - Deletes are tombstones (deleted: true) so they propagate to every device via pull.
 *  - Every accepted write gets a new global `version`; pull returns records with version > since.
 */
export class MockBackend {
  state: MockBackendState;
  private onMutate?: (s: MockBackendState) => void;

  constructor(initial?: MockBackendState, onMutate?: (s: MockBackendState) => void) {
    this.state = initial ?? emptyState();
    this.onMutate = onMutate;
  }

  push(_clientId: string, ops: PushOp[]): PushResult[] {
    const results = ops.map((op) => this.applyOp(op));
    this.onMutate?.(this.state);
    return results;
  }

  private applyOp(op: PushOp): PushResult {
    const { opId, entity, entityId, type, data } = op;
    const seen = this.state.processedOps[opId];
    if (seen) return { opId, status: 'duplicate', record: this.state.records[seen.entity][seen.id] };

    const error = this.validate(op);
    if (error) return { opId, status: 'error', error };

    const table = this.state.records[entity];
    const existing = table[entityId];
    if (existing && Number(existing.updatedAt) > Number(data.updatedAt)) {
      this.remember(opId, entity, entityId);
      return { opId, status: 'conflict', record: existing };
    }
    const record: RemoteRecord = {
      ...(existing ?? {}),
      ...data,
      id: entityId,
      deleted: type === 'delete' ? true : !!data.deleted,
      version: ++this.state.seq,
    };
    table[entityId] = record;
    this.remember(opId, entity, entityId);
    return { opId, status: 'applied', record };
  }

  private validate({ entity, entityId, data }: PushOp): string | null {
    if (!ENTITIES.includes(entity)) return `Unknown entity ${entity}`;
    if (!entityId || data?.id !== entityId) return 'Record id mismatch';
    if (!Number.isFinite(Number(data.updatedAt))) return 'updatedAt is required';
    if (entity === 'trips' && !data.deleted && !String(data.title ?? '').trim()) return 'title is required';
    if (entity !== 'trips' && !data.tripId) return 'tripId is required';
    return null;
  }

  private remember(opId: string, entity: EntityName, id: string) {
    const ops = this.state.processedOps;
    ops[opId] = { entity, id };
    const keys = Object.keys(ops);
    if (keys.length > MAX_REMEMBERED_OPS) for (const k of keys.slice(0, keys.length - MAX_REMEMBERED_OPS)) delete ops[k];
  }

  pull(since: number, limit: number): PullResponse {
    const all: { entity: EntityName; record: RemoteRecord }[] = [];
    for (const entity of ENTITIES)
      for (const record of Object.values(this.state.records[entity]))
        if ((record.version ?? 0) > since) all.push({ entity, record });
    all.sort((a, b) => (a.record.version ?? 0) - (b.record.version ?? 0));
    const page = all.slice(0, limit);
    const cursor = page.length ? page[page.length - 1].record.version! : since;
    return { changes: page, cursor, hasMore: all.length > limit };
  }

  storeFile(photoId: string, ref: string): string {
    this.state.files[photoId] = ref;
    this.onMutate?.(this.state);
    return `mock://photos/${photoId}`;
  }

  /** Test/demo helper: simulate an edit made on another device. */
  remoteWrite(entity: EntityName, record: RemoteRecord): RemoteRecord {
    const rec = { ...this.state.records[entity][record.id], ...record, version: ++this.state.seq } as RemoteRecord;
    this.state.records[entity][record.id] = rec;
    this.onMutate?.(this.state);
    return rec;
  }

  count(entity: EntityName, includeDeleted = false): number {
    return Object.values(this.state.records[entity]).filter((r) => includeDeleted || !r.deleted).length;
  }
}
