import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { JournalMap, type JournalMapHandle, type MapRoute } from '../components/JournalMap';
import { Body, Card, Chip, IconButton } from '../components/ui';
import { OfflineBanner } from '../components/OfflineBanner';
import { usePhotos, useRoutePoints, useTrips } from '../hooks/useData';
import { useTheme } from '../theme/ThemeProvider';
import { getCurrentFix } from '../services/location';
import { formatCoordinate, formatDistance, routeDistance } from '../utils/geo';
import type { Coordinate, RoutePoint } from '../types/models';
import type { TabParamList } from '../navigation/types';

export default function PhotoMapScreen() {
  const nav = useNavigation();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { params } = useRoute<RouteProp<TabParamList, 'Map'>>();
  const [filter, setFilter] = useState<string | null>(params?.tripId ?? null);
  const [here, setHere] = useState<Coordinate | null>(null);
  const mapRef = useRef<JournalMapHandle>(null);

  const { data: trips } = useTrips();
  const { data: allPhotos } = usePhotos();
  const { data: allPoints } = useRoutePoints();

  useEffect(() => {
    if (params?.tripId) setFilter(params.tripId);
  }, [params?.tripId]);

  const colorFor = useMemo(() => {
    const m = new Map<string, string>();
    trips.forEach((t, i) => m.set(t.id, colors.route[i % colors.route.length]));
    return m;
  }, [trips, colors.route]);

  const routes: MapRoute[] = useMemo(() => {
    const byTrip = new Map<string, RoutePoint[]>();
    for (const p of allPoints) if (!filter || p.tripId === filter) byTrip.set(p.tripId, [...(byTrip.get(p.tripId) ?? []), p]);
    return [...byTrip.entries()].map(([id, points]) => ({ id, points, color: colorFor.get(id) ?? colors.primary }));
  }, [allPoints, filter, colorFor, colors.primary]);

  const photos = useMemo(() => allPhotos.filter((p) => !filter || p.tripId === filter), [allPhotos, filter]);
  const distance = useMemo(() => routes.reduce((s, r) => s + routeDistance(r.points), 0), [routes]);

  // Re-fit when the filter changes.
  useEffect(() => {
    const t = setTimeout(() => mapRef.current?.fitAll(), 350);
    return () => clearTimeout(t);
  }, [filter, routes.length, photos.length]);

  const locate = async () => {
    const fix = await getCurrentFix();
    if (fix) {
      setHere(fix);
      mapRef.current?.animateTo(fix);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ paddingTop: insets.top }}>
        <OfflineBanner />
      </View>
      <View style={{ flex: 1 }}>
        <JournalMap
          ref={mapRef}
          key={filter ?? 'all'}
          routes={routes}
          photos={photos}
          extraMarker={here ? { ...here, title: 'You are here' } : null}
          onPhotoPress={(p) => nav.navigate('PhotoDetail', { photoId: p.id })}
        />

        <View style={{ position: 'absolute', top: 12, left: 0, right: 0 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 12 }}>
            <Chip label="All trips" active={!filter} onPress={() => setFilter(null)} />
            {trips.map((t) => (
              <Chip key={t.id} label={t.title} active={filter === t.id} color={colorFor.get(t.id)} onPress={() => setFilter(t.id)} />
            ))}
          </ScrollView>
        </View>

        <View style={{ position: 'absolute', right: 12, top: 64, gap: 8 }}>
          <IconButton icon="navigate-outline" label="My location" onPress={() => void locate()} />
          <IconButton icon="scan-outline" label="Fit all" onPress={() => mapRef.current?.fitAll()} />
        </View>

        <Card style={{ position: 'absolute', left: 12, right: 12, bottom: 12, paddingVertical: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Body size={13}><Body size={13} style={{ fontWeight: '700' }}>{photos.filter((p) => p.latitude != null).length}</Body> photo pins</Body>
            <Body size={13}><Body size={13} style={{ fontWeight: '700' }}>{routes.length}</Body> route(s)</Body>
            <Body size={13}><Body size={13} style={{ fontWeight: '700' }}>{formatDistance(distance)}</Body></Body>
          </View>
          {here ? <Body muted size={12} style={{ marginTop: 4 }}>GPS: {formatCoordinate(here)}</Body> : null}
        </Card>
      </View>
    </View>
  );
}
