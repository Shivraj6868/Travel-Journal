import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import AsyncStorage from '@react-native-async-storage/async-storage';

export const BACKGROUND_SYNC_TASK = 'tj-background-sync';

/**
 * OS-scheduled sync (Android WorkManager / iOS BGTaskScheduler, roughly every 15+ min when the
 * OS allows it). Defined at module scope so it is registered before the app renders — required
 * for headless launches. Requires a development/EAS build on iOS (limited in Expo Go).
 */
TaskManager.defineTask(BACKGROUND_SYNC_TASK, async () => {
  try {
    const settings = JSON.parse((await AsyncStorage.getItem('tj.settings')) ?? '{}')?.state ?? {};
    if (settings.backgroundSync === false || settings.simulateOffline) return BackgroundTask.BackgroundTaskResult.Success;
    const { initContainer } = await import('../app/container');
    const c = await initContainer();
    await c.scheduler.syncNow();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export async function setBackgroundSyncEnabled(enabled: boolean) {
  try {
    const registered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK);
    if (enabled && !registered) {
      const status = await BackgroundTask.getStatusAsync();
      if (status === BackgroundTask.BackgroundTaskStatus.Available) {
        await BackgroundTask.registerTaskAsync(BACKGROUND_SYNC_TASK, { minimumInterval: 15 });
      }
    } else if (!enabled && registered) {
      await BackgroundTask.unregisterTaskAsync(BACKGROUND_SYNC_TASK);
    }
  } catch (e) {
    console.log('[background-sync] unavailable', e);
  }
}
