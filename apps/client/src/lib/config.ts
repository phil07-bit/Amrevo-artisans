import Constants from 'expo-constants';
import { Platform } from 'react-native';

const extra = (Constants.expoConfig?.extra ?? {}) as { apiUrl?: string; googleMapsConfigured?: { android: boolean; ios: boolean } };

/**
 * API base URL. Set EXPO_PUBLIC_API_URL (see .env.example). The Android emulator reaches the
 * host machine at 10.0.2.2; a physical phone needs the computer's LAN IP.
 */
export const API_URL: string = process.env.EXPO_PUBLIC_API_URL
  ?? extra.apiUrl
  ?? (Platform.OS === 'android' ? 'http://10.0.2.2:3000' : 'http://localhost:3000');

/** Whether a Google Maps SDK key was baked into this build (see app.config.ts). */
export const GOOGLE_MAPS_CONFIGURED = {
  android: extra.googleMapsConfigured?.android ?? false,
  ios: extra.googleMapsConfigured?.ios ?? false,
};

/** Used when location permission is refused or unavailable: East Legon, the pilot area. */
export const DEFAULT_CENTER = { lat: 5.6370, lng: -0.1600 };

/**
 * Demo mode: the API and a pretend artisan run inside the app (src/demo), so a hosted web
 * preview works with no server. Set EXPO_PUBLIC_DEMO=1 at build time.
 */
export const DEMO = process.env.EXPO_PUBLIC_DEMO === '1';
