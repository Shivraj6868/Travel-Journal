import { useEffect, useState } from 'react';
import { getContainer } from '../app/container';
import * as repo from '../db/repositories/journalRepo';
import type { SqlDb } from '../db/types';
import { useDataStore } from '../store/dataStore';

/** Re-runs a SQLite query whenever local data changes (writes or applied pulls). */
function useQuery<T>(query: (db: SqlDb) => Promise<T>, initial: T, deps: unknown[] = []): { data: T; loading: boolean } {
  const version = useDataStore((s) => s.version);
  const [state, setState] = useState<{ data: T; loading: boolean }>({ data: initial, loading: true });
  useEffect(() => {
    let alive = true;
    query(getContainer().db)
      .then((data) => alive && setState({ data, loading: false }))
      .catch((e) => {
        console.warn('[query]', e);
        if (alive) setState((s) => ({ ...s, loading: false }));
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, ...deps]);
  return state;
}

export const useTrips = (search = '') => useQuery((db) => repo.listTrips(db, search), [], [search]);
export const useTrip = (id: string) => useQuery((db) => repo.getTrip(db, id), null, [id]);
export const usePhotos = (tripId?: string) => useQuery((db) => repo.listPhotos(db, tripId), [], [tripId]);
export const usePhoto = (id: string) => useQuery((db) => repo.getPhoto(db, id), null, [id]);
export const useRoutePoints = (tripId?: string) => useQuery((db) => repo.listRoutePoints(db, tripId), [], [tripId]);
export const useStats = () => useQuery((db) => repo.stats(db), { trips: 0, photos: 0, points: 0 });
