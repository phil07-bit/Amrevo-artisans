import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, type StyleProp, StyleSheet, Text, TextInput, type TextInputProps, View, type ViewStyle } from 'react-native';
import { c, radius } from '../lib/theme';

export function Button({ title, onPress, kind = 'primary', disabled, busy, testID }: {
  title: string; onPress(): void; kind?: 'primary' | 'ghost' | 'danger'; disabled?: boolean; busy?: boolean; testID?: string;
}) {
  const off = disabled || busy;
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityState={{ disabled: !!off, busy: !!busy }} disabled={off} onPress={onPress}
      style={({ pressed }) => [s.btn, kind === 'ghost' && s.ghost, kind === 'danger' && s.danger, off && s.off, pressed && !off && s.pressed]}>
      {busy ? <ActivityIndicator color={kind === 'primary' ? c.accentInk : c.ink} /> :
        <Text style={[s.btnText, kind !== 'primary' && { color: kind === 'danger' ? c.bad : c.ink }]}>{title}</Text>}
    </Pressable>
  );
}

export function Sheet({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.sheet, style]}>{children}</View>;
}

export function Pill({ text, tone = 'blue' }: { text: string; tone?: 'blue' | 'good' | 'accent' | 'warn' }) {
  const bg = { blue: c.blueSoft, good: c.goodSoft, accent: c.accentSoft, warn: '#f6ecd2' }[tone];
  const fg = { blue: c.blue, good: c.good, accent: c.accent, warn: c.warn }[tone];
  return <View style={[s.pill, { backgroundColor: bg }]}><Text style={[s.pillText, { color: fg }]}>{text}</Text></View>;
}

export function Field({ label, hint, ...p }: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput placeholderTextColor={c.muted} {...p} style={[s.input, p.multiline && { minHeight: 64, textAlignVertical: 'top' }, p.style]} accessibilityLabel={label} />
      {hint ? <Text style={s.hint}>{hint}</Text> : null}
    </View>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, style]}>{children}</View>;
}

/** Two-column label/amount list used for prices and quotes. */
export function KV({ rows }: { rows: Array<[string, string, boolean?]> }) {
  return (
    <View style={{ gap: 4 }}>
      {rows.map(([k, v, total], i) => (
        <View key={i} style={[s.kv, total && s.kvTotal]}>
          <Text style={[s.kvK, total && s.bold]}>{k}</Text>
          <Text style={[s.kvV, total && s.bold]}>{v}</Text>
        </View>
      ))}
    </View>
  );
}

export function ErrorText({ text }: { text: string | null }) {
  return text ? <Text style={s.error} accessibilityRole="alert">{text}</Text> : null;
}

export const t = StyleSheet.create({
  h1: { fontSize: 22, fontWeight: '800', color: c.ink },
  h2: { fontSize: 18, fontWeight: '800', color: c.ink },
  body: { fontSize: 15, color: c.ink },
  sub: { fontSize: 13, color: c.muted },
  mono: { fontFamily: 'monospace' },
});

const s = StyleSheet.create({
  btn: { backgroundColor: c.accent, borderRadius: radius.md, paddingVertical: 14, alignItems: 'center', minHeight: 48, justifyContent: 'center' },
  ghost: { backgroundColor: c.bg },
  danger: { backgroundColor: c.bg },
  off: { opacity: 0.5 },
  pressed: { opacity: 0.85 },
  btnText: { color: c.accentInk, fontWeight: '700', fontSize: 15 },
  sheet: { backgroundColor: c.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: 16, gap: 12,
    shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 12, elevation: 8 },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start' },
  pillText: { fontSize: 12, fontWeight: '700' },
  label: { fontSize: 13, fontWeight: '600', color: c.ink },
  hint: { fontSize: 12, color: c.muted },
  input: { borderWidth: 1, borderColor: c.line, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: c.ink, backgroundColor: c.surface },
  kv: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  kvTotal: { borderTopWidth: 1, borderTopColor: c.line, paddingTop: 6, marginTop: 2 },
  kvK: { color: c.muted, fontSize: 14, flex: 1 },
  kvV: { color: c.ink, fontSize: 14, fontVariant: ['tabular-nums'] },
  bold: { fontWeight: '700', color: c.ink },
  error: { color: c.bad, fontSize: 14 },
});
