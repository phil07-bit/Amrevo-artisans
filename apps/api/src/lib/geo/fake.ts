import { haversineM, type LatLng } from '@amrevo/domain';
import type { GeoProvider, PlaceDetails, PlaceSuggestion } from './types';

/**
 * Offline stand-in used when no Google key is configured: a small list of well-known Accra
 * and Tema places. Coordinates are APPROXIMATE (good to a few hundred metres) and exist so
 * the booking flow works in development, not for real dispatch.
 */
const PLACES: Array<{ id: string; name: string; area: string; lat: number; lng: number }> = [
  { id: 'dev:east-legon', name: 'East Legon', area: 'Accra', lat: 5.6370, lng: -0.1600 },
  { id: 'dev:ac-mall', name: 'A&C Mall', area: 'East Legon, Accra', lat: 5.6390, lng: -0.1590 },
  { id: 'dev:accra-mall', name: 'Accra Mall', area: 'Tetteh Quarshie, Accra', lat: 5.6225, lng: -0.1735 },
  { id: 'dev:palace-mall', name: 'Palace Mall', area: 'Spintex Road, Accra', lat: 5.6360, lng: -0.1130 },
  { id: 'dev:spintex', name: 'Spintex Road', area: 'Accra', lat: 5.6330, lng: -0.1050 },
  { id: 'dev:kotoka', name: 'Kotoka International Airport', area: 'Airport, Accra', lat: 5.6052, lng: -0.1668 },
  { id: 'dev:airport-res', name: 'Airport Residential Area', area: 'Accra', lat: 5.6030, lng: -0.1800 },
  { id: 'dev:osu-oxford', name: 'Oxford Street', area: 'Osu, Accra', lat: 5.5560, lng: -0.1820 },
  { id: 'dev:labone', name: 'Labone', area: 'Accra', lat: 5.5650, lng: -0.1700 },
  { id: 'dev:cantonments', name: 'Cantonments', area: 'Accra', lat: 5.5790, lng: -0.1720 },
  { id: 'dev:legon', name: 'University of Ghana', area: 'Legon, Accra', lat: 5.6508, lng: -0.1870 },
  { id: 'dev:madina', name: 'Madina Market', area: 'Madina, Accra', lat: 5.6690, lng: -0.1660 },
  { id: 'dev:adenta', name: 'Adenta Barrier', area: 'Adenta, Accra', lat: 5.7070, lng: -0.1660 },
  { id: 'dev:dzorwulu', name: 'Dzorwulu', area: 'Accra', lat: 5.6100, lng: -0.2000 },
  { id: 'dev:achimota-mall', name: 'Achimota Mall', area: 'Achimota, Accra', lat: 5.6260, lng: -0.2290 },
  { id: 'dev:circle', name: 'Kwame Nkrumah Circle', area: 'Accra', lat: 5.5700, lng: -0.2150 },
  { id: 'dev:tema-c1', name: 'Community 1', area: 'Tema', lat: 5.6700, lng: -0.0170 },
  { id: 'dev:east-airport', name: 'East Airport', area: 'Accra', lat: 5.6150, lng: -0.1500 },
];

export class FakeGeoProvider implements GeoProvider {
  readonly name = 'fake';

  async autocomplete(input: string, opts: { near?: LatLng }): Promise<PlaceSuggestion[]> {
    const q = input.trim().toLowerCase();
    const hits = PLACES.filter((p) => `${p.name} ${p.area}`.toLowerCase().includes(q));
    if (opts.near) hits.sort((a, b) => haversineM(opts.near!, a) - haversineM(opts.near!, b));
    return hits.slice(0, 5).map((p) => ({ placeId: p.id, primary: p.name, secondary: p.area }));
  }

  async placeDetails(placeId: string): Promise<PlaceDetails | null> {
    const p = PLACES.find((x) => x.id === placeId);
    return p ? { placeId: p.id, address: `${p.name}, ${p.area}`, lat: p.lat, lng: p.lng } : null;
  }

  async reverseGeocode(at: LatLng): Promise<{ address: string } | null> {
    let best = PLACES[0]!, bestD = Infinity;
    for (const p of PLACES) { const d = haversineM(at, p); if (d < bestD) { best = p; bestD = d; } }
    return bestD > 25_000 ? null : { address: `Near ${best.name}, ${best.area}` };
  }
}
