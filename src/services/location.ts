import * as Location from 'expo-location';

export interface Fix {
  latitude: number;
  longitude: number;
  altitude: number | null;
  accuracy: number | null;
  timestamp: number;
}

const toFix = (l: Location.LocationObject): Fix => ({
  latitude: l.coords.latitude,
  longitude: l.coords.longitude,
  altitude: l.coords.altitude ?? null,
  accuracy: l.coords.accuracy ?? null,
  timestamp: l.timestamp,
});

export async function ensureLocationPermission(): Promise<boolean> {
  const current = await Location.getForegroundPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Location.requestForegroundPermissionsAsync()).granted;
}

/**
 * GPS works without any network. We try a fresh fix with a timeout and fall back to the last
 * known position so geo-tagging never blocks the user in poor-signal areas.
 */
export async function getCurrentFix(timeoutMs = 10_000): Promise<Fix | null> {
  if (!(await ensureLocationPermission())) return null;
  try {
    const fresh = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<null>((r) => setTimeout(() => r(null), timeoutMs)),
    ]);
    if (fresh) return toFix(fresh);
  } catch {
    // fall through to last known
  }
  const last = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 }).catch(() => null);
  return last ? toFix(last) : null;
}

export async function watchFixes(onFix: (f: Fix) => void, onError: (msg: string) => void) {
  if (!(await ensureLocationPermission())) {
    onError('Location permission denied');
    return null;
  }
  return Location.watchPositionAsync(
    { accuracy: Location.Accuracy.High, distanceInterval: 10, timeInterval: 5000 },
    (l) => onFix(toFix(l)),
    (reason) => onError(String(reason)),
  );
}
