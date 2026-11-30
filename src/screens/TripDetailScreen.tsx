import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActionSheetIOS, Alert, FlatList, Platform, Pressable, ScrollView, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { getContainer } from '../app/container';
import { Body, Button, Card, EmptyState, Eyebrow, Heading, IconButton, Stat } from '../components/ui';
import { JournalMap, type JournalMapHandle } from '../components/JournalMap';
import { PhotoThumb } from '../components/PhotoThumb';
import { SyncBadge } from '../components/SyncBadge';
import { usePhotos, useRoutePoints, useTrip } from '../hooks/useData';
import { useRecordingStore } from '../store/recordingStore';
import { useTheme } from '../theme/ThemeProvider';
import { formatDateRange } from '../utils/date';
import { formatDistance, routeDistance } from '../utils/geo';
import { acquirePhoto, deleteLocalFile, type PhotoSource } from '../services/photos';
import { getCurrentFix } from '../services/location';
import { startRecording, stopRecording } from '../services/routeRecorder';
import type { RootStackParamList } from '../navigation/types';

export default function TripDetailScreen() {
  const nav = useNavigation();
  const { colors } = useTheme();
  const { params } = useRoute<RouteProp<RootStackParamList, 'TripDetail'>>();
  const { data: trip, loading } = useTrip(params.tripId);
  const { data: photos } = usePhotos(params.tripId);
  const { data: points } = useRoutePoints(params.tripId);
  const recording = useRecordingStore((s) => s.tripId === params.tripId);
  const recordError = useRecordingStore((s) => s.error);
  const sessionPts = useRecordingStore((s) => s.pointsThisSession);
  const mapRef = useRef<JournalMapHandle>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const routes = useMemo(() => [{ id: params.tripId, color: colors.primary, points }], [params.tripId, colors.primary, points]);
  const distance = useMemo(() => routeDistance(points), [points]);
  const geoCount = photos.filter((p) => p.latitude != null).length;

  useLayoutEffect(() => {
    nav.setOptions({
      title: trip?.title ?? 'Trip',
      headerRight: () => (
        <Pressable hitSlop={10} onPress={() => nav.navigate('TripForm', { tripId: params.tripId })}>
          <Ionicons name="create-outline" size={22} color={colors.primary} />
        </Pressable>
      ),
    });
  }, [nav, trip?.title, params.tripId, colors.primary]);

  const addPhoto = async (source: PhotoSource) => {
    setBusy(source);
    try {
      const shot = await acquirePhoto(source);
      if (!shot) return;
      const { locationSource, ...input } = shot;
      await getContainer().journal.addPhoto({ ...input, tripId: params.tripId });
      if (locationSource === 'none') {
        Alert.alert('No location found', 'This photo has no GPS data. Open it to set a location from your current position.');
      }
    } catch (e: any) {
      Alert.alert('Photo not added', e?.message ?? String(e));
    } finally {
      setBusy(null);
    }
  };

  const choosePhotoSource = () => {
    const options = ['Take photo', 'Choose from library', 'Cancel'];
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions({ options, cancelButtonIndex: 2 }, (i) => {
        if (i === 0) void addPhoto('camera');
        if (i === 1) void addPhoto('library');
      });
    } else {
      Alert.alert('Add photo', undefined, [
        { text: options[0], onPress: () => void addPhoto('camera') },
        { text: options[1], onPress: () => void addPhoto('library') },
        { text: 'Cancel', style: 'cancel' },
      ]);
    }
  };

  const toggleRecording = async () => {
    if (recording) await stopRecording();
    else if (!(await startRecording(params.tripId))) Alert.alert('Location unavailable', 'Allow location access to record your route.');
  };

  const dropPinHere = async () => {
    setBusy('pin');
    try {
      const fix = await getCurrentFix();
      if (!fix) return Alert.alert('No GPS fix', 'Could not get your location. Check permissions or try again outdoors.');
      await getContainer().journal.addRoutePoints(params.tripId, [{ ...fix, recordedAt: fix.timestamp }]);
      mapRef.current?.animateTo(fix);
    } finally {
      setBusy(null);
    }
  };

  const confirmDelete = () =>
    Alert.alert('Delete trip?', 'Photos and route points in this trip will be deleted on all synced devices.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          if (recording) await stopRecording();
          const toRemove = photos.map((p) => p.localUri);
          await getContainer().journal.deleteTrip(params.tripId);
          toRemove.forEach((u) => void deleteLocalFile(u));
          nav.goBack();
        },
      },
    ]);

  const confirmClearRoute = () =>
    Alert.alert('Clear route?', `Remove all ${points.length} GPS points from this trip?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => void getContainer().journal.clearRoute(params.tripId) },
    ]);

  if (!trip) {
    return <View style={{ flex: 1, backgroundColor: colors.bg }}>{!loading && <EmptyState icon="alert-circle-outline" title="Trip not found" message="It may have been deleted on another device." />}</View>;
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingBottom: 40 }}>
      <View style={{ height: 280 }}>
        <JournalMap
          ref={mapRef}
          routes={routes}
          photos={photos}
          onPhotoPress={(p) => nav.navigate('PhotoDetail', { photoId: p.id })}
          onLongPress={(c) => void getContainer().journal.addRoutePoints(params.tripId, [c])}
        />
        <View style={{ position: 'absolute', right: 12, top: 12, gap: 8 }}>
          <IconButton icon="scan-outline" label="Fit route" onPress={() => mapRef.current?.fitAll()} />
          <IconButton icon="expand-outline" label="Open in photo map" onPress={() => nav.navigate('Tabs', { screen: 'Map', params: { tripId: params.tripId } })} />
        </View>
      </View>

      <View style={{ padding: 16, gap: 16 }}>
        <View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Body muted size={13}>{formatDateRange(trip.startDate, trip.endDate)}</Body>
            <SyncBadge dirty={trip.dirty} />
          </View>
          <Heading size={26} style={{ marginTop: 4 }}>{trip.title}</Heading>
          {trip.description ? <Body muted style={{ marginTop: 6 }}>{trip.description}</Body> : null}
        </View>

        <Card>
          <View style={{ flexDirection: 'row' }}>
            <Stat value={formatDistance(distance)} label="Distance" />
            <Stat value={points.length} label="GPS points" />
            <Stat value={`${geoCount}/${photos.length}`} label="Geo-tagged" />
          </View>
        </Card>

        <Card style={recording ? { borderColor: colors.danger, borderWidth: 1.5 } : undefined}>
          <Eyebrow>Route</Eyebrow>
          <Body muted size={13} style={{ marginBottom: 12 }}>
            {recording
              ? `Recording… ${sessionPts} point(s) saved this session. GPS works without signal.`
              : 'Record your path live, drop a pin at your position, or long-press the map to add a point.'}
          </Body>
          {recordError ? <Body size={13} style={{ color: colors.danger, marginBottom: 8 }}>{recordError}</Body> : null}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button
              title={recording ? 'Stop' : 'Record route'}
              icon={recording ? 'stop-circle-outline' : 'radio-button-on'}
              variant={recording ? 'danger' : 'primary'}
              style={{ flex: 1 }}
              onPress={() => void toggleRecording()}
            />
            <Button title="Pin here" icon="locate-outline" variant="secondary" style={{ flex: 1 }} loading={busy === 'pin'} onPress={() => void dropPinHere()} />
          </View>
          {points.length > 0 && !recording ? (
            <Pressable onPress={confirmClearRoute} style={{ marginTop: 12, alignSelf: 'center' }}>
              <Body size={13} style={{ color: colors.danger }}>Clear route</Body>
            </Pressable>
          ) : null}
        </Card>

        <View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <Eyebrow>Photos</Eyebrow>
            <Button title="Add" icon="camera-outline" variant="secondary" loading={busy === 'camera' || busy === 'library'} onPress={choosePhotoSource} />
          </View>
          {photos.length === 0 ? (
            <Body muted>No photos yet. Photos are pinned to the map using their GPS data.</Body>
          ) : (
            <FlatList
              horizontal
              data={photos}
              keyExtractor={(p) => p.id}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 10 }}
              renderItem={({ item }) => (
                <Pressable onPress={() => nav.navigate('PhotoDetail', { photoId: item.id })}>
                  <PhotoThumb photo={item} size={110} />
                  {item.latitude == null ? (
                    <View style={{ position: 'absolute', top: 6, right: 6, backgroundColor: colors.warning, borderRadius: 10, padding: 3 }}>
                      <Ionicons name="location-outline" size={12} color="#fff" />
                    </View>
                  ) : null}
                </Pressable>
              )}
            />
          )}
        </View>

        <Button title="Delete trip" icon="trash-outline" variant="ghost" onPress={confirmDelete} />
      </View>
    </ScrollView>
  );
}
