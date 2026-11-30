import React from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { TripSummary } from '../db/repositories/journalRepo';
import { formatDateRange } from '../utils/date';
import { useTheme } from '../theme/ThemeProvider';
import { Body, Card, Heading } from './ui';
import { SyncBadge } from './SyncBadge';
import { PhotoThumb } from './PhotoThumb';
import { usePhoto } from '../hooks/useData';

function Cover({ photoId }: { photoId: string }) {
  const { data } = usePhoto(photoId);
  return data ? <PhotoThumb photo={data} size={64} /> : null;
}

export const TripCard = React.memo(function TripCard({ trip, onPress }: { trip: TripSummary; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Card onPress={onPress} style={{ marginBottom: 12 }}>
      <View style={{ flexDirection: 'row', gap: 14 }}>
        {trip.coverPhotoId ? (
          <Cover photoId={trip.coverPhotoId} />
        ) : (
          <View style={{ width: 64, height: 64, borderRadius: 10, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="compass-outline" size={28} color={colors.primary} />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Heading size={18}>{trip.title}</Heading>
          <Body muted size={13}>{formatDateRange(trip.startDate, trip.endDate)}</Body>
          <View style={{ flexDirection: 'row', gap: 14, marginTop: 8, alignItems: 'center' }}>
            <Body muted size={12}>{trip.photoCount} photos</Body>
            <Body muted size={12}>{trip.pointCount} GPS pts</Body>
            <View style={{ flex: 1 }} />
            <SyncBadge dirty={trip.dirty} />
          </View>
        </View>
      </View>
    </Card>
  );
});
