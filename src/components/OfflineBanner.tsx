import React from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSyncStore } from '../store/syncStore';
import { useSettingsStore } from '../store/settingsStore';
import { useTheme } from '../theme/ThemeProvider';

export function OfflineBanner() {
  const { colors } = useTheme();
  const isOnline = useSyncStore((s) => s.isOnline);
  const pending = useSyncStore((s) => s.pending);
  const simulated = useSettingsStore((s) => s.simulateOffline);
  if (isOnline) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.text, paddingHorizontal: 16, paddingVertical: 8 }}>
      <Ionicons name="cloud-offline-outline" size={16} color={colors.bg} />
      <Text style={{ color: colors.bg, fontSize: 13, flex: 1 }}>
        {simulated ? 'Simulated offline' : 'Offline'} — everything is saved on this device.
        {pending > 0 ? ` ${pending} change(s) will sync when you reconnect.` : ''}
      </Text>
    </View>
  );
}
