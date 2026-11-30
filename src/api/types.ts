import type { EntityName, OutboxOpType, RemoteRecord } from '../types/models';

export interface PushOp {
  /** Idempotency key. The server remembers processed opIds and never applies one twice. */
  opId: string;
  entity: EntityName;
  entityId: string;
  type: OutboxOpType;
  data: RemoteRecord;
}

export type PushResultStatus = 'applied' | 'duplicate' | 'conflict' | 'error';

export interface PushResult {
  opId: string;
  status: PushResultStatus;
  /** Authoritative server record (always present for applied/duplicate/conflict). */
  record?: RemoteRecord;
  error?: string;
}

export interface PullChange {
  entity: EntityName;
  record: RemoteRecord; // includes server `version`
}

export interface PullResponse {
  changes: PullChange[];
  cursor: number;
  hasMore: boolean;
}

/**
 * REST contract implemented by HttpRemoteApi (Axios) and MockRemoteApi (in-process fallback).
 *
 *   POST /sync/push          { clientId, ops: PushOp[] }   -> { results: PushResult[] }
 *   GET  /sync/pull?since=&limit=                          -> PullResponse
 *   PUT  /photos/:id/file    raw image bytes               -> { url }
 *   GET  /health                                           -> { ok: true }
 */
export interface RemoteApi {
  readonly kind: 'mock' | 'rest';
  push(clientId: string, ops: PushOp[]): Promise<PushResult[]>;
  pull(since: number, limit: number): Promise<PullResponse>;
  uploadPhoto(photoId: string, localUri: string): Promise<string>;
  health(): Promise<boolean>;
}
