/** Entities that participate in sync. */
export type EntityName = 'trips' | 'photos' | 'route_points';
export const ENTITY_ORDER: EntityName[] = ['trips', 'photos', 'route_points'];

/** Columns shared by every synced row. Timestamps are epoch milliseconds. */
export interface SyncFields {
  id: string;
  createdAt: number;
  updatedAt: number;
  deleted: boolean;
  /** Server-assigned monotonic version; null until first successful push. */
  serverVersion: number | null;
  /** True while a local change is waiting in the outbox. */
  dirty: boolean;
  syncedAt: number | null;
}

export interface Trip extends SyncFields {
  title: string;
  description: string;
  startDate: string | null; // YYYY-MM-DD
  endDate: string | null;
  coverPhotoId: string | null;
}

export interface Photo extends SyncFields {
  tripId: string;
  localUri: string | null;
  remoteUrl: string | null;
  caption: string;
  latitude: number | null;
  longitude: number | null;
  altitude: number | null;
  takenAt: number;
  width: number | null;
  height: number | null;
}

export interface RoutePoint extends SyncFields {
  tripId: string;
  latitude: number;
  longitude: number;
  altitude: number | null;
  accuracy: number | null;
  recordedAt: number;
}

export interface Coordinate {
  latitude: number;
  longitude: number;
}

/** Wire format sent to / received from the REST API (no local-only fields). */
export type RemoteRecord = Record<string, unknown> & {
  id: string;
  updatedAt: number;
  deleted: boolean;
  version?: number;
};

export type OutboxOpType = 'upsert' | 'delete';
export type OutboxStatus = 'pending' | 'dead';

export interface OutboxOp {
  seq: number;
  opId: string;
  entity: EntityName;
  entityId: string;
  op: OutboxOpType;
  payload: RemoteRecord;
  attempts: number;
  nextAttemptAt: number;
  status: OutboxStatus;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
}
