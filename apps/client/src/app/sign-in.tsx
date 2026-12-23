import { normaliseGhPhone } from '@amrevo/domain';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, ErrorText, Field, t } from '../components/ui';
import { Api, ApiError, setToken } from '../lib/api';
import { useSession } from '../lib/session';
import { DEMO } from '../lib/config';
import { c } from '../lib/theme';

/** Phone + SMS code sign-in. A first-time user is asked for a name the artisan will see. */
export default function SignIn() {
  const { signIn } = useSession();
  const [step, setStep] = useState<'phone' | 'code' | 'name'>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [pendingToken, setPendingToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(e instanceof ApiError || e instanceof RangeError ? e.message : 'Something went wrong. Try again.'); }
    finally { setBusy(false); }
  };

  const sendCode = () => run(async () => {
    const e164 = normaliseGhPhone(phone); // validates before spending an SMS
    await Api.requestOtp(e164);
    setStep('code');
  });

  const verify = () => run(async () => {
    const r = await Api.verifyOtp(normaliseGhPhone(phone), code.trim());
    if (r.user.name) { await signIn(r.token); return; }
    setPendingToken(r.token);
    setStep('name');
  });

  const saveName = () => run(async () => {
    setToken(pendingToken);
    await Api.setName(name.trim());
    await signIn(pendingToken!);
  });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.surface }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.wrap}>
        <View style={{ gap: 6 }}>
          <Text style={s.brand}>Amrevo Artisans</Text>
          <Text style={t.sub}>Book a vetted plumber, electrician or AC technician near you.</Text>
        </View>
        {step === 'phone' && <>
          <Field label="Your phone number" placeholder="024 123 4567" keyboardType="phone-pad" autoComplete="tel" value={phone} onChangeText={setPhone} testID="phone" />
          <Button title="Send code" onPress={sendCode} busy={busy} disabled={phone.replace(/\D/g, '').length < 9} testID="send-code" />
        </>}
        {step === 'code' && <>
          <Field label={`Enter the 6-digit code sent to ${phone}`} placeholder="123456" keyboardType="number-pad" autoComplete="sms-otp" maxLength={6} value={code} onChangeText={setCode} testID="code" />
          <Button title="Continue" onPress={verify} busy={busy} disabled={code.trim().length !== 6} testID="verify" />
          <Button title="Use a different number" kind="ghost" onPress={() => { setStep('phone'); setCode(''); }} />
        </>}
        {step === 'name' && <>
          <Field label="What should artisans call you?" placeholder="e.g. Ama Mensah" autoComplete="name" value={name} onChangeText={setName} testID="name" />
          <Button title="Done" onPress={saveName} busy={busy} disabled={name.trim().length < 2} testID="save-name" />
        </>}
        <ErrorText text={error} />
        {DEMO && <Text style={s.demo}>Demo preview: use any Ghana number (e.g. 024 123 4567) and the code 123456. No SMS is sent and no money moves; a pretend artisan takes your job.</Text>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, padding: 24, gap: 16, justifyContent: 'center', maxWidth: 480, width: '100%', alignSelf: 'center' },
  demo: { fontSize: 13, color: c.blue, backgroundColor: c.blueSoft, padding: 10, borderRadius: 8 },
  brand: { fontSize: 30, fontWeight: '800', color: c.ink },
});
