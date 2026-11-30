import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { SyncResult } from '../sync/SyncEngine';

const REMINDER_ID = 'tj-daily-reminder';

export function configureNotifications() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === 'android') {
    void Notifications.setNotificationChannelAsync('default', {
      name: 'TravelJournal',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
}

export async function requestNotificationPermission(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/** Local (on-device) reminder — needs no server or connectivity. */
export async function scheduleDailyReminder(hour = 20, minute = 0) {
  await cancelDailyReminder();
  await Notifications.scheduleNotificationAsync({
    identifier: REMINDER_ID,
    content: { title: 'How was today’s journey?', body: 'Add a few photos and notes to your trip log.' },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute },
  });
}

export async function cancelDailyReminder() {
  await Notifications.cancelScheduledNotificationAsync(REMINDER_ID).catch(() => {});
}

/** Sync update notification (shown when sync finishes while the app is in the background). */
export async function notifySyncResult(r: SyncResult) {
  if (r.pushed + r.pulled === 0 && r.failed === 0) return;
  const body =
    r.failed > 0
      ? `${r.failed} change(s) couldn't sync yet — we'll keep retrying.`
      : `Synced ${r.pushed} local and ${r.pulled} remote change(s).`;
  await Notifications.scheduleNotificationAsync({ content: { title: 'TravelJournal synced', body }, trigger: null });
}

/**
 * Hook point for remote push (e.g. "trip edited on another device"). Returns the Expo push token
 * to register with your backend. Requires a development/EAS build and an EAS projectId.
 */
export async function getPushToken(projectId?: string): Promise<string | null> {
  try {
    if (!(await requestNotificationPermission())) return null;
    return (await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined)).data;
  } catch {
    return null;
  }
}
