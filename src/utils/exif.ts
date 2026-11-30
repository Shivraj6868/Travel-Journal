import type { Coordinate } from '../types/models';

type ExifValue = number | string | number[] | undefined | null;
export type Exif = Record<string, ExifValue | unknown>;

/** Converts EXIF GPS values (decimal, [deg,min,sec] arrays or "deg,min,sec" strings) to decimal degrees. */
function toDecimal(value: ExifValue): number | null {
  if (value == null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const parts = Array.isArray(value)
    ? value
    : String(value).split(/[,\s]+/).filter(Boolean).map(Number);
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return null;
  const [d, m = 0, s = 0] = parts;
  return d + m / 60 + s / 3600;
}

/**
 * Extracts a GPS coordinate from image EXIF as returned by expo-image-picker (`exif: true`).
 * iOS reports `{GPS: {Latitude, LatitudeRef}}`-style keys on some versions and flat `GPSLatitude`
 * on others; Android reports flat keys, sometimes already signed. Both are handled.
 */
export function gpsFromExif(exif: Exif | null | undefined): (Coordinate & { altitude: number | null }) | null {
  if (!exif) return null;
  const gps = (exif['{GPS}'] as Exif) || (exif.GPS as Exif) || {};
  const pick = (flat: string, nested: string) => (exif[flat] ?? gps[nested]) as ExifValue;

  let lat = toDecimal(pick('GPSLatitude', 'Latitude'));
  let lng = toDecimal(pick('GPSLongitude', 'Longitude'));
  if (lat == null || lng == null) return null;

  const latRef = String(pick('GPSLatitudeRef', 'LatitudeRef') ?? '').toUpperCase();
  const lngRef = String(pick('GPSLongitudeRef', 'LongitudeRef') ?? '').toUpperCase();
  if (latRef === 'S' && lat > 0) lat = -lat;
  if (lngRef === 'W' && lng > 0) lng = -lng;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return null;

  const altRaw = toDecimal(pick('GPSAltitude', 'Altitude'));
  const altRef = Number(pick('GPSAltitudeRef', 'AltitudeRef') ?? 0);
  const altitude = altRaw == null ? null : altRef === 1 ? -altRaw : altRaw;
  return { latitude: lat, longitude: lng, altitude };
}

/** Parses EXIF DateTimeOriginal ("YYYY:MM:DD HH:MM:SS") as local time, epoch ms. */
export function takenAtFromExif(exif: Exif | null | undefined): number | null {
  const raw = exif?.DateTimeOriginal ?? exif?.DateTime;
  if (typeof raw !== 'string') return null;
  const m = raw.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m.map(Number);
  const t = new Date(y, mo - 1, d, h, mi, s).getTime();
  return Number.isFinite(t) ? t : null;
}
