import { MockBackend } from '../src/api/mockBackend';
import { MockRemoteApi } from '../src/api/mockRemoteApi';
import { NetworkError, ServerError, classifyHttpError } from '../src/api/errors';

const trip = (id: string, updatedAt: number, title = 'T') => ({ id, updatedAt, deleted: false, title });

describe('MockBackend protocol', () => {
  it('applies, dedupes, and versions writes', () => {
    const b = new MockBackend();
    const [r1] = b.push('c', [{ opId: 'o1', entity: 'trips', entityId: 'a', type: 'upsert', data: trip('a', 10) }]);
    expect(r1).toMatchObject({ status: 'applied', record: { version: 1 } });
    const [r2] = b.push('c', [{ opId: 'o1', entity: 'trips', entityId: 'a', type: 'upsert', data: trip('a', 10) }]);
    expect(r2.status).toBe('duplicate');
    expect(b.state.seq).toBe(1);
  });

  it('rejects stale writes with conflict and accepts ties', () => {
    const b = new MockBackend();
    b.push('c', [{ opId: 'o1', entity: 'trips', entityId: 'a', type: 'upsert', data: trip('a', 10, 'new') }]);
    const [stale] = b.push('c', [{ opId: 'o2', entity: 'trips', entityId: 'a', type: 'upsert', data: trip('a', 5, 'old') }]);
    expect(stale).toMatchObject({ status: 'conflict', record: { title: 'new' } });
    const [tie] = b.push('c', [{ opId: 'o3', entity: 'trips', entityId: 'a', type: 'delete', data: trip('a', 10) }]);
    expect(tie).toMatchObject({ status: 'applied', record: { deleted: true } });
  });

  it('validates input', () => {
    const b = new MockBackend();
    const res = b.push('c', [
      { opId: '1', entity: 'nope' as any, entityId: 'a', type: 'upsert', data: trip('a', 1) },
      { opId: '2', entity: 'trips', entityId: 'a', type: 'upsert', data: trip('b', 1) },
      { opId: '3', entity: 'trips', entityId: 'a', type: 'upsert', data: { id: 'a', deleted: false } as any },
      { opId: '4', entity: 'trips', entityId: 'a', type: 'upsert', data: trip('a', 1, ' ') },
      { opId: '5', entity: 'photos', entityId: 'a', type: 'upsert', data: trip('a', 1) },
    ]);
    expect(res.map((r) => r.error)).toEqual([
      'Unknown entity nope', 'Record id mismatch', 'updatedAt is required', 'title is required', 'tripId is required',
    ]);
  });

  it('pages pull results by version and persists via onMutate', () => {
    let saved = 0;
    const b = new MockBackend(undefined, () => saved++);
    for (let i = 0; i < 5; i++) b.push('c', [{ opId: `o${i}`, entity: 'trips', entityId: `t${i}`, type: 'upsert', data: trip(`t${i}`, i) }]);
    const p1 = b.pull(0, 2);
    expect(p1).toMatchObject({ cursor: 2, hasMore: true });
    const p3 = b.pull(4, 2);
    expect(p3).toMatchObject({ cursor: 5, hasMore: false });
    expect(b.pull(5, 2)).toEqual({ changes: [], cursor: 5, hasMore: false });
    expect(b.storeFile('p1', 'file:///x')).toBe('mock://photos/p1');
    expect(saved).toBe(6);
    expect(b.count('trips', true)).toBe(5);
  });
});

describe('MockRemoteApi', () => {
  it('simulates offline, failures and latency', async () => {
    let online = false;
    const api = new MockRemoteApi({ isOnline: () => online, latencyMs: () => 1 });
    await expect(api.pull(0, 10)).rejects.toBeInstanceOf(NetworkError);
    expect(await api.health()).toBe(false);
    online = true;
    expect(await api.health()).toBe(true);
    expect(await api.uploadPhoto('p', 'file:///a')).toBe('mock://photos/p');
    const flaky = new MockRemoteApi({ failureRate: () => 1, random: () => 0 });
    await expect(flaky.push('c', [])).rejects.toBeInstanceOf(ServerError);
  });
});

describe('classifyHttpError', () => {
  it('maps axios-style errors', () => {
    const s = classifyHttpError({ response: { status: 503, data: { error: 'down' } } }) as ServerError;
    expect(s).toBeInstanceOf(ServerError);
    expect(s.retryable).toBe(true);
    expect(s.message).toBe('down');
    expect((classifyHttpError({ response: { status: 422 }, message: 'x' }) as ServerError).retryable).toBe(false);
    expect(classifyHttpError({ request: {}, message: 'Network Error' })).toBeInstanceOf(NetworkError);
    expect(classifyHttpError({ code: 'ECONNABORTED' })).toBeInstanceOf(NetworkError);
    const n = new NetworkError();
    expect(classifyHttpError(n)).toBe(n);
    expect(classifyHttpError('weird').message).toBe('weird');
    const e = new Error('plain');
    expect(classifyHttpError(e)).toBe(e);
  });
});
