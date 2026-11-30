/** @jest-environment node */
import { createTestDb, fakeClock } from './helpers/testDb';
import { JournalService } from '../src/domain/journalService';
import { SyncEngine } from '../src/sync/SyncEngine';
import { SyncScheduler } from '../src/sync/SyncScheduler';
import { MemoryKeyValueStore, META_KEYS } from '../src/sync/keyValueStore';
import { MockBackend } from '../src/api/mockBackend';
import { MockRemoteApi } from '../src/api/mockRemoteApi';
import { NetworkError, ServerError } from '../src/api/errors';
import type { PushOp, PushResult, RemoteApi } from '../src/api/types';
import * as outbox from '../src/db/repositories/outboxRepo';
import * as repo from '../src/db/repositories/journalRepo';

/** One simulated device: its own SQLite DB, outbox, metadata and network switch. */
async function makeDevice(backend: MockBackend, clock = fakeClock()) {
  const db = await createTestDb();
  let online = true;
  let failureRate = 0;
  let lostResponseRate = 0;
  const api = new MockRemoteApi({
    backend,
    isOnline: () => online,
    failureRate: () => failureRate,
    lostResponseRate: () => lostResponseRate,
    random: () => 0, // deterministic: any rate > 0 triggers
  });
  const meta = new MemoryKeyValueStore();
  const engine = new SyncEngine({ db, api, meta, now: clock.now, random: () => 0.5, batchSize: 3 });
  const journal = new JournalService({ db, now: clock.now });
  return {
    db, api, meta, engine, journal, clock,
    setOnline: (v: boolean) => (online = v),
    setFailureRate: (v: number) => (failureRate = v),
    setLostResponseRate: (v: number) => (lostResponseRate = v),
  };
}

describe('SyncEngine', () => {
  let backend: MockBackend;
  let dev: Awaited<ReturnType<typeof makeDevice>>;

  beforeEach(async () => {
    backend = new MockBackend();
    dev = await makeDevice(backend);
  });
  afterEach(() => dev.db.close());

  it('keeps working offline and pushes everything on reconnect', async () => {
    dev.setOnline(false);
    const trip = await dev.journal.createTrip({ title: 'Offline trek' });
    await dev.journal.addPhoto({ tripId: trip.id, localUri: 'file:///p.jpg', latitude: 27.98, longitude: 86.92 });
    await dev.journal.addRoutePoints(trip.id, [1, 2, 3, 4].map((i) => ({ latitude: 27.9 + i / 1000, longitude: 86.9 })));

    const offline = await dev.engine.sync();
    expect(offline.outcome).toBe('offline');
    expect((await outbox.counts(dev.db)).pending).toBe(6);
    expect((await outbox.listAll(dev.db)).every((o) => o.attempts === 0)).toBe(true); // offline doesn't burn retries

    dev.setOnline(true);
    const r = await dev.engine.sync();
    // trip (creation + cover update coalesced into 1 op) + photo + 4 points
    expect(r).toMatchObject({ outcome: 'success', pushed: 6, failed: 0 });
    expect(await outbox.counts(dev.db)).toEqual({ pending: 0, dead: 0 });
    expect(backend.count('trips')).toBe(1);
    expect(backend.count('photos')).toBe(1);
    expect(backend.count('route_points')).toBe(4);
    const local = (await repo.getTrip(dev.db, trip.id))!;
    expect(local.dirty).toBe(false);
    expect(local.serverVersion).toBeGreaterThan(0);
    // photo file was uploaded before its metadata
    expect(backend.state.files[(await repo.listPhotos(dev.db))[0].id]).toBe('file:///p.jpg');
    expect((await repo.listPhotos(dev.db))[0].remoteUrl).toMatch(/^mock:\/\//);
  });

  it('never creates duplicates when a response is lost after the server applied it', async () => {
    const trip = await dev.journal.createTrip({ title: 'Lost ack' });
    dev.setLostResponseRate(1);
    expect((await dev.engine.sync()).outcome).toBe('offline');
    expect(backend.count('trips')).toBe(1); // server applied it
    expect((await outbox.counts(dev.db)).pending).toBe(1); // client still holds the op
    dev.setLostResponseRate(0);
    const r = await dev.engine.sync();
    expect(r.outcome).toBe('success');
    expect(backend.count('trips')).toBe(1);
    expect(backend.state.seq).toBe(1); // replay recognised as duplicate, not re-applied
    expect((await repo.getTrip(dev.db, trip.id))!.dirty).toBe(false);
  });

  it('does not lose an edit made while a push is in flight', async () => {
    const trip = await dev.journal.createTrip({ title: 'v1' });
    // Wrap the API so the user edits the trip in the middle of the push request.
    const inner = dev.api;
    let edited = false;
    const racing: RemoteApi = {
      kind: 'mock',
      push: async (cid: string, ops: PushOp[]) => {
        const res = await inner.push(cid, ops);
        if (!edited) {
          edited = true;
          dev.clock.advance(10);
          await dev.journal.updateTrip(trip.id, { title: 'v2' });
        }
        return res;
      },
      pull: (s, l) => inner.pull(s, l),
      uploadPhoto: (i, u) => inner.uploadPhoto(i, u),
      health: () => inner.health(),
    };
    dev.engine.setApi(racing);
    expect(dev.engine.api).toBe(racing);
    await dev.engine.sync();
    expect(backend.state.records.trips[trip.id].title).toBe('v2');
    expect(await outbox.counts(dev.db)).toEqual({ pending: 0, dead: 0 });
    expect((await repo.getTrip(dev.db, trip.id))!).toMatchObject({ title: 'v2', dirty: false });
  });

  it('pulls changes from another device and propagates deletes', async () => {
    const other = await makeDevice(backend);
    const t = await other.journal.createTrip({ title: 'From phone B' });
    await other.journal.addRoutePoints(t.id, [{ latitude: 1, longitude: 1 }]);
    await other.engine.sync();

    const r = await dev.engine.sync();
    expect(r.pulled).toBe(2);
    expect((await repo.listTrips(dev.db)).map((x) => x.title)).toEqual(['From phone B']);
    expect(await dev.meta.getItem(META_KEYS.cursor)).toBe(String(backend.state.seq));

    other.clock.advance(1000);
    await other.journal.deleteTrip(t.id);
    await other.engine.sync();
    await dev.engine.sync();
    expect(await repo.listTrips(dev.db)).toHaveLength(0);
    expect(await repo.listRoutePoints(dev.db)).toHaveLength(0);
    other.db.close();
  });

  it('does not re-apply its own writes when they echo back through pull', async () => {
    await dev.journal.createTrip({ title: 'Echo' });
    const r = await dev.engine.sync();
    expect(r.pushed).toBe(1);
    expect(r.pulled).toBe(0);
  });

  it('resolves conflicts last-write-wins: newer server record replaces a stale local edit', async () => {
    const trip = await dev.journal.createTrip({ title: 'Original' });
    await dev.engine.sync();
    dev.clock.advance(1000);
    await dev.journal.updateTrip(trip.id, { title: 'Stale local edit' });
    backend.remoteWrite('trips', { ...backend.state.records.trips[trip.id], title: 'Newer remote edit', updatedAt: dev.clock.now() + 5000 });
    const r = await dev.engine.sync();
    expect(r.conflicts).toBe(1);
    expect((await repo.getTrip(dev.db, trip.id))!).toMatchObject({ title: 'Newer remote edit', dirty: false });
    expect(await outbox.counts(dev.db)).toEqual({ pending: 0, dead: 0 });
  });

  it('resolves conflicts last-write-wins: newer local edit overwrites older server record', async () => {
    const trip = await dev.journal.createTrip({ title: 'Original' });
    await dev.engine.sync();
    backend.remoteWrite('trips', { ...backend.state.records.trips[trip.id], title: 'Older remote edit', updatedAt: dev.clock.now() + 1 });
    dev.clock.advance(5000);
    await dev.journal.updateTrip(trip.id, { title: 'Newer local edit' });
    const r = await dev.engine.sync();
    expect(r.conflicts).toBe(0);
    expect(backend.state.records.trips[trip.id].title).toBe('Newer local edit');
    expect((await repo.getTrip(dev.db, trip.id))!.title).toBe('Newer local edit');
  });

  it('pull skips rows with queued local changes (local change is pushed first)', async () => {
    const trip = await dev.journal.createTrip({ title: 'Mine' });
    await dev.engine.sync();
    // Push is failing (server 503) but pull works.
    const inner = dev.api;
    dev.engine.setApi({
      kind: 'mock',
      push: async () => { throw new ServerError(503); },
      pull: (s, l) => inner.pull(s, l),
      uploadPhoto: (i, u) => inner.uploadPhoto(i, u),
      health: async () => true,
    });
    dev.clock.advance(10);
    await dev.journal.updateTrip(trip.id, { title: 'Queued edit' });
    backend.remoteWrite('trips', { ...backend.state.records.trips[trip.id], title: 'Remote', updatedAt: 1 });
    const r = await dev.engine.sync();
    expect(r.outcome).toBe('partial');
    expect((await repo.getTrip(dev.db, trip.id))!.title).toBe('Queued edit');
    // Once the server recovers, the newer local edit wins and both sides converge.
    dev.engine.setApi(inner);
    dev.clock.advance(3_600_000);
    await dev.engine.sync();
    expect(backend.state.records.trips[trip.id].title).toBe('Queued edit');
  });

  it('backs off on server errors and marks ops dead after max attempts, without deleting them', async () => {
    await dev.journal.createTrip({ title: 'Flaky' });
    dev.setFailureRate(1);
    const r = await dev.engine.sync();
    expect(r.outcome).toBe('error'); // pull also hit the 503
    expect(r.failed).toBe(1);
    const [op] = await outbox.listAll(dev.db);
    expect(op.attempts).toBe(1);
    expect(op.nextAttemptAt).toBeGreaterThan(dev.clock.now());
    expect(op.lastError).toMatch(/Simulated server failure/);

    // Not retried before its backoff expires
    expect((await dev.engine.sync()).failed).toBe(0);

    for (let i = 0; i < 10; i++) {
      dev.clock.advance(60 * 60_000);
      await dev.engine.sync();
    }
    expect(await outbox.counts(dev.db)).toEqual({ pending: 0, dead: 1 });

    // User taps "Retry failed" once the server is healthy again
    dev.setFailureRate(0);
    await outbox.retryAll(dev.db, dev.clock.now());
    expect((await dev.engine.sync()).outcome).toBe('success');
    expect(backend.count('trips')).toBe(1);
  });

  it('revives a dead op when the entity is edited again', async () => {
    const trip = await dev.journal.createTrip({ title: 'x' });
    await dev.db.run(`UPDATE outbox SET status = 'dead', attempts = 8`);
    await dev.journal.updateTrip(trip.id, { title: 'y' });
    expect(await outbox.counts(dev.db)).toEqual({ pending: 1, dead: 0 });
  });

  it('marks individually rejected ops as failed while applying the rest', async () => {
    const good = await dev.journal.createTrip({ title: 'Good' });
    const bad = await dev.journal.createTrip({ title: 'Bad' });
    await dev.db.run(`UPDATE trips SET title = '' WHERE id = ?`, [bad.id]); // simulate corrupt row
    const r = await dev.engine.sync();
    expect(r).toMatchObject({ outcome: 'partial', pushed: 1, failed: 1 });
    expect(backend.state.records.trips[good.id]).toBeDefined();
    expect((await outbox.listAll(dev.db))[0].lastError).toBe('title is required');
  });

  it('handles non-retryable HTTP errors and missing results', async () => {
    await dev.journal.createTrip({ title: 'A' });
    const bad: RemoteApi = {
      kind: 'rest',
      push: async () => { throw new ServerError(400, 'Bad request'); },
      pull: async () => ({ changes: [], cursor: 0, hasMore: false }),
      uploadPhoto: async () => 'x',
      health: async () => true,
    };
    dev.engine.setApi(bad);
    expect((await dev.engine.sync()).failed).toBe(1);

    dev.clock.advance(3_600_000);
    dev.engine.setApi({ ...bad, push: async (): Promise<PushResult[]> => [] });
    expect((await dev.engine.sync())).toMatchObject({ outcome: 'partial', failed: 1 });
  });

  it('reports unexpected errors and recovers from photo upload failures', async () => {
    const trip = await dev.journal.createTrip({ title: 'P' });
    await dev.journal.addPhoto({ tripId: trip.id, localUri: 'file:///x.jpg' });
    const api: RemoteApi = {
      kind: 'rest',
      push: (c, o) => dev.api.push(c, o),
      pull: async () => { throw new Error('pull exploded'); },
      uploadPhoto: async () => { throw new Error('disk full'); },
      health: async () => true,
    };
    dev.engine.setApi(api);
    const r = await dev.engine.sync();
    expect(r.outcome).toBe('error');
    expect(r.error).toBe('pull exploded');
    const ops = await outbox.listAll(dev.db);
    expect(ops).toHaveLength(1);
    expect(ops[0].lastError).toMatch(/Photo upload failed: disk full/);

    dev.engine.setApi({ ...api, uploadPhoto: async () => { throw new NetworkError(); } });
    dev.clock.advance(3_600_000);
    expect((await dev.engine.sync()).outcome).toBe('offline');
  });

  it('pages through large pulls and resumes from the saved cursor', async () => {
    const other = await makeDevice(backend);
    const t = await other.journal.createTrip({ title: 'Long route' });
    await other.journal.addRoutePoints(t.id, Array.from({ length: 450 }, (_, i) => ({ latitude: 10 + i / 1e4, longitude: 10 })));
    await other.engine.sync();
    expect(backend.count('route_points')).toBe(450);

    const r = await dev.engine.sync(); // pullPageSize 200 -> 3 pages
    expect(r.pulled).toBe(451);
    expect(await repo.listRoutePoints(dev.db, t.id)).toHaveLength(450);

    await dev.engine.resetCursor();
    expect((await dev.engine.sync()).pulled).toBe(0); // full resync is a no-op when already up to date
    other.db.close();
  });

  it('runs one sync at a time; concurrent callers share the run', async () => {
    await dev.journal.createTrip({ title: 'once' });
    const [a, b] = await Promise.all([dev.engine.sync(), dev.engine.sync()]);
    expect(a).toBe(b);
    expect(dev.engine.isRunning).toBe(false);
    expect(backend.state.seq).toBe(1);
  });

  it('re-uploads everything (including tombstones) after switching to a fresh backend', async () => {
    const t = await dev.journal.createTrip({ title: 'Keep me' });
    await dev.journal.addPhoto({ tripId: t.id, localUri: 'file:///k.jpg' });
    const gone = await dev.journal.createTrip({ title: 'Deleted' });
    await dev.journal.deleteTrip(gone.id);
    await dev.engine.sync();

    const fresh = new MockBackend();
    dev.engine.setApi(new MockRemoteApi({ backend: fresh }));
    await dev.engine.resetCursor();
    await outbox.requeueAll(dev.db, dev.clock.now());
    expect((await outbox.counts(dev.db)).pending).toBe(3);
    const r = await dev.engine.sync();
    expect(r).toMatchObject({ outcome: 'success', pushed: 3, pulled: 0 });
    expect(fresh.count('trips')).toBe(1);
    expect(fresh.count('trips', true)).toBe(2);
    expect(fresh.state.files[(await repo.listPhotos(dev.db))[0].id]).toBe('file:///k.jpg'); // file re-uploaded
  });

  it('keeps a stable client id', async () => {
    const id = await dev.engine.getClientId();
    expect(await dev.engine.getClientId()).toBe(id);
  });
});

describe('SyncScheduler', () => {
  it('syncs on reconnect, debounces, and skips while offline', async () => {
    jest.useFakeTimers();
    const results: string[] = [];
    let starts = 0;
    const engine = { sync: jest.fn(async () => ({ outcome: 'success' } as any)) } as any;
    const s = new SyncScheduler(engine, (r) => results.push(r.outcome), () => starts++);

    s.setOnline(false);
    expect(s.isOnline).toBe(false);
    s.schedule(10);
    expect(await s.syncNow()).toBeNull();
    s.setOnline(true); // reconnect triggers a sync
    s.schedule(100);
    s.schedule(100); // debounced into one
    await jest.advanceTimersByTimeAsync(600);
    expect(engine.sync).toHaveBeenCalledTimes(1);

    s.startPeriodic(1000);
    await jest.advanceTimersByTimeAsync(1000);
    expect(engine.sync).toHaveBeenCalledTimes(2);
    s.dispose();
    await jest.advanceTimersByTimeAsync(5000);
    expect(engine.sync).toHaveBeenCalledTimes(2);
    expect(results).toEqual(['success', 'success']);
    expect(starts).toBe(2);
    jest.useRealTimers();
  });
});
