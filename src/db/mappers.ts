import type { EntityName, Photo, RemoteRecord, RoutePoint, Trip } from '../types/models';

type Row = Record<string, any>;

const syncFields = (r: Row) => ({
  id: r.id as string,
  createdAt: r.created_at as number,
  updatedAt: r.updated_at as number,
  deleted: !!r.deleted,
  serverVersion: (r.server_version ?? null) as number | null,
  dirty: !!r.dirty,
  syncedAt: (r.synced_at ?? null) as number | null,
});

export const rowToTrip = (r: Row): Trip => ({
  ...syncFields(r),
  title: r.title,
  description: r.description ?? '',
  startDate: r.start_date ?? null,
  endDate: r.end_date ?? null,
  coverPhotoId: r.cover_photo_id ?? null,
});

export const rowToPhoto = (r: Row): Photo => ({
  ...syncFields(r),
  tripId: r.trip_id,
  localUri: r.local_uri ?? null,
  remoteUrl: r.remote_url ?? null,
  caption: r.caption ?? '',
  latitude: r.latitude ?? null,
  longitude: r.longitude ?? null,
  altitude: r.altitude ?? null,
  takenAt: r.taken_at,
  width: r.width ?? null,
  height: r.height ?? null,
});

export const rowToRoutePoint = (r: Row): RoutePoint => ({
  ...syncFields(r),
  tripId: r.trip_id,
  latitude: r.latitude,
  longitude: r.longitude,
  altitude: r.altitude ?? null,
  accuracy: r.accuracy ?? null,
  recordedAt: r.recorded_at,
});

/**
 * Column mapping between wire (camelCase) and table (snake_case) for each entity's
 * domain fields. Local-only fields (local_uri, dirty, server_version, synced_at) are excluded,
 * so they are never sent and never overwritten by the server.
 */
export const ENTITY_COLUMNS: Record<EntityName, Record<string, string>> = {
  trips: {
    title: 'title',
    description: 'description',
    startDate: 'start_date',
    endDate: 'end_date',
    coverPhotoId: 'cover_photo_id',
  },
  photos: {
    tripId: 'trip_id',
    remoteUrl: 'remote_url',
    caption: 'caption',
    latitude: 'latitude',
    longitude: 'longitude',
    altitude: 'altitude',
    takenAt: 'taken_at',
    width: 'width',
    height: 'height',
  },
  route_points: {
    tripId: 'trip_id',
    latitude: 'latitude',
    longitude: 'longitude',
    altitude: 'altitude',
    accuracy: 'accuracy',
    recordedAt: 'recorded_at',
  },
};

/** Builds the wire payload for a local row. */
export function rowToRemote(entity: EntityName, row: Row): RemoteRecord {
  const out: RemoteRecord = {
    id: row.id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deleted: !!row.deleted,
  };
  for (const [key, col] of Object.entries(ENTITY_COLUMNS[entity])) out[key] = row[col] ?? null;
  return out;
}
