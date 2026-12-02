export interface LatLng { lat: number; lng: number }

export function assertLatLng(p: LatLng): LatLng {
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) {
    throw new RangeError(`Invalid coordinates ${p.lat},${p.lng}`);
  }
  return p;
}

/** Great-circle distance in metres. */
export function haversineM(a: LatLng, b: LatLng): number {
  const R = 6_371_000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Rough road ETA in minutes from straight-line distance, used until a routing
 * provider is wired in. Accra roads are ~1.4× the crow-fly distance; 18 km/h average.
 */
export function roughEtaMin(distanceM: number, detour = 1.4, kmh = 18): number {
  return Math.max(1, Math.round(((distanceM * detour) / 1000 / kmh) * 60));
}
