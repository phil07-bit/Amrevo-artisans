import type { LatLng } from '@amrevo/domain';

/** One row in the search dropdown. */
export interface PlaceSuggestion { placeId: string; primary: string; secondary: string }

/** A resolved place the client can drop a pin on. */
export interface PlaceDetails { placeId: string; address: string; lat: number; lng: number }

/**
 * Place search and geocoding. The apps never call a maps vendor for search directly:
 * they call our /geo routes, which go through this interface. Swapping vendor
 * (Google, Mapbox, a self-hosted Nominatim/Photon) means writing one class.
 *
 * `sessionToken` groups the keystrokes of one search with the final details lookup;
 * vendors that support it (Google) bill the whole session as one unit.
 */
export interface GeoProvider {
  readonly name: string;
  autocomplete(input: string, opts: { near?: LatLng; sessionToken?: string }): Promise<PlaceSuggestion[]>;
  placeDetails(placeId: string, opts: { sessionToken?: string }): Promise<PlaceDetails | null>;
  reverseGeocode(p: LatLng): Promise<{ address: string } | null>;
}

export class GeoUpstreamError extends Error {
  constructor(message: string, public readonly status?: number) { super(message); this.name = 'GeoUpstreamError'; }
}
