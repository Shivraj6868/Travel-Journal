import { gpsFromExif, takenAtFromExif } from '../src/utils/exif';
import { formatDateRange, isValidISODate, timeAgo, todayISO } from '../src/utils/date';
import { uuid } from '../src/utils/uuid';
import { backoffDelay } from '../src/sync/backoff';

describe('EXIF GPS parsing', () => {
  it('reads Android-style flat signed decimal values', () => {
    expect(gpsFromExif({ GPSLatitude: 15.4909, GPSLongitude: 73.8278, GPSAltitude: 12 })).toEqual({
      latitude: 15.4909, longitude: 73.8278, altitude: 12,
    });
  });

  it('applies S/W refs to unsigned values', () => {
    const r = gpsFromExif({ GPSLatitude: 33.8688, GPSLatitudeRef: 'S', GPSLongitude: 70.1, GPSLongitudeRef: 'W' })!;
    expect(r.latitude).toBe(-33.8688);
    expect(r.longitude).toBe(-70.1);
  });

  it('reads iOS nested {GPS} dictionaries and DMS arrays', () => {
    const r = gpsFromExif({ '{GPS}': { Latitude: [48, 51, 23.76], LatitudeRef: 'N', Longitude: '2,21,7.92', LongitudeRef: 'E', Altitude: 35, AltitudeRef: 1 } })!;
    expect(r.latitude).toBeCloseTo(48.8566, 4);
    expect(r.longitude).toBeCloseTo(2.3522, 4);
    expect(r.altitude).toBe(-35);
  });

  it('rejects missing, null-island and out-of-range values', () => {
    expect(gpsFromExif(null)).toBeNull();
    expect(gpsFromExif({})).toBeNull();
    expect(gpsFromExif({ GPSLatitude: 0, GPSLongitude: 0 })).toBeNull();
    expect(gpsFromExif({ GPSLatitude: 120, GPSLongitude: 0 })).toBeNull();
    expect(gpsFromExif({ GPSLatitude: 'abc', GPSLongitude: 1 })).toBeNull();
  });

  it('parses DateTimeOriginal', () => {
    expect(takenAtFromExif({ DateTimeOriginal: '2026:03:14 09:26:53' })).toBe(new Date(2026, 2, 14, 9, 26, 53).getTime());
    expect(takenAtFromExif({ DateTimeOriginal: 'garbage' })).toBeNull();
    expect(takenAtFromExif(undefined)).toBeNull();
  });
});

describe('date utils', () => {
  it('validates ISO dates', () => {
    expect(isValidISODate('2026-02-28')).toBe(true);
    expect(isValidISODate('2026-02-30')).toBe(false);
    expect(isValidISODate('26-1-1')).toBe(false);
    expect(isValidISODate(null)).toBe(false);
  });
  it('formats ranges and today', () => {
    expect(formatDateRange('2026-01-02', '2026-01-09')).toBe('2 Jan 2026 – 9 Jan 2026');
    expect(formatDateRange('2026-01-02', null)).toBe('2 Jan 2026');
    expect(formatDateRange(null, '2026-01-09')).toBe('9 Jan 2026');
    expect(formatDateRange(null, null)).toBe('No dates');
    expect(todayISO(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
  it('formats relative time', () => {
    const now = 10_000_000;
    expect(timeAgo(null)).toBe('never');
    expect(timeAgo(now - 5_000, now)).toBe('just now');
    expect(timeAgo(now - 5 * 60_000, now)).toBe('5 min ago');
    expect(timeAgo(now - 3 * 3600_000, now)).toBe('3 h ago');
    expect(timeAgo(now - 49 * 3600_000, now)).toBe('2 d ago');
  });
});

describe('uuid', () => {
  it('generates unique RFC4122 v4 ids', () => {
    const ids = new Set(Array.from({ length: 2000 }, uuid));
    expect(ids.size).toBe(2000);
    for (const id of ids) expect(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)).toBe(true);
  });
});

describe('backoff', () => {
  it('grows exponentially within jitter bounds and caps', () => {
    expect(backoffDelay(0, { random: () => 0 })).toBe(1000);
    expect(backoffDelay(0, { random: () => 1 })).toBe(2000);
    expect(backoffDelay(3, { random: () => 1 })).toBe(16000);
    expect(backoffDelay(30, { random: () => 1, maxMs: 60_000 })).toBe(60_000);
  });
});
