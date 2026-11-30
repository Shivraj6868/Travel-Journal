import { create } from 'zustand';
import type { SyncResult } from '../sync/SyncEngine';

export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error';

interface SyncState {
  deviceOnline: boolean;
  /** deviceOnline && !simulateOffline */
  isOnline: boolean;
  status: SyncStatus;
  pending: number;
  dead: number;
  lastSyncAt: number | null;
  lastResult: SyncResult | null;
  patch: (p: Partial<SyncState>) => void;
}

export const useSyncStore = create<SyncState>((set) => ({
  deviceOnline: true,
  isOnline: true,
  status: 'idle',
  pending: 0,
  dead: 0,
  lastSyncAt: null,
  lastResult: null,
  patch: (p) => set(p),
}));
