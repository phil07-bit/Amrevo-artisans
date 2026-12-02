import { DEFAULT_TIER_RULES } from '@amrevo/domain';
import { Redirect, router } from 'expo-router';
import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, ErrorText, Field, KV, Row, t } from '../../components/ui';
import { Api, ApiError } from '../../lib/api';
import { useBooking } from '../../lib/booking';
import { band, ghsShort, tierLabel } from '../../lib/format';
import { upcomingSlots } from '../../lib/slots';
import { c, radius } from '../../lib/theme';
import { AppMap } from '../../maps/AppMap';

type Method = 'momo' | 'card' | 'cash';
const METHODS: Array<{ id: Method; label: string }> = [{ id: 'momo', label: 'Mobile Money' }, { id: 'card', label: 'Card' }, { id: 'cash', label: 'Cash' }];
const GPS_RE = /^[A-Z]{2}-?\d{3,4}-?\d{4}$/;

/** Step 3 · Describe and confirm: exact pin, landmark, Ghana Post GPS, when, how to pay. */
export default function Confirm() {
  const { draft, update, reset } = useBooking();
  const tier = draft.tier;
  const mustSchedule = tier ? !DEFAULT_TIER_RULES[tier.tier].instant : false;
  const slots = useMemo(() => upcomingSlots(), []);
  const [description, setDescription] = useState('');
  const [landmark, setLandmark] = useState('');
  const [gps, setGps] = useState('');
  const [when, setWhen] = useState<string | null>(mustSchedule ? null : 'now');
  const [method, setMethod] = useState<Method>('momo');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!tier || !draft.category) return <Redirect href="/" />;

  const gpsClean = gps.trim().toUpperCase();
  const gpsOk = !gpsClean || GPS_RE.test(gpsClean);
  const ready = description.trim().length >= 5 && draft.addressText.trim().length >= 3 && gpsOk && when !== null;

  const book = async () => {
    setBusy(true); setError(null);
    try {
      const job = await Api.createJob({
        serviceId: tier.serviceId, lat: draft.location.lat, lng: draft.location.lng, addressText: draft.addressText.trim(),
        description: description.trim(), paymentMethod: method,
        ...(landmark.trim() ? { landmark: landmark.trim() } : {}),
        ...(gpsClean ? { ghanaPostGps: gpsClean } : {}),
        ...(when && when !== 'now' ? { scheduledFor: when } : {}),
      });
      // TODO(M2): real MoMo/card charge. The dev API marks the call-out paid and starts matching.
      await Api.payCallout(job.id).catch(() => { /* the job screen offers a retry */ });
      // Leave the booking screens off the back stack: home → job.
      router.dismissAll();
      router.push(`/job/${job.id}`);
      reset();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not book. Try again.');
    } finally { setBusy(false); }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={s.wrap} keyboardShouldPersistTaps="handled">
        <View style={s.mapBox}>
          <AppMap style={StyleSheet.absoluteFill} center={draft.location} pickMode
            onCenterChange={(p) => update({ location: p, locationSource: 'pin' })} />
        </View>
        <Text style={t.sub}>Drag the map so the pin sits on your gate. The artisan sees the exact spot only after accepting.</Text>
        <Field label="Address" value={draft.addressText} onChangeText={(v) => update({ addressText: v })} placeholder="House number, street, area" testID="address" />
        <Field label="Landmark" value={landmark} onChangeText={setLandmark} placeholder="Blue gate opposite Shell" maxLength={200} testID="landmark" />
        <Field label="Ghana Post GPS (optional)" value={gps} onChangeText={setGps} autoCapitalize="characters" placeholder="GA-492-7781"
          hint={gpsOk ? undefined : 'Use the format GA-492-7781'} testID="gps" />
        <Field label="What's wrong?" value={description} onChangeText={setDescription} multiline maxLength={1000}
          placeholder="Water leaking under the kitchen sink" testID="description" />

        <Text style={s.label}>When</Text>
        <View style={s.wrapRow}>
          {!mustSchedule && <Choice on={when === 'now'} label="Now" onPress={() => setWhen('now')} testID="when-now" />}
          {slots.slice(0, mustSchedule ? 6 : 3).map((sl) => <Choice key={sl.iso} on={when === sl.iso} label={sl.label} onPress={() => setWhen(sl.iso)} />)}
        </View>
        {mustSchedule && <Text style={t.sub}>{tierLabel(tier.tier)} visits are booked ahead so the artisan can plan.</Text>}

        <Text style={s.label}>Pay the balance with</Text>
        <View style={s.wrapRow}>
          {METHODS.map((m) => <Choice key={m.id} on={method === m.id} label={m.label} onPress={() => setMethod(m.id)} testID={`pay-${m.id}`} />)}
        </View>

        <View style={s.card}>
          <KV rows={[
            [`${tierLabel(tier.tier)} call-out`, ghsShort(tier.calloutFee)],
            ['Labour (quoted on site)', band(tier.bandMin, tier.bandMax)],
            ['Materials', 'at cost, with receipt'],
            ['Pay now', ghsShort(tier.calloutFee), true],
          ]} />
        </View>
        <ErrorText text={error} />
        <Button title={`Pay ${ghsShort(tier.calloutFee)} and find an artisan`} onPress={book} busy={busy} disabled={!ready} testID="book" />
        <Row><Text style={t.sub}>The call-out is credited to labour if you go ahead. If you decline the quote, it covers the artisan's trip.</Text></Row>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Choice({ on, label, onPress, testID }: { on: boolean; label: string; onPress(): void; testID?: string }) {
  return (
    <Pressable onPress={onPress} style={[s.choice, on && s.choiceOn]} accessibilityRole="radio" accessibilityState={{ selected: on }} testID={testID}>
      <Text style={[s.choiceText, on && { color: c.accent }]}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  wrap: { padding: 16, gap: 12, backgroundColor: c.surface, paddingBottom: 40 },
  mapBox: { height: 170, borderRadius: radius.md, overflow: 'hidden' },
  label: { fontSize: 13, fontWeight: '600', color: c.ink },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { borderWidth: 1.5, borderColor: c.line, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 8 },
  choiceOn: { borderColor: c.accent, backgroundColor: c.accentSoft },
  choiceText: { color: c.ink, fontWeight: '600' },
  card: { backgroundColor: c.bg, borderRadius: radius.md, padding: 12 },
});
