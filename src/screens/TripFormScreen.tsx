import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { getContainer } from '../app/container';
import { ValidationError } from '../domain/journalService';
import { Body, Button, Field } from '../components/ui';
import { useTrip } from '../hooks/useData';
import { useTheme } from '../theme/ThemeProvider';
import { todayISO } from '../utils/date';
import type { RootStackParamList } from '../navigation/types';

export default function TripFormScreen() {
  const nav = useNavigation();
  const { params } = useRoute<RouteProp<RootStackParamList, 'TripForm'>>();
  const editingId = params?.tripId;
  const { data: existing } = useTrip(editingId ?? '');
  const { colors } = useTheme();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [startDate, setStartDate] = useState(editingId ? '' : todayISO());
  const [endDate, setEndDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    nav.setOptions({ title: editingId ? 'Edit trip' : 'New trip' });
  }, [editingId, nav]);

  useEffect(() => {
    if (existing) {
      setTitle(existing.title);
      setDescription(existing.description);
      setStartDate(existing.startDate ?? '');
      setEndDate(existing.endDate ?? '');
    }
  }, [existing]);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const { journal } = getContainer();
      const input = { title, description, startDate: startDate || null, endDate: endDate || null };
      if (editingId) {
        await journal.updateTrip(editingId, input);
        nav.goBack();
      } else {
        const trip = await journal.createTrip(input);
        nav.goBack();
        nav.navigate('TripDetail', { tripId: trip.id });
      }
    } catch (e) {
      if (e instanceof ValidationError) setError(e.message);
      else Alert.alert('Could not save', String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
        <Field label="Title" value={title} onChangeText={setTitle} placeholder="e.g. Ladakh road trip" autoFocus={!editingId} />
        <Field label="Notes" value={description} onChangeText={setDescription} placeholder="What’s the plan?" multiline />
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Field label="Start (YYYY-MM-DD)" value={startDate} onChangeText={setStartDate} placeholder="2026-12-01" autoCapitalize="none" keyboardType="numbers-and-punctuation" />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="End (YYYY-MM-DD)" value={endDate} onChangeText={setEndDate} placeholder="optional" autoCapitalize="none" keyboardType="numbers-and-punctuation" />
          </View>
        </View>
        {error ? <Body style={{ color: colors.danger, marginBottom: 12 }}>{error}</Body> : null}
        <Button title={editingId ? 'Save changes' : 'Create trip'} icon="checkmark" onPress={save} loading={saving} />
        <Body muted size={13} style={{ marginTop: 12, textAlign: 'center' }}>
          Saved instantly on this device; synced when you’re online.
        </Body>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
