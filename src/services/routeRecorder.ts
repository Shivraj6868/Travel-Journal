import type { LocationSubscription } from 'expo-location';
import { getContainer } from '../app/container';
import { ENV } from '../config/env';
import { useRecordingStore } from '../store/recordingStore';
import { watchFixes, type Fix } from './location';

let sub: LocationSubscription | null = null;
let buffer: Fix[] = [];
let flushTimer: ReturnType<typeof setInterval> | null = null;
const MAX_ACCURACY_M = 50; // discard wildly inaccurate fixes (urban canyons, cold start)

async function flush() {
  const tripId = useRecordingStore.getState().tripId;
  if (!tripId || !buffer.length) return;
  const points = buffer.splice(0, buffer.length);
  // One transaction per batch: far cheaper than one write per GPS fix.
  await getContainer().journal.addRoutePoints(
    tripId,
    points.map((p) => ({ latitude: p.latitude, longitude: p.longitude, altitude: p.altitude, accuracy: p.accuracy, recordedAt: p.timestamp })),
  );
  useRecordingStore.getState().patch({ pointsThisSession: useRecordingStore.getState().pointsThisSession + points.length });
}

/** Live route plotting (foreground). Works fully offline — points go to SQLite + outbox. */
export async function startRecording(tripId: string) {
  await stopRecording();
  useRecordingStore.getState().patch({ tripId, pointsThisSession: 0, error: null });
  sub = await watchFixes(
    (fix) => {
      if (fix.accuracy != null && fix.accuracy > MAX_ACCURACY_M) return;
      buffer.push(fix);
      if (buffer.length >= ENV.routeFlushEvery) void flush();
    },
    (error) => useRecordingStore.getState().patch({ error }),
  );
  if (!sub) {
    useRecordingStore.getState().patch({ tripId: null });
    return false;
  }
  flushTimer = setInterval(() => void flush(), 15_000);
  return true;
}

export async function stopRecording() {
  sub?.remove();
  sub = null;
  if (flushTimer) clearInterval(flushTimer);
  flushTimer = null;
  await flush();
  useRecordingStore.getState().patch({ tripId: null });
}
