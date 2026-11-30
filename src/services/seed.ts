import { getContainer } from '../app/container';

/** Demo data so the map and logs have something to show on first launch (no network needed). */
export async function seedDemoData() {
  const { journal } = getContainer();
  const trip = await journal.createTrip({
    title: 'Coastal Goa',
    description: 'Fort Aguada at dawn, spice farm lunch, sunset at Chapora.',
    startDate: '2026-11-02',
    endDate: '2026-11-05',
  });
  const base = { latitude: 15.4925, longitude: 73.7737 };
  const pts = Array.from({ length: 40 }, (_, i) => ({
    latitude: base.latitude + i * 0.0021 + Math.sin(i / 3) * 0.0009,
    longitude: base.longitude + i * 0.0006 + Math.cos(i / 4) * 0.0011,
    recordedAt: Date.now() - (40 - i) * 120_000,
  }));
  await journal.addRoutePoints(trip.id, pts);

  const hike = await journal.createTrip({
    title: 'Triund ridge hike',
    description: 'Day hike above McLeod Ganj — zero bars after the first tea stall.',
    startDate: '2026-10-12',
    endDate: '2026-10-12',
  });
  const h = { latitude: 32.2396, longitude: 76.3239 };
  await journal.addRoutePoints(
    hike.id,
    Array.from({ length: 30 }, (_, i) => ({
      latitude: h.latitude + i * 0.0009,
      longitude: h.longitude + Math.sin(i / 2) * 0.0012 - i * 0.0004,
      recordedAt: Date.now() - (30 - i) * 300_000,
    })),
  );
}
