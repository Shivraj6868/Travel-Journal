export interface BackoffOptions {
  baseMs?: number;
  maxMs?: number;
  random?: () => number;
}

/**
 * Exponential backoff with "equal jitter": delay in [d/2, d], d = min(max, base * 2^attempt).
 * Jitter keeps many offline devices from hammering the server in lockstep on reconnect.
 */
export function backoffDelay(attempt: number, { baseMs = 2000, maxMs = 10 * 60_000, random = Math.random }: BackoffOptions = {}): number {
  const exp = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt));
  return Math.round(exp / 2 + (exp / 2) * random());
}
