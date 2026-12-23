import type { ExpoConfig } from 'expo/config';

/**
 * Maps SDK keys are read from the environment at build time (EAS secrets or a local .env),
 * never committed. Each key must be restricted in Google Cloud Console:
 *   Android key → "Maps SDK for Android", app restriction: package com.amrevo.client + SHA-1
 *   iOS key     → "Maps SDK for iOS",     app restriction: bundle id com.amrevo.client
 * Without keys the app still runs: Android shows a schematic map, iOS falls back to Apple Maps.
 */
const androidKey = process.env.GOOGLE_MAPS_ANDROID_KEY ?? '';
const iosKey = process.env.GOOGLE_MAPS_IOS_KEY ?? '';

const config: ExpoConfig = {
  name: 'Amrevo Artisans',
  slug: 'amrevo-client',
  scheme: 'amrevo',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  ios: {
    bundleIdentifier: 'com.amrevo.client',
    supportsTablet: false,
  },
  android: {
    package: 'com.amrevo.client',
    adaptiveIcon: {
      backgroundColor: '#FDE9DC',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    // Only what the client app needs: foreground location to place the job pin.
    permissions: ['ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION'],
    predictiveBackGestureEnabled: false,
  },
  web: { favicon: './assets/favicon.png' },
  plugins: [
    'expo-router',
    'expo-secure-store',
    ['expo-location', { locationWhenInUsePermission: 'Amrevo uses your location to place the job pin so the artisan finds your gate.' }],
    ['react-native-maps', { ...(androidKey ? { androidGoogleMapsApiKey: androidKey } : {}), ...(iosKey ? { iosGoogleMapsApiKey: iosKey } : {}) }],
  ],
  experiments: { typedRoutes: false },
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL,
    googleMapsConfigured: { android: !!androidKey, ios: !!iosKey },
  },
};

export default config;
