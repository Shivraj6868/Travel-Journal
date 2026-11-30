import React, { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Image, Platform, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import MapView, { Callout, Marker, Polyline, type LongPressEvent } from 'react-native-maps';
import type { Coordinate, Photo } from '../types/models';
import { isValidCoordinate, regionForCoordinates, simplifyRoute, type Region } from '../utils/geo';
import { useTheme } from '../theme/ThemeProvider';
import { darkMapStyle } from '../theme/mapStyles';
import { photoSource } from './PhotoThumb';

export interface MapRoute {
  id: string;
  color: string;
  points: Coordinate[];
}

export interface JournalMapHandle {
  fitAll: () => void;
  animateTo: (c: Coordinate) => void;
}

interface Props {
  routes: MapRoute[];
  photos: Photo[];
  style?: StyleProp<ViewStyle>;
  showsUserLocation?: boolean;
  extraMarker?: (Coordinate & { title: string }) | null;
  onPhotoPress?: (photo: Photo) => void;
  onLongPress?: (c: Coordinate) => void;
  liteMode?: boolean;
}

const FALLBACK_REGION: Region = { latitude: 20.5937, longitude: 78.9629, latitudeDelta: 25, longitudeDelta: 25 };

/**
 * Photo pin with a thumbnail. `tracksViewChanges` stays on only until the image has loaded,
 * then turns off — custom markers that keep tracking re-render every frame and are the #1
 * cause of map jank on Android.
 */
const PhotoMarker = React.memo(function PhotoMarker({ photo, color, onPress }: { photo: Photo; color: string; onPress?: (p: Photo) => void }) {
  const [tracking, setTracking] = useState(true);
  const src = photoSource(photo);
  return (
    <Marker
      coordinate={{ latitude: photo.latitude!, longitude: photo.longitude! }}
      tracksViewChanges={tracking}
      anchor={{ x: 0.5, y: 1 }}
    >
      <View style={[styles.pin, { borderColor: color }]}>
        {src ? (
          <Image source={src} style={styles.pinImage} onLoadEnd={() => setTracking(false)} />
        ) : (
          <View style={[styles.pinImage, { backgroundColor: color }]} onLayout={() => setTracking(false)} />
        )}
      </View>
      <View style={[styles.pinTail, { borderTopColor: color }]} />
      <Callout onPress={() => onPress?.(photo)}>
        <View style={{ maxWidth: 200, padding: 4 }}>
          <Text style={{ fontWeight: '600' }}>{photo.caption || 'Untitled photo'}</Text>
          <Text style={{ color: '#666', fontSize: 12 }}>{new Date(photo.takenAt).toLocaleString()}</Text>
          <Text style={{ color: '#C8553D', fontSize: 12, marginTop: 2 }}>Tap to open</Text>
        </View>
      </Callout>
    </Marker>
  );
});

export const JournalMap = forwardRef<JournalMapHandle, Props>(function JournalMap(
  { routes, photos, style, showsUserLocation = true, extraMarker, onPhotoPress, onLongPress, liteMode },
  ref,
) {
  const { colors, isDark } = useTheme();
  const mapRef = useRef<MapView>(null);

  // Simplify each route once per data change, not per render/frame.
  const simplified = useMemo(
    () => routes.map((r) => ({ ...r, points: simplifyRoute(r.points.filter(isValidCoordinate), r.points.length > 2000 ? 15 : 4) })),
    [routes],
  );
  const geoPhotos = useMemo(() => photos.filter((p) => isValidCoordinate({ latitude: p.latitude ?? NaN, longitude: p.longitude ?? NaN })), [photos]);
  const allCoords = useMemo(
    () => [...simplified.flatMap((r) => r.points), ...geoPhotos.map((p) => ({ latitude: p.latitude!, longitude: p.longitude! })), ...(extraMarker ? [extraMarker] : [])],
    [simplified, geoPhotos, extraMarker],
  );
  const initialRegion = useMemo(() => regionForCoordinates(allCoords) ?? FALLBACK_REGION, []); // eslint-disable-line react-hooks/exhaustive-deps

  const routeColor = useMemo(() => new Map(routes.map((r) => [r.id, r.color])), [routes]);

  useImperativeHandle(ref, () => ({
    fitAll: () => {
      if (allCoords.length > 1) {
        mapRef.current?.fitToCoordinates(allCoords, { edgePadding: { top: 80, right: 60, bottom: 80, left: 60 }, animated: true });
      } else if (allCoords.length === 1) {
        mapRef.current?.animateToRegion({ ...allCoords[0], latitudeDelta: 0.02, longitudeDelta: 0.02 });
      }
    },
    animateTo: (c) => mapRef.current?.animateToRegion({ ...c, latitudeDelta: 0.01, longitudeDelta: 0.01 }),
  }));

  return (
    <MapView
      ref={mapRef}
      style={[{ flex: 1 }, style]}
      initialRegion={initialRegion}
      showsUserLocation={showsUserLocation}
      showsMyLocationButton={false}
      userInterfaceStyle={isDark ? 'dark' : 'light'}
      customMapStyle={Platform.OS === 'android' && isDark ? darkMapStyle : []}
      liteMode={liteMode}
      onLongPress={onLongPress ? (e: LongPressEvent) => onLongPress(e.nativeEvent.coordinate) : undefined}
      toolbarEnabled={false}
    >
      {simplified.map((r) =>
        r.points.length > 1 ? <Polyline key={r.id} coordinates={r.points} strokeColor={r.color} strokeWidth={4} lineCap="round" lineJoin="round" /> : null,
      )}
      {simplified.map((r) =>
        r.points.length > 0 ? (
          <Marker key={`${r.id}-start`} coordinate={r.points[0]} pinColor={colors.accent} title="Route start" tracksViewChanges={false} />
        ) : null,
      )}
      {geoPhotos.map((p) => (
        <PhotoMarker key={p.id} photo={p} color={routeColor.get(p.tripId) ?? colors.primary} onPress={onPhotoPress} />
      ))}
      {extraMarker ? <Marker coordinate={extraMarker} title={extraMarker.title} pinColor={colors.primary} /> : null}
    </MapView>
  );
});

const styles = StyleSheet.create({
  pin: { width: 46, height: 46, borderRadius: 23, borderWidth: 3, backgroundColor: '#fff', overflow: 'hidden' },
  pinImage: { width: '100%', height: '100%' },
  pinTail: {
    alignSelf: 'center', width: 0, height: 0, borderLeftWidth: 6, borderRightWidth: 6, borderTopWidth: 8,
    borderLeftColor: 'transparent', borderRightColor: 'transparent',
  },
});
