import { formatCoordinate, formatDistance, haversine, isValidCoordinate, regionForCoordinates, routeDistance, simplifyRoute } from '../src/utils/geo';

describe('geo utils', () => {
  const paris = { latitude: 48.8566, longitude: 2.3522 };
  const london = { latitude: 51.5074, longitude: -0.1278 };

  it('computes haversine distance', () => {
    expect(haversine(paris, london) / 1000).toBeCloseTo(343.5, 0);
    expect(haversine(paris, paris)).toBe(0);
  });

  it('sums route distance', () => {
    expect(routeDistance([])).toBe(0);
    expect(routeDistance([paris, london, paris])).toBeCloseTo(2 * haversine(paris, london), 3);
  });

  it('formats distance', () => {
    expect(formatDistance(450.4)).toBe('450 m');
    expect(formatDistance(1234)).toBe('1.23 km');
    expect(formatDistance(123_456)).toBe('123.5 km');
  });

  it('validates coordinates', () => {
    expect(isValidCoordinate(paris)).toBe(true);
    expect(isValidCoordinate({ latitude: 91, longitude: 0 })).toBe(false);
    expect(isValidCoordinate({ latitude: NaN, longitude: 0 })).toBe(false);
    expect(isValidCoordinate(null)).toBe(false);
  });

  it('simplifies a straight noisy line down to its endpoints', () => {
    const pts = Array.from({ length: 100 }, (_, i) => ({ latitude: 10 + i * 0.001, longitude: 20 + (i % 2) * 0.0000001 }));
    const s = simplifyRoute(pts, 5);
    expect(s).toHaveLength(2);
    expect(s[0]).toBe(pts[0]);
    expect(s[1]).toBe(pts[99]);
  });

  it('keeps corners when simplifying', () => {
    const pts = [
      { latitude: 0, longitude: 0 },
      { latitude: 0, longitude: 0.0005 },
      { latitude: 0, longitude: 0.001 },
      { latitude: 0.001, longitude: 0.001 },
    ];
    expect(simplifyRoute(pts, 5)).toEqual([pts[0], pts[2], pts[3]]);
    expect(simplifyRoute(pts.slice(0, 2))).toHaveLength(2);
  });

  it('builds a region that fits all points', () => {
    expect(regionForCoordinates([])).toBeNull();
    const r = regionForCoordinates([paris, london])!;
    expect(r.latitude).toBeCloseTo((paris.latitude + london.latitude) / 2, 6);
    expect(r.latitudeDelta).toBeGreaterThan(Math.abs(paris.latitude - london.latitude));
    expect(regionForCoordinates([paris])!.latitudeDelta).toBe(0.01);
  });

  it('formats coordinates', () => {
    expect(formatCoordinate({ latitude: -33.8688, longitude: 151.2093 })).toBe('33.86880°S, 151.20930°E');
    expect(formatCoordinate(null)).toBe('No location');
  });
});
