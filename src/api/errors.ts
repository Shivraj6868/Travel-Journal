/** No connectivity / timeout: abort the sync run without penalising ops (they'll retry on reconnect). */
export class NetworkError extends Error {
  readonly retryable = true;
  constructor(message = 'Network unavailable') {
    super(message);
    this.name = 'NetworkError';
  }
}

/** HTTP error response from the server. 5xx and 429 are retryable with backoff. */
export class ServerError extends Error {
  readonly status: number;
  constructor(status: number, message?: string) {
    super(message ?? `Server responded ${status}`);
    this.name = 'ServerError';
    this.status = status;
  }
  get retryable() {
    return this.status >= 500 || this.status === 429 || this.status === 408;
  }
}

/** Maps an Axios-style error to our error types (kept dependency-free for unit testing). */
export function classifyHttpError(err: any): Error {
  if (err instanceof NetworkError || err instanceof ServerError) return err;
  if (err?.response?.status) {
    const msg = err.response.data?.error ?? err.message;
    return new ServerError(err.response.status, msg);
  }
  // Axios: request made but no response (offline, DNS, timeout ECONNABORTED, ERR_NETWORK).
  if (err?.request || err?.code === 'ECONNABORTED' || err?.code === 'ERR_NETWORK' || err?.message === 'Network Error') {
    return new NetworkError(err?.message || 'Network unavailable');
  }
  return err instanceof Error ? err : new Error(String(err));
}
