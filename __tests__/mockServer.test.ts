/** @jest-environment node */
import type { AddressInfo } from 'node:net';
import { createServer } from '../mock-server/server';
import { HttpRemoteApi } from '../src/api/httpRemoteApi';
import { NetworkError, ServerError } from '../src/api/errors';

describe('mock REST server + Axios HttpRemoteApi (real HTTP)', () => {
  let close: () => Promise<void>;
  let baseURL: string;

  beforeEach(async () => {
    const { server } = createServer({ dataDir: null, log: false });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    close = () => new Promise((r) => server.close(() => r()));
  });
  afterEach(() => close());

  it('pushes idempotently and pulls over HTTP', async () => {
    const api = new HttpRemoteApi({ baseURL, getAuthToken: () => 'token' });
    expect(await api.health()).toBe(true);
    const op = { opId: 'op-1', entity: 'trips' as const, entityId: 't1', type: 'upsert' as const, data: { id: 't1', updatedAt: 5, deleted: false, title: 'Hello' } };
    expect((await api.push('client', [op]))[0].status).toBe('applied');
    expect((await api.push('client', [op]))[0].status).toBe('duplicate');
    const page = await api.pull(0, 10);
    expect(page.changes).toHaveLength(1);
    expect(page.changes[0].record.title).toBe('Hello');
  });

  it('maps HTTP failures to typed errors', async () => {
    const api = new HttpRemoteApi({ baseURL });
    await expect(api.http.post('/sync/push', { nope: true })).rejects.toBeInstanceOf(ServerError);
    await expect(api.uploadPhoto('p', 'file:///x')).rejects.toThrow('No file uploader configured');
    const dead = new HttpRemoteApi({ baseURL: 'http://127.0.0.1:1', timeoutMs: 1000 });
    await expect(dead.pull(0, 1)).rejects.toBeInstanceOf(NetworkError);
    expect(await dead.health()).toBe(false);
  });

  it('uploads photos through the injected uploader', async () => {
    const api = new HttpRemoteApi({
      baseURL,
      getAuthToken: () => 'tkn',
      uploadFile: async (url, _uri, headers) => {
        const res = await fetch(url, { method: 'PUT', body: Buffer.from('fake-jpeg'), headers });
        return (await res.json()).url;
      },
    });
    const url = await api.uploadPhoto('photo-1', 'file:///a.jpg');
    expect(url).toBe(`${baseURL}/files/photo-1`);
    const img = await fetch(url);
    expect(await img.text()).toBe('fake-jpeg');
  });
});
