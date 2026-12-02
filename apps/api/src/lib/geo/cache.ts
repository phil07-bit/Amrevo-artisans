import type { LatLng } from '@amrevo/domain';
import type { GeoProvider, PlaceDetails, PlaceSuggestion } from './types';

/** Small in-process TTL + LRU cache. Enough for one API instance; move to Redis when scaling out. */
export class TtlLru<V> {
  private map = new Map<string, { v: V; exp: number }>();
  constructor(private readonly max: number, private readonly ttlMs: number, private readonly now: () => number = Date.now) {}
  get(k: string): V | undefined {
    const e = this.map.get(k);
    if (!e) return undefined;
    if (e.exp <= this.now()) { this.map.delete(k); return undefined; }
    this.map.delete(k); this.map.set(k, e); // refresh recency
    return e.v;
  }
  set(k: string, v: V) {
    this.map.delete(k);
    this.map.set(k, { v, exp: this.now() + this.ttlMs });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value!);
  }
}

/**
 * Caching decorator. Place details and reverse geocodes are stable, so cache them for a day.
 * Autocomplete is cached briefly by text and coarse area (~11 km): many clients type the same
 * neighbourhood names, and every cache hit is a vendor call not paid for.
 * Note: Google's terms limit how long Places content may be stored; keep TTLs short and in memory.
 */
export class CachedGeoProvider implements GeoProvider {
  readonly name: string;
  private ac = new TtlLru<PlaceSuggestion[]>(2000, 10 * 60_000);
  private det = new TtlLru<PlaceDetails | null>(5000, 24 * 3_600_000);
  private rev = new TtlLru<{ address: string } | null>(5000, 24 * 3_600_000);
  constructor(private readonly inner: GeoProvider) { this.name = inner.name; }

  async autocomplete(input: string, opts: { near?: LatLng; sessionToken?: string }) {
    const k = `${input.trim().toLowerCase()}|${opts.near ? `${opts.near.lat.toFixed(1)},${opts.near.lng.toFixed(1)}` : ''}`;
    const hit = this.ac.get(k);
    if (hit) return hit;
    const v = await this.inner.autocomplete(input, opts);
    this.ac.set(k, v);
    return v;
  }
  async placeDetails(placeId: string, opts: { sessionToken?: string }) {
    const hit = this.det.get(placeId);
    if (hit !== undefined) return hit;
    const v = await this.inner.placeDetails(placeId, opts);
    this.det.set(placeId, v);
    return v;
  }
  async reverseGeocode(p: LatLng) {
    // ~11 m grid: a dragged pin that barely moved reuses the last answer.
    const k = `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
    const hit = this.rev.get(k);
    if (hit !== undefined) return hit;
    const v = await this.inner.reverseGeocode(p);
    this.rev.set(k, v);
    return v;
  }
}
