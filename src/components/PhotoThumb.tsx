import React from 'react';
import { Image, View, type StyleProp, type ImageStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Photo } from '../types/models';
import { useTheme } from '../theme/ThemeProvider';

/** Prefers the on-device file (works offline); falls back to the server copy for photos from other devices. */
export function photoSource(p: Pick<Photo, 'localUri' | 'remoteUrl'>) {
  const uri = p.localUri || (p.remoteUrl && /^https?:/.test(p.remoteUrl) ? p.remoteUrl : null);
  return uri ? { uri } : null;
}

export function PhotoThumb({ photo, size = 96, style }: { photo: Pick<Photo, 'localUri' | 'remoteUrl'>; size?: number; style?: StyleProp<ImageStyle> }) {
  const { colors } = useTheme();
  const src = photoSource(photo);
  if (!src) {
    return (
      <View style={[{ width: size, height: size, borderRadius: 10, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }, style as any]}>
        <Ionicons name="image-outline" size={size / 3} color={colors.textMuted} />
      </View>
    );
  }
  return <Image source={src} style={[{ width: size, height: size, borderRadius: 10, backgroundColor: colors.surfaceAlt }, style]} />;
}
