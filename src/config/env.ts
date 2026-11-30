import Constants from 'expo-constants';

export type ApiMode = 'mock' | 'rest';

const extra = (Constants.expoConfig?.extra ?? {}) as { apiBaseUrl?: string };

/** Build-time defaults (EXPO_PUBLIC_* env vars or app.json extra). Users can override in Settings. */
export const ENV = {
  apiMode: (process.env.EXPO_PUBLIC_API_MODE === 'rest' ? 'rest' : 'mock') as ApiMode,
  apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL || extra.apiBaseUrl || '',
  syncIntervalMs: 60_000,
  routeFlushEvery: 5,
};
