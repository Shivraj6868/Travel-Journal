import { create } from 'zustand';

/**
 * A change counter bumped after every local write or applied pull. Data hooks re-query SQLite
 * when it changes — SQLite stays the single source of truth; no duplicated entity state in memory.
 */
interface DataState {
  version: number;
  bump: () => void;
}

export const useDataStore = create<DataState>((set) => ({
  version: 0,
  bump: () => set((s) => ({ version: s.version + 1 })),
}));
