import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ENV, type ApiMode } from '../config/env';

export type ThemeMode = 'system' | 'light' | 'dark';

export interface SettingsState {
  themeMode: ThemeMode;
  apiMode: ApiMode;
  apiBaseUrl: string;
  /** Demo switch: behave as if the device had no connectivity. */
  simulateOffline: boolean;
  /** Demo switch: the mock server fails ~30% of requests (exercises retry/backoff). */
  flakyServer: boolean;
  notificationsEnabled: boolean;
  dailyReminder: boolean;
  backgroundSync: boolean;
  hydrated: boolean;
  set: (patch: Partial<Omit<SettingsState, 'set' | 'hydrated'>>) => void;
}

/** User preferences, persisted in AsyncStorage (relational data lives in SQLite). */
export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      themeMode: 'system',
      apiMode: ENV.apiMode,
      apiBaseUrl: ENV.apiBaseUrl,
      simulateOffline: false,
      flakyServer: false,
      notificationsEnabled: false,
      dailyReminder: false,
      backgroundSync: true,
      hydrated: false,
      set: (patch) => set(patch),
    }),
    {
      name: 'tj.settings',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ set: _s, hydrated: _h, ...rest }) => rest,
      onRehydrateStorage: () => () => useSettingsStore.setState({ hydrated: true }),
    },
  ),
);
