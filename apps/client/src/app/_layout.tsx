import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BookingProvider } from '../lib/booking';
import { SessionProvider, useSession } from '../lib/session';
import { c } from '../lib/theme';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <BookingProvider>
          <StatusBar style="dark" />
          <Routes />
        </BookingProvider>
      </SessionProvider>
    </SafeAreaProvider>
  );
}

function Routes() {
  const { ready, token } = useSession();
  if (!ready) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={c.accent} /></View>;
  return (
    <Stack screenOptions={{ headerTintColor: c.ink, headerShadowVisible: false, headerStyle: { backgroundColor: c.surface }, contentStyle: { backgroundColor: c.bg } }}>
      <Stack.Protected guard={!!token}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="search" options={{ title: 'Where do you need help?', presentation: 'modal' }} />
        <Stack.Screen name="book/tier" options={{ title: 'Choose a service' }} />
        <Stack.Screen name="book/confirm" options={{ title: 'Confirm booking' }} />
        <Stack.Screen name="job/[id]" options={{ title: 'Your job', headerBackTitle: 'Home' }} />
        <Stack.Screen name="jobs" options={{ title: 'Your jobs' }} />
      </Stack.Protected>
      <Stack.Protected guard={!token}>
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );
}
