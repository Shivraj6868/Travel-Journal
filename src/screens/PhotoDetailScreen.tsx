import React, { useEffect, useState } from 'react';
import { Alert, Image, KeyboardAvoidingView, Platform, ScrollView, View, useWindowDimensions } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { getContainer } from '../app/container';
import { Body, Button, Card, EmptyState, Field } from '../components/ui';
import { PhotoThumb, photoSource } from '../components/PhotoThumb';
import { SyncBadge } from '../components/SyncBadge';
import { usePhoto } from '../hooks/useData';
import { useTheme } from '../theme/ThemeProvider';
import { formatCoordinate } from '../utils/geo';
import { getCurrentFix } from '../services/location';
import { deleteLocalFile } from '../services/photos';
import type { RootStackParamList } from '../navigation/types';

export default function PhotoDetailScreen() {
  const nav = useNavigation();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const { params } = useRoute<RouteProp<RootStackParamList, 'PhotoDetail'>>();
  const { data: photo, loading } = usePhoto(params.photoId);
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (photo) setCaption(photo.caption);
  }, [photo?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!photo) {
    return <View style={{ flex: 1, backgroundColor: colors.bg }}>{!loading && <EmptyState icon="image-outline" title="Photo not found" message="It may have been deleted." />}</View>;
  }

  const src = photoSource(photo);
  const aspect = photo.width && photo.height ? photo.height / photo.width : 0.75;

  const saveCaption = async () => {
    await getContainer().journal.updatePhoto(photo.id, { caption });
    nav.goBack();
  };

  const retagWithCurrentLocation = async () => {
    setBusy(true);
    try {
      const fix = await getCurrentFix();
      if (!fix) return Alert.alert('No GPS fix', 'Could not get your location.');
      await getContainer().journal.updatePhoto(photo.id, { latitude: fix.latitude, longitude: fix.longitude });
    } finally {
      setBusy(false);
    }
  };

  const remove = () =>
    Alert.alert('Delete photo?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await getContainer().journal.deletePhoto(photo.id);
          void deleteLocalFile(photo.localUri);
          nav.goBack();
        },
      },
    ]);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {src ? (
          <Image source={src} style={{ width, height: Math.min(width * aspect, width * 1.3), backgroundColor: colors.surfaceAlt }} resizeMode="cover" />
        ) : (
          <PhotoThumb photo={photo} size={width} style={{ borderRadius: 0 }} />
        )}
        <View style={{ padding: 16, gap: 16 }}>
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
              <Body muted size={13}>{new Date(photo.takenAt).toLocaleString()}</Body>
              <SyncBadge dirty={photo.dirty} />
            </View>
            <Body style={{ fontWeight: '600' }}>
              {formatCoordinate(photo.latitude != null && photo.longitude != null ? { latitude: photo.latitude, longitude: photo.longitude } : null)}
            </Body>
            {photo.altitude != null ? <Body muted size={13}>Altitude {Math.round(photo.altitude)} m</Body> : null}
            <Button
              title={photo.latitude == null ? 'Tag with my current location' : 'Re-tag with current location'}
              icon="locate-outline"
              variant="secondary"
              loading={busy}
              style={{ marginTop: 12 }}
              onPress={() => void retagWithCurrentLocation()}
            />
          </Card>
          <Field label="Caption" value={caption} onChangeText={setCaption} placeholder="What’s happening here?" multiline />
          <Button title="Save" icon="checkmark" onPress={() => void saveCaption()} disabled={caption === photo.caption} />
          <Button title="Delete photo" icon="trash-outline" variant="ghost" onPress={remove} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
