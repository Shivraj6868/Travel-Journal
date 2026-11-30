import React, { useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { getContainer } from '../app/container';
import { Body, Button, Card, Chip, Eyebrow, Field, ToggleRow } from '../components/ui';
import { useSettingsStore, type ThemeMode } from '../store/settingsStore';
import { useSyncStore } from '../store/syncStore';
import { useDataStore } from '../store/dataStore';
import { useTheme } from '../theme/ThemeProvider';
import { timeAgo } from '../utils/date';
import * as outbox from '../db/repositories/outboxRepo';
import { clearAll } from '../db/repositories/journalRepo';
import { requestNotificationPermission } from '../services/notifications';
import { seedDemoData } from '../services/seed';
import { HttpRemoteApi } from '../api/httpRemoteApi';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ marginBottom: 20 }}>
      <Eyebrow>{title}</Eyebrow>
      <Card>{children}</Card>
    </View>
  );
}

export default function SettingsScreen() {
  const { colors } = useTheme();
  const s = useSettingsStore();
  const sync = useSyncStore();
  const [url, setUrl] = useState(s.apiBaseUrl);
  const [testing, setTesting] = useState(false);

  const themes: { mode: ThemeMode; label: string }[] = [
    { mode: 'system', label: 'System' },
    { mode: 'light', label: 'Light' },
    { mode: 'dark', label: 'Dark' },
  ];

  const toggleNotifications = async (v: boolean) => {
    if (v && !(await requestNotificationPermission())) {
      Alert.alert('Notifications blocked', 'Enable notifications for TravelJournal in system settings.');
      return;
    }
    s.set({ notificationsEnabled: v });
  };

  const applyRest = async () => {
    const trimmed = url.trim().replace(/\/+$/, '');
    if (!/^https?:\/\//.test(trimmed)) return Alert.alert('Invalid URL', 'Use http://<host>:<port>, e.g. http://192.168.1.20:4000');
    setTesting(true);
    const ok = await new HttpRemoteApi({ baseURL: trimmed }).health();
    setTesting(false);
    if (!ok) {
      Alert.alert('Server not reachable', 'Saved anyway — changes will stay queued until it responds.');
    }
    s.set({ apiMode: 'rest', apiBaseUrl: trimmed });
  };

  const retryFailed = async () => {
    const c = getContainer();
    await outbox.retryAll(c.db, Date.now());
    await c.refreshCounts();
    void c.scheduler.syncNow();
  };

  const fullResync = async () => {
    const c = getContainer();
    await c.engine.resetCursor();
    void c.scheduler.syncNow();
  };

  const wipe = () =>
    Alert.alert('Erase local data?', 'Deletes all trips on this device, including changes that have not synced yet. Synced data can be pulled again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Erase',
        style: 'destructive',
        onPress: async () => {
          const c = getContainer();
          await clearAll(c.db);
          await c.engine.resetCursor();
          await c.refreshCounts();
          useDataStore.getState().bump();
        },
      },
    ]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
      <Section title="Appearance">
        <Body muted size={13} style={{ marginBottom: 10 }}>Dark mode is easier on the eyes at night and on campsites.</Body>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {themes.map((t) => (
            <Chip key={t.mode} label={t.label} active={s.themeMode === t.mode} onPress={() => s.set({ themeMode: t.mode })} />
          ))}
        </View>
      </Section>

      <Section title="Sync">
        <Body style={{ fontWeight: '600' }}>
          {sync.isOnline ? (sync.status === 'syncing' ? 'Syncing…' : 'Online') : 'Offline'} · {sync.pending} pending · {sync.dead} failed
        </Body>
        <Body muted size={13}>
          Last sync {timeAgo(sync.lastSyncAt)}
          {sync.lastResult ? ` · ↑${sync.lastResult.pushed} ↓${sync.lastResult.pulled}${sync.lastResult.conflicts ? ` · ${sync.lastResult.conflicts} conflicts` : ''}` : ''}
        </Body>
        {sync.lastResult?.error ? <Body size={13} style={{ color: colors.danger }}>{sync.lastResult.error}</Body> : null}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
          <Button title="Sync now" icon="sync" style={{ flex: 1 }} disabled={!sync.isOnline} onPress={() => void getContainer().scheduler.syncNow()} />
          <Button title="Retry failed" variant="secondary" style={{ flex: 1 }} disabled={sync.dead === 0 && sync.pending === 0} onPress={() => void retryFailed()} />
        </View>
        <ToggleRow label="Background sync" hint="Let the OS sync periodically while the app is closed." value={s.backgroundSync} onChange={(v) => s.set({ backgroundSync: v })} />
      </Section>

      <Section title="Backend">
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
          <Chip label="Built-in mock" active={s.apiMode === 'mock'} onPress={() => s.set({ apiMode: 'mock' })} />
          <Chip label="REST API" active={s.apiMode === 'rest'} onPress={() => setUrl(url || 'http://192.168.1.20:4000')} />
        </View>
        <Body muted size={13} style={{ marginBottom: 12 }}>
          {s.apiMode === 'mock'
            ? 'Using the on-device mock server — no setup needed. Switch to REST to sync with `npm run mock-server` or your own API.'
            : `Syncing with ${s.apiBaseUrl}`}
        </Body>
        <Field label="REST base URL" value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="http://192.168.1.20:4000" />
        <Button title="Use this REST server" variant="secondary" loading={testing} onPress={() => void applyRest()} />
        <Body muted size={12} style={{ marginTop: 8 }}>Switching backend re-uploads your local data to the new server.</Body>
      </Section>

      <Section title="Notifications">
        <ToggleRow label="Enable notifications" hint="Sync updates when the app is in the background." value={s.notificationsEnabled} onChange={(v) => void toggleNotifications(v)} />
        <ToggleRow label="Daily journal reminder" hint="A nudge at 8 pm to log the day." value={s.dailyReminder} disabled={!s.notificationsEnabled} onChange={(v) => s.set({ dailyReminder: v })} />
      </Section>

      <Section title="Developer & demo">
        <ToggleRow label="Simulate offline" hint="Behave as if there were no connectivity. Changes queue up locally." value={s.simulateOffline} onChange={(v) => s.set({ simulateOffline: v })} />
        <ToggleRow label="Flaky mock server" hint="Mock server fails ~30% of requests to show retry & backoff." value={s.flakyServer} onChange={(v) => s.set({ flakyServer: v })} />
        <View style={{ gap: 8, marginTop: 8 }}>
          <Button title="Load demo trips" variant="secondary" icon="sparkles-outline" onPress={() => void seedDemoData()} />
          <Button title="Full re-sync (reset cursor)" variant="secondary" onPress={() => void fullResync()} />
          <Button title="Erase local data" variant="ghost" onPress={wipe} />
        </View>
      </Section>

      <Body muted size={12} style={{ textAlign: 'center' }}>TravelJournal 1.0 · offline-first · SQLite + outbox sync</Body>
    </ScrollView>
  );
}
