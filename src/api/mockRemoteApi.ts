import { MockBackend } from './mockBackend';
import { NetworkError, ServerError } from './errors';
import type { PullResponse, PushOp, PushResult, RemoteApi } from './types';

export interface MockRemoteApiOptions {
  backend?: MockBackend;
  /** Return false to simulate no connectivity. */
  isOnline?: () => boolean;
  /** Probability [0..1] of a simulated 503 per request (exercise retry/backoff). */
  failureRate?: () => number;
  /** Probability [0..1] that the server applies a push but the response is "lost". */
  lostResponseRate?: () => number;
  latencyMs?: () => number;
  random?: () => number;
}

/**
 * Local fallback "cloud": same protocol as the REST API, executed in-process.
 * Lets the app run end-to-end with zero setup and zero connectivity, while still exercising
 * the real outbox, retry and reconciliation code paths.
 */
export class MockRemoteApi implements RemoteApi {
  readonly kind = 'mock' as const;
  readonly backend: MockBackend;
  private opts: Required<Omit<MockRemoteApiOptions, 'backend'>>;

  constructor(options: MockRemoteApiOptions = {}) {
    this.backend = options.backend ?? new MockBackend();
    this.opts = {
      isOnline: options.isOnline ?? (() => true),
      failureRate: options.failureRate ?? (() => 0),
      lostResponseRate: options.lostResponseRate ?? (() => 0),
      latencyMs: options.latencyMs ?? (() => 0),
      random: options.random ?? Math.random,
    };
  }

  private async gate() {
    const ms = this.opts.latencyMs();
    if (ms > 0) await new Promise((r) => setTimeout(r, ms));
    if (!this.opts.isOnline()) throw new NetworkError('Simulated offline');
    if (this.opts.random() < this.opts.failureRate()) throw new ServerError(503, 'Simulated server failure');
  }

  async push(clientId: string, ops: PushOp[]): Promise<PushResult[]> {
    await this.gate();
    const results = this.backend.push(clientId, ops);
    if (this.opts.random() < this.opts.lostResponseRate()) throw new NetworkError('Simulated lost response');
    return results;
  }

  async pull(since: number, limit: number): Promise<PullResponse> {
    await this.gate();
    return this.backend.pull(since, limit);
  }

  async uploadPhoto(photoId: string, localUri: string): Promise<string> {
    await this.gate();
    return this.backend.storeFile(photoId, localUri);
  }

  async health() {
    try {
      await this.gate();
      return true;
    } catch {
      return false;
    }
  }
}
