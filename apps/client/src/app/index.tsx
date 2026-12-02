import { isTerminal, type LatLng } from '@amrevo/domain';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, ErrorText, Row, Sheet, t } from '../components/ui';
import { Api, ApiError, type JobSummary } from '../lib/api';
import { useBooking } from '../lib/booking';
import { DEMO } from '../lib/config';
import { useDevicePosition } from '../lib/hooks';
import { c, radius } from '../lib/theme';
import { AppMap } from '../maps/AppMap';
import { createPlaceSearch } from '../maps/places';

/** Step 1 · Home map: where, and which trade. */
export default function Home() {
  const { draft, update, catalog, setCatalog } = useBooking();
  const { pos, status } = useDevicePosition();
  const places = useMemo(createPlaceSearch, []);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<JobSummary | null>(null);
  const [resolving, setResolving] = useState(false);

  const reverse = useCallback(async (at: LatLng, source: 'gps' | 'pin') => {
    update({ location: at, locationSource: source });
    setResolving(true);
    try { update({ addressText: (await places.reverse(at)) ?? '' }); }
    catch { update({ addressText: '' }); } // the confirm screen lets them type it
    finally { setResolving(false); }
  }, [places, update]);

  // First GPS fix moves the pin, unless the user already searched or dragged.
  useEffect(() => {
    if (pos && (draft.locationSource === 'default')) void reverse(pos, 'gps');
  }, [pos]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (status === 'denied' && draft.locationSource === 'default' && !draft.addressText) void reverse(draft.location, 'pin');
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!catalog) Api.catalog().then(setCatalog).catch((e: ApiError) => setError(e.message));
    Api.jobs().then((js) => setActive(js.find((j) => !isTerminal(j.state)) ?? null)).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const go = () => {
    if (!draft.category) return;
    router.push('/book/tier');
  };

  return (
    <View style={{ flex: 1 }}>
      <AppMap style={StyleSheet.absoluteFill} center={draft.location} pickMode onCenterChange={(p) => reverse(p, 'pin')} />
      <SafeAreaView edges={['top']} style={s.top} pointerEvents="box-none">
        <Pressable style={s.search} onPress={() => router.push('/search')} accessibilityRole="search" testID="address-bar">
          <Text style={s.searchIcon}>⌕</Text>
          <View style={{ flex: 1 }}>
            <Text style={t.sub}>Job location</Text>
            <Text numberOfLines={1} style={t.body}>
              {resolving ? 'Finding address…' : draft.addressText || (status === 'pending' ? 'Finding you…' : 'Search, or drag the map to your gate')}
            </Text>
          </View>
        </Pressable>
        {DEMO && !active && <Text style={s.demo}>Demo preview · a pretend artisan will take your job</Text>}
        {active && (
          <Pressable style={s.active} onPress={() => router.push(`/job/${active.id}`)} testID="active-job">
            <Text style={s.activeText}>{active.category} · {active.state.replace(/_/g, ' ')} · View job ›</Text>
          </Pressable>
        )}
      </SafeAreaView>
      <Sheet style={s.sheet}>
        <Row>
          <Text style={t.h2}>What needs fixing?</Text>
          <Pressable onPress={() => router.push('/jobs')} hitSlop={8}><Text style={s.link}>Your jobs</Text></Pressable>
        </Row>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {(catalog?.categories ?? []).map((cat) => {
            const on = draft.category?.id === cat.id;
            return (
              <Pressable key={cat.id} onPress={() => update({ category: cat, tier: null })} style={[s.chip, on && s.chipOn]}
                accessibilityRole="radio" accessibilityState={{ selected: on }} testID={`cat-${cat.id}`}>
                <Text style={[s.chipText, on && { color: c.surface }]}>{cat.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <ErrorText text={error} />
        <Button title={draft.category ? `Continue with ${draft.category.name}` : 'Pick a trade'} onPress={go} disabled={!draft.category} testID="continue" />
      </Sheet>
    </View>
  );
}

const s = StyleSheet.create({
  top: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 16, paddingTop: 8, gap: 8 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.surface, borderRadius: radius.md, padding: 12,
    shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 8, elevation: 4 },
  searchIcon: { fontSize: 20, color: c.muted },
  active: { backgroundColor: c.ink, borderRadius: radius.md, padding: 12 },
  activeText: { color: c.surface, fontWeight: '700' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingBottom: 28 },
  demo: { alignSelf: 'flex-start', fontSize: 12, fontWeight: '600', color: c.blue, backgroundColor: c.blueSoft, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, overflow: 'hidden' },
  link: { color: c.blue, fontWeight: '600' },
  chip: { borderWidth: 1, borderColor: c.line, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: c.surface },
  chipOn: { backgroundColor: c.ink, borderColor: c.ink },
  chipText: { color: c.ink, fontWeight: '600' },
});
