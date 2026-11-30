/** @jest-environment node */
import { createTestDb, fakeClock } from './helpers/testDb';
import { JournalService, ValidationError } from '../src/domain/journalService';
import * as outbox from '../src/db/repositories/outboxRepo';
import * as repo from '../src/db/repositories/journalRepo';
import { migrate } from '../src/db/migrations';

describe('JournalService (offline writes + outbox)', () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let svc: JournalService;
  let changes: number;
  const clock = fakeClock();

  beforeEach(async () => {
    db = await createTestDb();
    changes = 0;
    svc = new JournalService({ db, now: clock.now, onChange: () => changes++ });
  });
  afterEach(() => db.close());

  it('migrations are idempotent', async () => {
    expect(await migrate(db)).toBe(1);
  });

  it('creates a trip and enqueues exactly one upsert in the same transaction', async () => {
    const trip = await svc.createTrip({ title: '  Goa Coast  ', startDate: '2026-12-01', endDate: '2026-12-05' });
    expect(trip.title).toBe('Goa Coast');
    expect(trip.dirty).toBe(true);
    expect(trip.serverVersion).toBeNull();
    const ops = await outbox.listAll(db);
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ entity: 'trips', entityId: trip.id, op: 'upsert' });
    expect(ops[0].payload.title).toBe('Goa Coast');
    expect(changes).toBe(1);
  });

  it('validates trip input', async () => {
    await expect(svc.createTrip({ title: '  ' })).rejects.toThrow(ValidationError);
    await expect(svc.createTrip({ title: 'x', startDate: '2026-13-01' })).rejects.toThrow('Start date');
    await expect(svc.createTrip({ title: 'x', endDate: 'nope' })).rejects.toThrow('End date');
    await expect(svc.createTrip({ title: 'x', startDate: '2026-02-02', endDate: '2026-02-01' })).rejects.toThrow('before');
    await expect(svc.updateTrip('missing', { title: 'y' })).rejects.toThrow('not found');
    expect(await outbox.listAll(db)).toHaveLength(0);
  });

  it('coalesces repeated edits into one op with a fresh idempotency key', async () => {
    const trip = await svc.createTrip({ title: 'A' });
    const [first] = await outbox.listAll(db);
    await svc.updateTrip(trip.id, { title: 'B' });
    await svc.updateTrip(trip.id, { description: 'notes' });
    const ops = await outbox.listAll(db);
    expect(ops).toHaveLength(1);
    expect(ops[0].seq).toBe(first.seq); // queue position preserved
    expect(ops[0].opId).not.toBe(first.opId);
    expect(ops[0].payload).toMatchObject({ title: 'B', description: 'notes' });
  });

  it('adds geo-tagged photos, sets the cover, and ignores invalid coordinates', async () => {
    const trip = await svc.createTrip({ title: 'T' });
    const p1 = await svc.addPhoto({ tripId: trip.id, localUri: 'file:///a.jpg', latitude: 15.5, longitude: 73.8, caption: ' beach ' });
    const p2 = await svc.addPhoto({ tripId: trip.id, localUri: 'file:///b.jpg', latitude: 999, longitude: 0 });
    expect(p1.caption).toBe('beach');
    expect(p2.latitude).toBeNull();
    expect((await repo.getTrip(db, trip.id))!.coverPhotoId).toBe(p1.id);
    await expect(svc.addPhoto({ tripId: 'nope', localUri: 'x' })).rejects.toThrow('Trip not found');

    await svc.deletePhoto(p1.id);
    expect((await repo.getTrip(db, trip.id))!.coverPhotoId).toBe(p2.id);
    expect(await repo.listPhotos(db, trip.id)).toHaveLength(1);
    await svc.deletePhoto('does-not-exist'); // no-op
  });

  it('updates photo caption/location with validation', async () => {
    const trip = await svc.createTrip({ title: 'T' });
    const p = await svc.addPhoto({ tripId: trip.id, localUri: 'file:///a.jpg' });
    const u = await svc.updatePhoto(p.id, { caption: 'sunset', latitude: 1, longitude: 2 });
    expect(u).toMatchObject({ caption: 'sunset', latitude: 1, longitude: 2 });
    await expect(svc.updatePhoto(p.id, { latitude: 100 })).rejects.toThrow('Invalid coordinates');
    await expect(svc.updatePhoto('missing', {})).rejects.toThrow('not found');
  });

  it('records route points and computes listing stats', async () => {
    const trip = await svc.createTrip({ title: 'Hike' });
    const pts = await svc.addRoutePoints(trip.id, [
      { latitude: 1, longitude: 1 },
      { latitude: 1.001, longitude: 1.001 },
      { latitude: NaN, longitude: 0 },
    ]);
    expect(pts).toHaveLength(2);
    expect(await svc.addRoutePoints(trip.id, [])).toEqual([]);
    const [summary] = await repo.listTrips(db);
    expect(summary).toMatchObject({ pointCount: 2, photoCount: 0 });
    expect(await repo.stats(db)).toEqual({ trips: 1, photos: 0, points: 2 });
    expect(await repo.listRoutePoints(db)).toHaveLength(2);
    await svc.clearRoute(trip.id);
    expect(await repo.listRoutePoints(db, trip.id)).toHaveLength(0);
  });

  it('soft-deletes a trip with all children and queues tombstones', async () => {
    const trip = await svc.createTrip({ title: 'Gone' });
    await svc.addPhoto({ tripId: trip.id, localUri: 'file:///a.jpg' });
    await svc.addRoutePoints(trip.id, [{ latitude: 1, longitude: 1 }]);
    await svc.deleteTrip(trip.id);
    expect(await repo.listTrips(db)).toHaveLength(0);
    expect(await repo.listPhotos(db)).toHaveLength(0);
    const ops = await outbox.listAll(db);
    expect(ops.map((o) => o.op)).toEqual(['delete', 'delete', 'delete']);
    expect(ops.every((o) => o.payload.deleted === true)).toBe(true);
  });

  it('searches trips and clears all data', async () => {
    await svc.createTrip({ title: 'Kyoto temples' });
    await svc.createTrip({ title: 'Lisbon', description: 'trams and tiles' });
    expect(await repo.listTrips(db, 'kyoto')).toHaveLength(1);
    expect(await repo.listTrips(db, 'tram')).toHaveLength(1);
    await repo.clearAll(db);
    expect(await repo.listTrips(db)).toHaveLength(0);
    expect(await outbox.counts(db)).toEqual({ pending: 0, dead: 0 });
  });

  it('rolls back the row if the transaction fails (no orphan writes)', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.run(`INSERT INTO trips (id, title, created_at, updated_at) VALUES ('x', 't', 1, 1)`);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await db.first(`SELECT * FROM trips WHERE id = 'x'`)).toBeNull();
  });
});
