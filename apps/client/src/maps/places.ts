import type { LatLng } from '@amrevo/domain';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';

export interface PlaceSuggestion { placeId: string; primary: string; secondary: string }
export interface PlaceDetails { placeId: string; address: string; lat: number; lng: number }

/**
 * Place search goes through our API (/geo/*), never straight to a vendor. The key stays on
 * the server, results are cached there, and the vendor can change without an app release.
 */
export interface PlaceSearch {
  autocomplete(q: string, near?: LatLng): Promise<PlaceSuggestion[]>;
  /** Resolving a suggestion ends the billing session; the next keystroke starts a new one. */
  details(placeId: string): Promise<PlaceDetails>;
  reverse(at: LatLng): Promise<string | null>;
}

const newSessionToken = () => Array.from({ length: 24 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');

export function createPlaceSearch(): PlaceSearch {
  let session = newSessionToken();
  return {
    async autocomplete(q, near) {
      const p = new URLSearchParams({ q, session });
      if (near) { p.set('lat', near.lat.toFixed(4)); p.set('lng', near.lng.toFixed(4)); }
      return (await api<{ suggestions: PlaceSuggestion[] }>('GET', `/geo/autocomplete?${p}`, undefined, 8000)).suggestions;
    },
    async details(placeId) {
      const r = await api<PlaceDetails>('GET', `/geo/places/${encodeURIComponent(placeId)}?session=${session}`);
      session = newSessionToken();
      return r;
    },
    async reverse(at) {
      return (await api<{ address: string | null }>('GET', `/geo/reverse?lat=${at.lat.toFixed(5)}&lng=${at.lng.toFixed(5)}`, undefined, 8000)).address;
    },
  };
}

/**
 * Debounced search-as-you-type. Waits 350 ms after the last keystroke and needs 3+ characters,
 * which cuts vendor calls (and data use) several-fold versus searching on every key.
 */
export function usePlaceSuggestions(search: PlaceSearch, query: string, near?: LatLng) {
  const [results, setResults] = useState<PlaceSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 3) { setResults([]); setLoading(false); setError(null); return; }
    const mine = ++seq.current;
    setLoading(true);
    const t = setTimeout(() => {
      search.autocomplete(q, near)
        .then((r) => { if (mine === seq.current) { setResults(r); setError(null); } })
        .catch((e: Error) => { if (mine === seq.current) setError(e.message); })
        .finally(() => { if (mine === seq.current) setLoading(false); });
    }, 350);
    return () => clearTimeout(t);
  }, [query, search, near?.lat, near?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  return { results, loading, error };
}
