import React from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';

/** Per-record sync state: "Synced" once the server has confirmed it, "Pending" while queued locally. */
export function SyncBadge({ dirty, compact }: { dirty: boolean; compact?: boolean }) {
  const { colors } = useTheme();
  const color = dirty ? colors.warning : colors.accent;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }} accessibilityLabel={dirty ? 'Pending sync' : 'Synced'}>
      <Ionicons name={dirty ? 'cloud-upload-outline' : 'cloud-done-outline'} size={14} color={color} />
      {!compact && <Text style={{ color, fontSize: 12, fontWeight: '600' }}>{dirty ? 'Pending' : 'Synced'}</Text>}
    </View>
  );
}
