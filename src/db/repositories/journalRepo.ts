import type { SqlDb } from '../types';
import { rowToPhoto, rowToRoutePoint, rowToTrip } from '../mappers';
import type { Photo, RoutePoint, Trip } from '../../types/models';

export interface TripSummary extends Trip {
  photoCount: number;
  pointCount: number;
}

export async function listTrips(db: SqlDb, search = ''): Promise<TripSummary[]> {
  const like = `%${search.trim()}%`;
  const rows = await db.all(
    `SELECT t.*,
       (SELECT COUNT(*) FROM photos p WHERE p.trip_id = t.id AND p.deleted = 0) AS photo_count,
       (SELECT COUNT(*) FROM route_points r WHERE r.trip_id = t.id AND r.deleted = 0) AS point_count
     FROM trips t
     WHERE t.deleted = 0 AND (t.title LIKE ? OR t.description LIKE ?)
     ORDER BY COALESCE(t.start_date, '') DESC, t.created_at DESC`,
    [like, like],
  );
  return rows.map((r) => ({ ...rowToTrip(r), photoCount: r.photo_count, pointCount: r.point_count }));
}

export async function getTrip(db: SqlDb, id: string): Promise<Trip | null> {
  const r = await db.first('SELECT * FROM trips WHERE id = ? AND deleted = 0', [id]);
  return r ? rowToTrip(r) : null;
}

export async function listPhotos(db: SqlDb, tripId?: string): Promise<Photo[]> {
  const rows = tripId
    ? await db.all('SELECT * FROM photos WHERE deleted = 0 AND trip_id = ? ORDER BY taken_at ASC', [tripId])
    : await db.all(
        `SELECT p.* FROM photos p JOIN trips t ON t.id = p.trip_id AND t.deleted = 0
         WHERE p.deleted = 0 ORDER BY p.taken_at ASC`,
      );
  return rows.map(rowToPhoto);
}

export async function getPhoto(db: SqlDb, id: string): Promise<Photo | null> {
  const r = await db.first('SELECT * FROM photos WHERE id = ? AND deleted = 0', [id]);
  return r ? rowToPhoto(r) : null;
}

export async function listRoutePoints(db: SqlDb, tripId?: string): Promise<RoutePoint[]> {
  const rows = tripId
    ? await db.all('SELECT * FROM route_points WHERE deleted = 0 AND trip_id = ? ORDER BY recorded_at ASC', [tripId])
    : await db.all(
        `SELECT r.* FROM route_points r JOIN trips t ON t.id = r.trip_id AND t.deleted = 0
         WHERE r.deleted = 0 ORDER BY r.trip_id, r.recorded_at ASC`,
      );
  return rows.map(rowToRoutePoint);
}

export async function stats(db: SqlDb) {
  const r = await db.first<{ trips: number; photos: number; points: number }>(
    `SELECT
       (SELECT COUNT(*) FROM trips WHERE deleted = 0) AS trips,
       (SELECT COUNT(*) FROM photos p JOIN trips t ON t.id = p.trip_id AND t.deleted = 0 WHERE p.deleted = 0) AS photos,
       (SELECT COUNT(*) FROM route_points r JOIN trips t ON t.id = r.trip_id AND t.deleted = 0 WHERE r.deleted = 0) AS points`,
  );
  return r ?? { trips: 0, photos: 0, points: 0 };
}

export async function clearAll(db: SqlDb) {
  await db.transaction(async (tx) => {
    await tx.exec('DELETE FROM trips; DELETE FROM photos; DELETE FROM route_points; DELETE FROM outbox;');
  });
}
