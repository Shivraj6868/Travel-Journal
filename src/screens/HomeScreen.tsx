import React, { useMemo } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { getContainer } from '../app/container';
import { Body, Button, Card, EmptyState, Eyebrow, Heading, Stat } from '../components/ui';
import { TripCard } from '../components/TripCard';
import { OfflineBanner } from '../components/OfflineBanner';
import { useRoutePoints, useStats, useTrips } from '../hooks/useData';
import { useSyncStore } from '../store/syncStore';
import { useRecordingStore } from '../store/recordingStore';
import { useTheme } from '../theme/ThemeProvider';
import { formatDistance, routeDistance } from '../utils/geo';
import { timeAgo } from '../utils/date';
import { seedDemoData } from '../services/seed';

function SyncCard() {
  const { colors } = useTheme();
  const { isOnline, status, pending, dead, lastSyncAt, lastResult } = useSyncStore();
  const syncing = status === 'syncing';
  const tone = !isOnline ? colors.textMuted : dead > 0 || status === 'error' ? colors.danger : pending > 0 ? colors.warning : colors.accent;
  const headline = !isOnline
    ? 'Offline — saving locally'
    : syncing
      ? 'Syncing…'
      : dead > 0
        ? `${dead} change(s) need attention`
        : pending > 0
          ? `${pending} change(s) waiting`
          : 'All changes synced';
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
          {syncing ? <ActivityIndicator color={colors.primary} /> : <Ionicons name={isOnline ? 'cloud-done-outline' : 'cloud-offline-outline'} size={22} color={tone} />}
        </View>
        <View style={{ flex: 1 }}>
          <Body style={{ fontWeight: '600', color: tone }}>{headline}</Body>
          <Body muted size={13}>
            Last sync {timeAgo(lastSyncAt)}
            {lastResult?.conflicts ? ` · ${lastResult.conflicts} conflict(s) resolved` : ''}
          </Body>
        </View>
        <Button title="Sync" variant="secondary" icon="sync" disabled={!isOnline || syncing} onPress={() => void getContainer().scheduler.syncNow()} />
      </View>
    </Card>
  );
}

export default function HomeScreen() {
  const nav = useNavigation();
  const { colors } = useTheme();
  const { data: trips, loading } = useTrips();
  const { data: stats } = useStats();
  const { data: points } = useRoutePoints();
  const recordingTripId = useRecordingStore((s) => s.tripId);

  const totalKm = useMemo(() => {
    const byTrip = new Map<string, typeof points>();
    for (const p of points) byTrip.set(p.tripId, [...(byTrip.get(p.tripId) ?? []), p]);
    let m = 0;
    byTrip.forEach((pts) => (m += routeDistance(pts)));
    return m;
  }, [points]);

  const recordingTrip = trips.find((t) => t.id === recordingTripId);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <OfflineBanner />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
        <View>
          <Eyebrow>Your field journal</Eyebrow>
          <Heading size={30}>Wherever you are,{'\n'}it’s saved.</Heading>
        </View>

        <SyncCard />

        <Card>
          <View style={{ flexDirection: 'row' }}>
            <Stat value={stats.trips} label="Trips" />
            <Stat value={stats.photos} label="Geo-photos" />
            <Stat value={formatDistance(totalKm)} label="Routes plotted" />
          </View>
        </Card>

        {recordingTrip ? (
          <Card onPress={() => nav.navigate('TripDetail', { tripId: recordingTrip.id })} style={{ borderColor: colors.primary, borderWidth: 1.5 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Ionicons name="radio-button-on" size={18} color={colors.danger} />
              <Body style={{ flex: 1, fontWeight: '600' }}>Recording route · {recordingTrip.title}</Body>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </View>
          </Card>
        ) : null}

        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Button title="New trip" icon="add" style={{ flex: 1 }} onPress={() => nav.navigate('TripForm')} />
          <Button title="Photo map" icon="map-outline" variant="secondary" style={{ flex: 1 }} onPress={() => nav.navigate('Tabs', { screen: 'Map' })} />
        </View>

        <View>
          <Eyebrow>Recent trips</Eyebrow>
          {loading ? (
            <ActivityIndicator color={colors.primary} />
          ) : trips.length === 0 ? (
            <EmptyState
              icon="compass-outline"
              title="No trips yet"
              message="Create a trip to start logging photos and routes — no signal required."
              action={<Button title="Load demo trips" variant="ghost" icon="sparkles-outline" onPress={() => void seedDemoData()} />}
            />
          ) : (
            trips.slice(0, 3).map((t) => <TripCard key={t.id} trip={t} onPress={() => nav.navigate('TripDetail', { tripId: t.id })} />)
          )}
        </View>
      </ScrollView>
    </View>
  );
}
