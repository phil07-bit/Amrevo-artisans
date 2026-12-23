import { Redirect, router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Sheet, t } from '../../components/ui';
import { useBooking } from '../../lib/booking';
import { band, ghsShort, TIER_BLURB, TIER_ICON, tierLabel } from '../../lib/format';
import { c, radius } from '../../lib/theme';
import { AppMap } from '../../maps/AppMap';

/** Step 2 · Pick a service tier, the "ride type" moment: call-out fee now, labour band on site. */
export default function TierScreen() {
  const { draft, update } = useBooking();
  const cat = draft.category;
  if (!cat) return <Redirect href="/" />;

  return (
    <View style={{ flex: 1 }}>
      <AppMap style={{ flex: 1, minHeight: 140 }} center={draft.location} pins={[{ id: 'job', at: draft.location, kind: 'job' }]} />
      <Sheet>
        <Text style={t.h2}>{cat.name}</Text>
        <ScrollView style={{ maxHeight: 340 }} contentContainerStyle={{ gap: 8 }}>
          {cat.tiers.map((tr) => {
            const on = draft.tier?.serviceId === tr.serviceId;
            return (
              <Pressable key={tr.serviceId} onPress={() => update({ tier: tr })} style={[s.opt, on && s.optOn]}
                accessibilityRole="radio" accessibilityState={{ selected: on }} testID={`tier-${tr.tier}`}>
                <View style={s.icon}><Text style={s.iconText}>{TIER_ICON[tr.tier]}</Text></View>
                <View style={{ flex: 1 }}>
                  <Text style={s.name}>{tierLabel(tr.tier)}</Text>
                  <Text style={t.sub}>{TIER_BLURB[tr.tier]}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={s.price}>{ghsShort(tr.calloutFee)}</Text>
                  <Text style={t.sub}>{tr.bandMax === null ? 'then quote' : `+ ${band(tr.bandMin, tr.bandMax).replace('GHS ', '')}`}</Text>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
        <Text style={t.sub}>You pay the call-out fee now. It is credited to labour if you go ahead with the quote.</Text>
        <Button title={draft.tier ? `Choose ${tierLabel(draft.tier.tier)}` : 'Pick a tier'} disabled={!draft.tier}
          onPress={() => router.push('/book/confirm')} testID="choose-tier" />
      </Sheet>
    </View>
  );
}

const s = StyleSheet.create({
  opt: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1.5, borderColor: c.line, borderRadius: radius.md, padding: 10, backgroundColor: c.surface },
  optOn: { borderColor: c.accent, backgroundColor: c.accentSoft },
  icon: { width: 40, height: 40, borderRadius: 10, backgroundColor: c.blueSoft, alignItems: 'center', justifyContent: 'center' },
  iconText: { color: c.blue, fontWeight: '700', fontSize: 12 },
  name: { fontWeight: '700', color: c.ink, fontSize: 15 },
  price: { fontWeight: '700', color: c.ink, fontVariant: ['tabular-nums'] },
});
