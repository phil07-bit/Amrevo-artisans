/**
 * Google Maps JavaScript API for the web build. Loaded only when EXPO_PUBLIC_GOOGLE_MAPS_WEB_KEY
 * is set at build time; without it the web build uses the schematic map and the offline
 * place list. This key is visible to anyone who opens the page (true of every browser maps key),
 * so it must be restricted by website in Google Cloud Console: see docs/MAPS_SETUP.md.
 *
 * Typed loosely on purpose, to avoid a @types/google.maps dependency for one file.
 */
import { Platform } from 'react-native';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const GOOGLE_WEB_KEY: string = process.env.EXPO_PUBLIC_GOOGLE_MAPS_WEB_KEY ?? '';
export const googleWebEnabled = Platform.OS === 'web' && GOOGLE_WEB_KEY.length > 0;

let loading: Promise<any> | null = null;
let authFailed = false;
const authListeners = new Set<() => void>();
export const googleAuthFailed = () => authFailed;
/** Subscribe to Google rejecting the key, so the map can fall back instead of showing an error tile. */
export function onGoogleAuthFailure(fn: () => void): () => void {
  if (authFailed) fn();
  authListeners.add(fn);
  return () => authListeners.delete(fn);
}

/** Load the Maps JS API once. Resolves to the global `google.maps` namespace. */
export function loadGoogleMaps(): Promise<any> {
  if (!googleWebEnabled) return Promise.reject(new Error('Google Maps web key not configured'));
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const g = (globalThis as any).google;
    if (g?.maps?.importLibrary) return resolve(g.maps);
    const cb = '__amrevoMapsReady';
    (globalThis as any)[cb] = () => resolve((globalThis as any).google.maps);
    // Google calls this if the key is rejected (wrong restriction, API not enabled, no billing).
    (globalThis as any).gm_authFailure = () => {
      console.error('Google Maps rejected the web key. Check its website restrictions, enabled APIs and billing.');
      authFailed = true;
      authListeners.forEach((f) => f());
    };
    const s = document.createElement('script');
    const q = new URLSearchParams({ key: GOOGLE_WEB_KEY, v: 'weekly', loading: 'async', callback: cb, region: 'GH', language: 'en' });
    s.src = `https://maps.googleapis.com/maps/api/js?${q}`;
    s.async = true;
    s.onerror = () => { loading = null; reject(new Error('Could not load Google Maps. Check your connection.')); };
    document.head.appendChild(s);
  });
  return loading;
}

const lib = async (name: string) => (await loadGoogleMaps()).importLibrary(name);

// ---- Place search in the browser (used by the demo backend when a web key is set) ----

const sessions = new Map<string, any>();
const sessionFor = async (id?: string) => {
  if (!id) return undefined;
  if (!sessions.has(id)) {
    const { AutocompleteSessionToken } = await lib('places');
    sessions.set(id, new AutocompleteSessionToken());
  }
  return sessions.get(id);
};

/** Places API (New) autocomplete, restricted to Ghana and biased to where the pin is. */
export async function googleAutocomplete(input: string, near?: { lat: number; lng: number }, session?: string) {
  const { AutocompleteSuggestion } = await lib('places');
  const req: any = { input, includedRegionCodes: ['gh'], language: 'en', sessionToken: await sessionFor(session) };
  if (near) req.locationBias = { center: { lat: near.lat, lng: near.lng }, radius: 30000 };
  const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions(req);
  return (suggestions as any[]).flatMap((s) => {
    const p = s.placePrediction;
    if (!p) return [];
    return [{ placeId: p.placeId as string, primary: (p.mainText?.text ?? p.text?.text ?? '') as string, secondary: (p.secondaryText?.text ?? '') as string }];
  });
}

/** Resolve a suggestion to coordinates. Ends the billing session. */
export async function googlePlaceDetails(placeId: string, session?: string) {
  const { Place } = await lib('places');
  const place = new Place({ id: placeId, requestedLanguage: 'en' });
  // Only the cheapest fields; the name comes from the suggestion.
  await place.fetchFields({ fields: ['formattedAddress', 'location'] });
  if (session) sessions.delete(session);
  if (!place.location) return null;
  return { placeId, address: (place.formattedAddress ?? '') as string, lat: place.location.lat() as number, lng: place.location.lng() as number };
}

/** Address for a dropped pin (Geocoding API). */
export async function googleReverse(at: { lat: number; lng: number }): Promise<string | null> {
  const { Geocoder } = await lib('geocoding');
  try {
    const { results } = await new Geocoder().geocode({ location: at, region: 'gh' });
    return results?.[0]?.formatted_address ?? null;
  } catch (e: any) {
    if (e?.code === 'ZERO_RESULTS') return null;
    throw e;
  }
}
