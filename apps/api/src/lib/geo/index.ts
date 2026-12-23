import { CachedGeoProvider } from './cache';
import { FakeGeoProvider } from './fake';
import { GoogleGeoProvider } from './google';
import type { GeoProvider } from './types';

export * from './types';
export { CachedGeoProvider, FakeGeoProvider, GoogleGeoProvider };

export function createGeoProvider(cfg: { geoProvider?: 'fake' | 'google'; googleMapsServerKey?: string }): GeoProvider {
  if (cfg.geoProvider === 'google') return new CachedGeoProvider(new GoogleGeoProvider(cfg.googleMapsServerKey ?? ''));
  return new FakeGeoProvider();
}
