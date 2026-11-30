/**
 * Zero-dependency REST server implementing the TravelJournal sync contract over real HTTP,
 * so the Axios client can be exercised end-to-end from a phone on the same Wi-Fi.
 *
 *   npm run mock-server            # listens on 0.0.0.0:4000
 *   PORT=5000 npm run mock-server
 *   FAIL_RATE=0.3 npm run mock-server   # inject 503s to watch retries/backoff
 *
 * Endpoints: GET /health, POST /sync/push, GET /sync/pull?since=&limit=,
 *            PUT /photos/:id/file, GET /files/:id, GET /debug/summary
 */
import { createServer as createHttpServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync, createReadStream } from 'node:fs';
import { join } from 'node:path';
import { networkInterfaces } from 'node:os';
import { MockBackend, type MockBackendState } from '../src/api/mockBackend';

export interface ServerOptions {
  dataDir?: string | null; // null = in-memory only
  failRate?: number;
  log?: boolean;
}

function readBody(req: IncomingMessage, limit = 25 * 1024 * 1024): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('Payload too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(body));
}

export function createServer({ dataDir = join(__dirname, 'data'), failRate = 0, log = true }: ServerOptions = {}): { server: Server; backend: MockBackend } {
  let initial: MockBackendState | undefined;
  const dbFile = dataDir ? join(dataDir, 'db.json') : null;
  const filesDir = dataDir ? join(dataDir, 'files') : null;
  if (dataDir) {
    mkdirSync(filesDir!, { recursive: true });
    if (existsSync(dbFile!)) initial = JSON.parse(readFileSync(dbFile!, 'utf8'));
  }
  let saveTimer: NodeJS.Timeout | null = null;
  const backend = new MockBackend(initial, (s) => {
    if (!dbFile) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => writeFileSync(dbFile, JSON.stringify(s)), 200);
  });
  const memFiles = new Map<string, Buffer>();

  const server = createHttpServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const started = Date.now();
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,PUT' });
        return res.end();
      }
      if (url.pathname === '/health') return send(res, 200, { ok: true, seq: backend.state.seq });
      if (failRate > 0 && Math.random() < failRate) return send(res, 503, { error: 'Injected failure (FAIL_RATE)' });

      if (req.method === 'POST' && url.pathname === '/sync/push') {
        const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
        if (!Array.isArray(body.ops)) return send(res, 400, { error: 'ops[] required' });
        return send(res, 200, { results: backend.push(String(body.clientId ?? 'unknown'), body.ops) });
      }
      if (req.method === 'GET' && url.pathname === '/sync/pull') {
        const since = Math.max(0, Number(url.searchParams.get('since') ?? 0) || 0);
        const limit = Math.min(1000, Math.max(1, Number(url.searchParams.get('limit') ?? 200) || 200));
        return send(res, 200, backend.pull(since, limit));
      }
      const upload = url.pathname.match(/^\/photos\/([\w-]+)\/file$/);
      if (req.method === 'PUT' && upload) {
        const id = upload[1];
        const bytes = await readBody(req);
        if (filesDir) writeFileSync(join(filesDir, `${id}.jpg`), bytes);
        else memFiles.set(id, bytes);
        backend.storeFile(id, `${id}.jpg`);
        return send(res, 200, { url: `http://${req.headers.host}/files/${id}` });
      }
      const file = url.pathname.match(/^\/files\/([\w-]+)$/);
      if (req.method === 'GET' && file) {
        const p = filesDir ? join(filesDir, `${file[1]}.jpg`) : null;
        if (p && existsSync(p)) {
          res.writeHead(200, { 'Content-Type': 'image/jpeg' });
          return createReadStream(p).pipe(res);
        }
        const mem = memFiles.get(file[1]);
        if (mem) {
          res.writeHead(200, { 'Content-Type': 'image/jpeg' });
          return res.end(mem);
        }
        return send(res, 404, { error: 'Not found' });
      }
      if (url.pathname === '/debug/summary') {
        return send(res, 200, {
          seq: backend.state.seq,
          trips: backend.count('trips'),
          photos: backend.count('photos'),
          routePoints: backend.count('route_points'),
          titles: Object.values(backend.state.records.trips).filter((t) => !t.deleted).map((t) => t.title),
        });
      }
      return send(res, 404, { error: 'Not found' });
    } catch (e: any) {
      return send(res, e instanceof SyntaxError ? 400 : 500, { error: e?.message ?? 'Internal error' });
    } finally {
      if (log) console.log(`${req.method} ${url.pathname}${url.search} -> ${res.statusCode} (${Date.now() - started}ms)`);
    }
  });
  return { server, backend };
}

if (require.main === module) {
  const port = Number(process.env.PORT ?? 4000);
  const { server } = createServer({ failRate: Number(process.env.FAIL_RATE ?? 0) });
  server.listen(port, '0.0.0.0', () => {
    const ips = Object.values(networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i!.address);
    console.log(`TravelJournal mock API listening on port ${port}`);
    for (const ip of ips) console.log(`  → in the app: Settings › Backend › REST base URL = http://${ip}:${port}`);
    console.log('  (Android emulator: http://10.0.2.2:' + port + ', iOS simulator: http://localhost:' + port + ')');
  });
}
