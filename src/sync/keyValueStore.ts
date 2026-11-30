/** Subset of the AsyncStorage API; AsyncStorage satisfies it directly. */
export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export class MemoryKeyValueStore implements KeyValueStore {
  data = new Map<string, string>();
  async getItem(k: string) {
    return this.data.has(k) ? this.data.get(k)! : null;
  }
  async setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  async removeItem(k: string) {
    this.data.delete(k);
  }
}

export const META_KEYS = {
  clientId: 'tj.sync.clientId',
  cursor: 'tj.sync.cursor',
  lastSyncAt: 'tj.sync.lastSyncAt',
} as const;
