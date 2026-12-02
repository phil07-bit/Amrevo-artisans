import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { ErrorText, Field, t } from '../components/ui';
import { useBooking } from '../lib/booking';
import { c } from '../lib/theme';
import { createPlaceSearch, usePlaceSuggestions } from '../maps/places';

/** Place search. Picking a result moves the pin; the user can still drag it to their exact gate. */
export default function Search() {
  const { draft, update } = useBooking();
  const places = useMemo(createPlaceSearch, []);
  const [q, setQ] = useState('');
  const { results, loading, error } = usePlaceSuggestions(places, q, draft.location);
  const [pickError, setPickError] = useState<string | null>(null);

  const pick = async (placeId: string, label: string) => {
    try {
      const p = await places.details(placeId);
      update({ location: { lat: p.lat, lng: p.lng }, addressText: p.address || label, locationSource: 'search' });
      router.back();
    } catch (e) { setPickError((e as Error).message); }
  };

  return (
    <View style={s.wrap}>
      <Field label="Area, street or landmark" placeholder="e.g. A&C Mall, East Legon" autoFocus value={q} onChangeText={setQ} testID="search-input" />
      {loading && <ActivityIndicator color={c.accent} />}
      <ErrorText text={error ?? pickError} />
      <FlatList data={results} keyExtractor={(r) => r.placeId} keyboardShouldPersistTaps="handled"
        ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: c.line }} />}
        renderItem={({ item }) => (
          <Pressable style={s.row} onPress={() => pick(item.placeId, item.primary)} testID={`place-${item.placeId}`}>
            <Text style={t.body}>{item.primary}</Text>
            <Text style={t.sub}>{item.secondary}</Text>
          </Pressable>
        )}
        ListEmptyComponent={q.trim().length >= 3 && !loading ? <Text style={t.sub}>No matches. Close this and drag the map to your location.</Text> : undefined}
      />
      <Text style={t.sub}>Many homes have no street address. After picking an area, drag the map so the pin sits on your gate.</Text>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, padding: 16, gap: 12, backgroundColor: c.surface },
  row: { paddingVertical: 12, gap: 2 },
});
