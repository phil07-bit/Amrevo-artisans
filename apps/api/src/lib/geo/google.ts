import type { LatLng } from '@amrevo/domain';
import { type GeoProvider, GeoUpstreamError, type PlaceDetails, type PlaceSuggestion } from './types';

type Fetch = typeof fetch;

/**
 * Google Places API (New) + Geocoding API. Server-side key only: restrict it by API
 * (Places API (New), Geocoding API) and by your server's IP address in Cloud Console.
 *
 * Cost notes:
 * - Autocomplete uses session tokens, so a search that ends in a details lookup is billed per session.
 * - Details asks only for id, formattedAddress and location (the cheapest "Essentials" field set).
 *   The display name comes from the autocomplete suggestion instead.
 */
export class GoogleGeoProvider implements GeoProvider {
  readonly name = 'google';
  constructor(private readonly key: string, private readonly fetchImpl: Fetch = fetch, private readonly timeoutMs = 5000) {
    if (!key) throw new Error('GoogleGeoProvider needs an API key');
  }

  async autocomplete(input: string, opts: { near?: LatLng; sessionToken?: string }): Promise<PlaceSuggestion[]> {
    const body: Record<string, unknown> = { input, includedRegionCodes: ['gh'], languageCode: 'en' };
    if (opts.sessionToken) body.sessionToken = opts.sessionToken;
    if (opts.near) body.locationBias = { circle: { center: { latitude: opts.near.lat, longitude: opts.near.lng }, radius: 30000 } };
    const json = await this.call<{ suggestions?: Array<{ placePrediction?: {
      placeId: string; text?: { text: string };
      structuredFormat?: { mainText?: { text: string }; secondaryText?: { text: string } };
    } }> }>('https://places.googleapis.com/v1/places:autocomplete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': this.key },
      body: JSON.stringify(body),
    });
    return (json.suggestions ?? []).flatMap((s) => {
      const p = s.placePrediction;
      if (!p) return [];
      return [{
        placeId: p.placeId,
        primary: p.structuredFormat?.mainText?.text ?? p.text?.text ?? '',
        secondary: p.structuredFormat?.secondaryText?.text ?? '',
      }];
    });
  }

  async placeDetails(placeId: string, opts: { sessionToken?: string }): Promise<PlaceDetails | null> {
    const qs = opts.sessionToken ? `?sessionToken=${encodeURIComponent(opts.sessionToken)}` : '';
    try {
      const json = await this.call<{ id: string; formattedAddress?: string; location?: { latitude: number; longitude: number } }>(
        `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}${qs}`,
        { headers: { 'X-Goog-Api-Key': this.key, 'X-Goog-FieldMask': 'id,formattedAddress,location' } });
      if (!json.location) return null;
      return { placeId: json.id, address: json.formattedAddress ?? '', lat: json.location.latitude, lng: json.location.longitude };
    } catch (e) {
      if (e instanceof GeoUpstreamError && e.status === 404) return null;
      throw e;
    }
  }

  async reverseGeocode(p: LatLng): Promise<{ address: string } | null> {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${p.lat},${p.lng}&region=gh&key=${encodeURIComponent(this.key)}`;
    const json = await this.call<{ status: string; results?: Array<{ formatted_address: string }>; error_message?: string }>(url, {});
    if (json.status === 'ZERO_RESULTS') return null;
    if (json.status !== 'OK') throw new GeoUpstreamError(`Geocoding failed: ${json.status} ${json.error_message ?? ''}`.trim());
    const first = json.results?.[0];
    return first ? { address: first.formatted_address } : null;
  }

  private async call<T>(url: string, init: RequestInit): Promise<T> {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(url, { ...init, signal: ctl.signal });
      if (!res.ok) {
        // Never echo the upstream body to clients: it can contain the request URL with the key.
        throw new GeoUpstreamError(`Maps provider returned ${res.status}`, res.status);
      }
      return (await res.json()) as T;
    } catch (e) {
      if (e instanceof GeoUpstreamError) throw e;
      throw new GeoUpstreamError(ctl.signal.aborted ? 'Maps provider timed out' : 'Maps provider unreachable');
    } finally {
      clearTimeout(t);
    }
  }
}
