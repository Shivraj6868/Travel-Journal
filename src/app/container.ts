import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { openExpoDatabase } from '../db/expoAdapter';
import { migrate } from '../db/migrations';
import type { SqlDb } from '../db/types';
import * as outbox from '../db/repositories/outboxRepo';
import { JournalService } from '../domain/journalService';
import { SyncEngine, type SyncResult } from '../sync/SyncEngine';
import { SyncScheduler } from '../sync/SyncScheduler';
import { META_KEYS } from '../sync/keyValueStore';
import { MockBackend, type MockBackendState } from '../api/mockBackend';
import { MockRemoteApi } from '../api/mockRemoteApi';
import { HttpRemoteApi } from '../api/httpRemoteApi';
import type { RemoteApi } from '../api/types';
import { uploadFileBinary } from '../services/fileUploader';
import { notifySyncResult } from '../services/notifications';
import { useSettingsStore } from '../store/settingsStore';
import { useSyncStore } from '../store/syncStore';
import { useDataStore } from '../store/dataStore';

const MOCK_BACKEND_KEY = 'tj.mockBackend.v1';

export interface Container {
  db: SqlDb;
  journal: JournalService;
  engine: SyncEngine;
  scheduler: SyncScheduler;
  mockBackend: MockBackend;
  refreshCounts: () => Promise<void>;
  rebuildApi: () => void;
}

let initPromise: Promise<Container> | null = null;
let instance: Container | null = null;

async function loadMockBackend(): Promise<MockBackend> {
  let state: MockBackendState | undefined;
  try {
    const raw = await AsyncStorage.getItem(MOCK_BACKEND_KEY);
    if (raw) state = JSON.parse(raw);
  } catch {
    state = undefined;
  }
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  return new MockBackend(state, (s) => {
    // The local "cloud" persists too, so the demo survives app restarts.
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void AsyncStorage.setItem(MOCK_BACKEND_KEY, JSON.stringify(s)).catch(() => {}), 800);
  });
}

function buildApi(mockBackend: MockBackend): RemoteApi {
  const s = useSettingsStore.getState();
  if (s.apiMode === 'rest' && s.apiBaseUrl) {
    return new HttpRemoteApi({ baseURL: s.apiBaseUrl, uploadFile: uploadFileBinary });
  }
  return new MockRemoteApi({
    backend: mockBackend,
    isOnline: () => useSyncStore.getState().isOnline,
    failureRate: () => (useSettingsStore.getState().flakyServer ? 0.3 : 0),
    latencyMs: () => 150 + Math.random() * 350,
  });
}

/** Composition root. Safe to call repeatedly (and from the headless background task). */
export function initContainer(): Promise<Container> {
  if (!initPromise) {
    initPromise = (async () => {
      // Headless background launches start before React mounts: load persisted settings first so
      // the right backend (mock vs REST URL) is used.
      if (!useSettingsStore.persist.hasHydrated()) await useSettingsStore.persist.rehydrate();
      const db = await openExpoDatabase();
      await migrate(db);
      const mockBackend = await loadMockBackend();
      const engine = new SyncEngine({ db, api: buildApi(mockBackend), meta: AsyncStorage, log: (m, e) => console.log(`[sync] ${m}`, e ?? '') });

      const refreshCounts = async () => {
        const c = await outbox.counts(db);
        useSyncStore.getState().patch({ pending: c.pending, dead: c.dead });
      };

      const onResult = async (r: SyncResult) => {
        const lastSyncAt = Number(await AsyncStorage.getItem(META_KEYS.lastSyncAt)) || null;
        useSyncStore.getState().patch({
          status: r.outcome === 'offline' ? 'offline' : r.outcome === 'error' ? 'error' : 'idle',
          lastResult: r,
          lastSyncAt,
        });
        if (r.pulled > 0 || r.conflicts > 0 || r.pushed > 0) useDataStore.getState().bump();
        await refreshCounts();
        if (useSettingsStore.getState().notificationsEnabled && AppState.currentState !== 'active') {
          await notifySyncResult(r).catch(() => {});
        }
      };

      const scheduler = new SyncScheduler(engine, (r) => void onResult(r), () => useSyncStore.getState().patch({ status: 'syncing' }));
      const journal = new JournalService({
        db,
        onChange: () => {
          useDataStore.getState().bump();
          void refreshCounts();
          scheduler.schedule(); // debounced push of the new local change
        },
      });

      instance = {
        db,
        journal,
        engine,
        scheduler,
        mockBackend,
        refreshCounts,
        rebuildApi: () => engine.setApi(buildApi(mockBackend)),
      };
      await refreshCounts();
      useSyncStore.getState().patch({ lastSyncAt: Number(await AsyncStorage.getItem(META_KEYS.lastSyncAt)) || null });
      return instance;
    })();
    initPromise.catch(() => {
      initPromise = null;
    });
  }
  return initPromise;
}

export function getContainer(): Container {
  if (!instance) throw new Error('Container not initialised — call initContainer() first');
  return instance;
}
