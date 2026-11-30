import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { getContainer } from '../app/container';
import { ENV } from '../config/env';
import { useSettingsStore } from '../store/settingsStore';
import { useSyncStore } from '../store/syncStore';
import * as outbox from '../db/repositories/outboxRepo';
import { setBackgroundSyncEnabled } from '../services/backgroundSync';
import { cancelDailyReminder, scheduleDailyReminder } from '../services/notifications';

/**
 * React Native glue for the sync scheduler:
 *  - NetInfo: offline -> online transition triggers an immediate reconcile
 *  - AppState: returning to foreground triggers a sync
 *  - periodic sync while online, plus OS background task registration
 *  - backend switch (mock <-> REST): rebuild the API client and re-queue local data
 */
export function useSyncLifecycle() {
  const simulateOffline = useSettingsStore((s) => s.simulateOffline);
  const apiMode = useSettingsStore((s) => s.apiMode);
  const apiBaseUrl = useSettingsStore((s) => s.apiBaseUrl);
  const backgroundSync = useSettingsStore((s) => s.backgroundSync);
  const notificationsEnabled = useSettingsStore((s) => s.notificationsEnabled);
  const dailyReminder = useSettingsStore((s) => s.dailyReminder);
  const deviceOnline = useSyncStore((s) => s.deviceOnline);
  const firstBackend = useRef(true);

  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => {
      // isInternetReachable is null while unknown; only treat explicit false as offline.
      const online = !!state.isConnected && state.isInternetReachable !== false;
      useSyncStore.getState().patch({ deviceOnline: online });
    });
    return unsub;
  }, []);

  useEffect(() => {
    const isOnline = deviceOnline && !simulateOffline;
    useSyncStore.getState().patch({ isOnline, status: isOnline ? useSyncStore.getState().status === 'offline' ? 'idle' : useSyncStore.getState().status : 'offline' });
    getContainer().scheduler.setOnline(isOnline);
  }, [deviceOnline, simulateOffline]);

  useEffect(() => {
    const { scheduler } = getContainer();
    scheduler.schedule(300); // initial sync on launch
    scheduler.startPeriodic(ENV.syncIntervalMs);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') scheduler.schedule(0);
    });
    return () => {
      sub.remove();
      scheduler.stopPeriodic();
    };
  }, []);

  useEffect(() => {
    const c = getContainer();
    c.rebuildApi();
    if (firstBackend.current) {
      firstBackend.current = false;
      return;
    }
    // New backend has never seen this device's data: reset the pull cursor and re-upload.
    void (async () => {
      await c.engine.resetCursor();
      await outbox.requeueAll(c.db, Date.now());
      await c.refreshCounts();
      c.scheduler.schedule(0);
    })();
  }, [apiMode, apiBaseUrl]);

  useEffect(() => {
    void setBackgroundSyncEnabled(backgroundSync);
  }, [backgroundSync]);

  useEffect(() => {
    if (notificationsEnabled && dailyReminder) void scheduleDailyReminder().catch(() => {});
    else void cancelDailyReminder();
  }, [notificationsEnabled, dailyReminder]);
}
