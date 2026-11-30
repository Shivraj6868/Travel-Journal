import type { SqlDb } from '../db/types';
import { enqueue } from '../db/repositories/outboxRepo';
import { getRemotePayload } from '../db/repositories/entityRepo';
import * as repo from '../db/repositories/journalRepo';
import type { EntityName, Photo, RoutePoint, Trip } from '../types/models';
import { isValidCoordinate } from '../utils/geo';
import { isValidISODate } from '../utils/date';
import { uuid } from '../utils/uuid';

export interface TripInput {
  title: string;
  description?: string;
  startDate?: string | null;
  endDate?: string | null;
}

export interface PhotoInput {
  tripId: string;
  localUri: string;
  caption?: string;
  latitude?: number | null;
  longitude?: number | null;
  altitude?: number | null;
  takenAt?: number;
  width?: number | null;
  height?: number | null;
}

export interface PointInput {
  latitude: number;
  longitude: number;
  altitude?: number | null;
  accuracy?: number | null;
  recordedAt?: number;
}

export class ValidationError extends Error {}

export interface JournalServiceDeps {
  db: SqlDb;
  now?: () => number;
  /** Called after every committed local write (UI refresh + debounced sync). */
  onChange?: () => void;
}

/**
 * All local writes go through here. Every mutation writes the row AND its outbox entry in a
 * single transaction — the core offline-first guarantee: the UI never waits on the network,
 * and nothing written locally can be lost before it is synced.
 */
export class JournalService {
  private db: SqlDb;
  private now: () => number;
  private onChange: () => void;

  constructor({ db, now = Date.now, onChange = () => {} }: JournalServiceDeps) {
    this.db = db;
    this.now = now;
    this.onChange = onChange;
  }

  /** Monotonic per-process timestamp so two quick edits never share updatedAt (keeps LWW strict). */
  private lastTs = 0;
  private ts(): number {
    const t = Math.max(this.now(), this.lastTs + 1);
    this.lastTs = t;
    return t;
  }

  private async track(tx: SqlDb, entity: EntityName, id: string, op: 'upsert' | 'delete', now: number) {
    const payload = await getRemotePayload(tx, entity, id);
    if (payload) await enqueue(tx, entity, id, op, payload, now);
  }

  private validateTrip(input: TripInput) {
    if (!input.title || !input.title.trim()) throw new ValidationError('Trip title is required');
    if (input.startDate && !isValidISODate(input.startDate)) throw new ValidationError('Start date must be YYYY-MM-DD');
    if (input.endDate && !isValidISODate(input.endDate)) throw new ValidationError('End date must be YYYY-MM-DD');
    if (input.startDate && input.endDate && input.endDate < input.startDate)
      throw new ValidationError('End date is before start date');
  }

  async createTrip(input: TripInput): Promise<Trip> {
    this.validateTrip(input);
    const id = uuid();
    const now = this.ts();
    await this.db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO trips (id, title, description, start_date, end_date, created_at, updated_at, dirty)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
        [id, input.title.trim(), input.description?.trim() ?? '', input.startDate || null, input.endDate || null, now, now],
      );
      await this.track(tx, 'trips', id, 'upsert', now);
    });
    this.onChange();
    return (await repo.getTrip(this.db, id))!;
  }

  async updateTrip(id: string, patch: Partial<TripInput> & { coverPhotoId?: string | null }): Promise<Trip> {
    const current = await repo.getTrip(this.db, id);
    if (!current) throw new ValidationError('Trip not found');
    const merged = {
      title: patch.title ?? current.title,
      description: patch.description ?? current.description,
      startDate: patch.startDate !== undefined ? patch.startDate : current.startDate,
      endDate: patch.endDate !== undefined ? patch.endDate : current.endDate,
      coverPhotoId: patch.coverPhotoId !== undefined ? patch.coverPhotoId : current.coverPhotoId,
    };
    this.validateTrip(merged);
    const now = this.ts();
    await this.db.transaction(async (tx) => {
      await tx.run(
        `UPDATE trips SET title = ?, description = ?, start_date = ?, end_date = ?, cover_photo_id = ?,
                updated_at = ?, dirty = 1 WHERE id = ?`,
        [merged.title.trim(), merged.description.trim(), merged.startDate || null, merged.endDate || null, merged.coverPhotoId, now, id],
      );
      await this.track(tx, 'trips', id, 'upsert', now);
    });
    this.onChange();
    return (await repo.getTrip(this.db, id))!;
  }

  /** Soft-deletes the trip and its children (tombstones sync so other devices delete too). */
  async deleteTrip(id: string): Promise<void> {
    const now = this.ts();
    await this.db.transaction(async (tx) => {
      const children = await tx.all<{ entity: EntityName; id: string }>(
        `SELECT 'photos' AS entity, id FROM photos WHERE trip_id = ? AND deleted = 0
         UNION ALL SELECT 'route_points' AS entity, id FROM route_points WHERE trip_id = ? AND deleted = 0`,
        [id, id],
      );
      for (const c of children) {
        await tx.run(`UPDATE ${c.entity} SET deleted = 1, updated_at = ?, dirty = 1 WHERE id = ?`, [now, c.id]);
        await this.track(tx, c.entity, c.id, 'delete', now);
      }
      await tx.run('UPDATE trips SET deleted = 1, updated_at = ?, dirty = 1 WHERE id = ?', [now, id]);
      await this.track(tx, 'trips', id, 'delete', now);
    });
    this.onChange();
  }

  async addPhoto(input: PhotoInput): Promise<Photo> {
    if (!(await repo.getTrip(this.db, input.tripId))) throw new ValidationError('Trip not found');
    const coord = { latitude: input.latitude ?? NaN, longitude: input.longitude ?? NaN };
    const hasCoord = isValidCoordinate(coord);
    const id = uuid();
    const now = this.ts();
    await this.db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO photos (id, trip_id, local_uri, caption, latitude, longitude, altitude, taken_at,
                             width, height, created_at, updated_at, dirty)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          id, input.tripId, input.localUri, input.caption?.trim() ?? '',
          hasCoord ? coord.latitude : null, hasCoord ? coord.longitude : null, input.altitude ?? null,
          input.takenAt ?? now, input.width ?? null, input.height ?? null, now, now,
        ],
      );
      await this.track(tx, 'photos', id, 'upsert', now);
      // First photo becomes the trip cover.
      const trip = await tx.first('SELECT cover_photo_id FROM trips WHERE id = ?', [input.tripId]);
      if (trip && !trip.cover_photo_id) {
        await tx.run('UPDATE trips SET cover_photo_id = ?, updated_at = ?, dirty = 1 WHERE id = ?', [id, now, input.tripId]);
        await this.track(tx, 'trips', input.tripId, 'upsert', now);
      }
    });
    this.onChange();
    return (await repo.getPhoto(this.db, id))!;
  }

  async updatePhoto(id: string, patch: { caption?: string; latitude?: number | null; longitude?: number | null }): Promise<Photo> {
    const current = await repo.getPhoto(this.db, id);
    if (!current) throw new ValidationError('Photo not found');
    const lat = patch.latitude !== undefined ? patch.latitude : current.latitude;
    const lng = patch.longitude !== undefined ? patch.longitude : current.longitude;
    if ((lat != null || lng != null) && !isValidCoordinate({ latitude: lat ?? NaN, longitude: lng ?? NaN }))
      throw new ValidationError('Invalid coordinates');
    const now = this.ts();
    await this.db.transaction(async (tx) => {
      await tx.run('UPDATE photos SET caption = ?, latitude = ?, longitude = ?, updated_at = ?, dirty = 1 WHERE id = ?', [
        (patch.caption ?? current.caption).trim(), lat, lng, now, id,
      ]);
      await this.track(tx, 'photos', id, 'upsert', now);
    });
    this.onChange();
    return (await repo.getPhoto(this.db, id))!;
  }

  async deletePhoto(id: string): Promise<void> {
    const now = this.ts();
    await this.db.transaction(async (tx) => {
      const photo = await tx.first('SELECT trip_id FROM photos WHERE id = ?', [id]);
      if (!photo) return;
      await tx.run('UPDATE photos SET deleted = 1, updated_at = ?, dirty = 1 WHERE id = ?', [now, id]);
      await this.track(tx, 'photos', id, 'delete', now);
      const trip = await tx.first('SELECT cover_photo_id FROM trips WHERE id = ?', [photo.trip_id]);
      if (trip?.cover_photo_id === id) {
        const next = await tx.first(
          'SELECT id FROM photos WHERE trip_id = ? AND deleted = 0 ORDER BY taken_at ASC LIMIT 1',
          [photo.trip_id],
        );
        await tx.run('UPDATE trips SET cover_photo_id = ?, updated_at = ?, dirty = 1 WHERE id = ?', [next?.id ?? null, now, photo.trip_id]);
        await this.track(tx, 'trips', photo.trip_id, 'upsert', now);
      }
    });
    this.onChange();
  }

  /** Appends GPS points to a trip route (batched in one transaction for live tracking). */
  async addRoutePoints(tripId: string, points: PointInput[]): Promise<RoutePoint[]> {
    const valid = points.filter((p) => isValidCoordinate(p));
    if (!valid.length) return [];
    if (!(await repo.getTrip(this.db, tripId))) throw new ValidationError('Trip not found');
    const ids: string[] = [];
    await this.db.transaction(async (tx) => {
      for (const p of valid) {
        const id = uuid();
        const now = this.ts();
        ids.push(id);
        await tx.run(
          `INSERT INTO route_points (id, trip_id, latitude, longitude, altitude, accuracy, recorded_at, created_at, updated_at, dirty)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [id, tripId, p.latitude, p.longitude, p.altitude ?? null, p.accuracy ?? null, p.recordedAt ?? now, now, now],
        );
        await this.track(tx, 'route_points', id, 'upsert', now);
      }
    });
    this.onChange();
    const all = await repo.listRoutePoints(this.db, tripId);
    return all.filter((p) => ids.includes(p.id));
  }

  async clearRoute(tripId: string): Promise<void> {
    const now = this.ts();
    await this.db.transaction(async (tx) => {
      const pts = await tx.all<{ id: string }>('SELECT id FROM route_points WHERE trip_id = ? AND deleted = 0', [tripId]);
      for (const p of pts) {
        await tx.run('UPDATE route_points SET deleted = 1, updated_at = ?, dirty = 1 WHERE id = ?', [now, p.id]);
        await this.track(tx, 'route_points', p.id, 'delete', now);
      }
    });
    this.onChange();
  }
}
