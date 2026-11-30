import React, { useCallback, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { EmptyState, Field } from '../components/ui';
import { TripCard } from '../components/TripCard';
import { OfflineBanner } from '../components/OfflineBanner';
import { useTrips } from '../hooks/useData';
import { useTheme } from '../theme/ThemeProvider';
import type { TripSummary } from '../db/repositories/journalRepo';

export default function TripListScreen() {
  const nav = useNavigation();
  const { colors } = useTheme();
  const [search, setSearch] = useState('');
  const { data: trips } = useTrips(search);

  const renderItem = useCallback(
    ({ item }: { item: TripSummary }) => <TripCard trip={item} onPress={() => nav.navigate('TripDetail', { tripId: item.id })} />,
    [nav],
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <OfflineBanner />
      <FlatList
        data={trips}
        keyExtractor={(t) => t.id}
        renderItem={renderItem}
        contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        ListHeaderComponent={<Field label="Search trips" placeholder="Title or notes…" value={search} onChangeText={setSearch} autoCorrect={false} clearButtonMode="while-editing" />}
        ListEmptyComponent={
          <EmptyState icon="book-outline" title={search ? 'No matches' : 'Your trip log is empty'} message={search ? 'Try a different search.' : 'Tap + to log your first trip. It works offline.'} />
        }
        initialNumToRender={8}
        windowSize={7}
        removeClippedSubviews
      />
      <Pressable
        accessibilityLabel="New trip"
        onPress={() => nav.navigate('TripForm')}
        style={({ pressed }) => ({
          position: 'absolute', right: 20, bottom: 24, width: 60, height: 60, borderRadius: 30,
          backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center',
          shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 6,
          transform: [{ scale: pressed ? 0.94 : 1 }],
        })}
      >
        <Ionicons name="add" size={30} color={colors.onPrimary} />
      </Pressable>
    </View>
  );
}
