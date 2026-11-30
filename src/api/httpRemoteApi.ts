import axios, { type AxiosInstance } from 'axios';
import { classifyHttpError } from './errors';
import type { PullResponse, PushOp, PushResult, RemoteApi } from './types';

export type FileUploader = (url: string, localUri: string, headers: Record<string, string>) => Promise<string>;

export interface HttpRemoteApiOptions {
  baseURL: string;
  timeoutMs?: number;
  getAuthToken?: () => Promise<string | null> | string | null;
  /** Native binary upload (injected so this module stays testable without expo-file-system). */
  uploadFile?: FileUploader;
  client?: AxiosInstance;
}

/** Axios implementation of the sync REST contract (see api/types.ts). */
export class HttpRemoteApi implements RemoteApi {
  readonly kind = 'rest' as const;
  readonly http: AxiosInstance;
  private opts: HttpRemoteApiOptions;

  constructor(opts: HttpRemoteApiOptions) {
    this.opts = opts;
    this.http =
      opts.client ??
      axios.create({
        baseURL: opts.baseURL.replace(/\/+$/, ''),
        timeout: opts.timeoutMs ?? 15_000,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      });
    this.http.interceptors.request.use(async (config) => {
      const token = await opts.getAuthToken?.();
      if (token) config.headers.set('Authorization', `Bearer ${token}`);
      return config;
    });
    this.http.interceptors.response.use(
      (r) => r,
      (err) => Promise.reject(classifyHttpError(err)),
    );
  }

  async push(clientId: string, ops: PushOp[]): Promise<PushResult[]> {
    // Batch-level idempotency header as well; per-op opIds give fine-grained dedupe.
    const { data } = await this.http.post<{ results: PushResult[] }>(
      '/sync/push',
      { clientId, ops },
      { headers: { 'Idempotency-Key': ops.map((o) => o.opId).join(',').slice(0, 512) } },
    );
    return data.results;
  }

  async pull(since: number, limit: number): Promise<PullResponse> {
    const { data } = await this.http.get<PullResponse>('/sync/pull', { params: { since, limit } });
    return data;
  }

  async uploadPhoto(photoId: string, localUri: string): Promise<string> {
    if (!this.opts.uploadFile) throw new Error('No file uploader configured');
    const token = await this.opts.getAuthToken?.();
    const url = `${this.http.defaults.baseURL}/photos/${encodeURIComponent(photoId)}/file`;
    try {
      return await this.opts.uploadFile(url, localUri, token ? { Authorization: `Bearer ${token}` } : {});
    } catch (e) {
      throw classifyHttpError(e);
    }
  }

  async health(): Promise<boolean> {
    try {
      await this.http.get('/health', { timeout: 4000 });
      return true;
    } catch {
      return false;
    }
  }
}
