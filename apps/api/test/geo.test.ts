import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CachedGeoProvider, FakeGeoProvider, GoogleGeoProvider } from '../src/lib/geo';
import { loadConfig } from '../src/config';
import { harness, type Harness } from './helpers';

describe('geo routes (offline provider)', () => {
  let h: Harness; let token: string;
  beforeAll(async () => { h = await harness(); token = (await h.login('024 555 0000')).token; });
  afterAll(async () => h.close());

  it('needs a signed-in user', async () => {
    expect((await h.call('GET', '/geo/autocomplete?q=legon')).status).toBe(401);
  });

  it('autocompletes, sorted by distance when a position is given', async () => {
    const r = await h.call('GET', '/geo/autocomplete?q=mall&lat=5.637&lng=-0.16', token);
    expect(r.status).toBe(200);
    expect(r.body.provider).toBe('fake');
    expect(r.body.suggestions[0]).toEqual({ placeId: 'dev:ac-mall', primary: 'A&C Mall', secondary: 'East Legon, Accra' });
  });

  it('resolves a place and reverse-geocodes a pin', async () => {
    const p = await h.call('GET', '/geo/places/dev:accra-mall', token);
    expect(p.body).toMatchObject({ lat: 5.6225, lng: -0.1735 });
    expect((await h.call('GET', '/geo/places/nope', token)).status).toBe(404);
    const r = await h.call('GET', '/geo/reverse?lat=5.6371&lng=-0.1601', token);
    expect(r.body.address).toBe('Near East Legon, Accra');
  });

  it('rejects bad input', async () => {
    expect((await h.call('GET', '/geo/autocomplete?q=a', token)).status).toBe(400);
    expect((await h.call('GET', '/geo/reverse?lat=200&lng=0', token)).status).toBe(400);
    expect((await h.call('GET', '/geo/autocomplete?q=legon&session=bad token!', token)).status).toBe(400);
  });
});

describe('GoogleGeoProvider', () => {
  const ok = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

  it('calls Places (New) autocomplete restricted to Ghana with a session token and location bias', async () => {
    const f = vi.fn().mockReturnValue(ok({ suggestions: [{ placePrediction: { placeId: 'abc', structuredFormat: { mainText: { text: 'A&C Mall' }, secondaryText: { text: 'Accra, Ghana' } } } }] }));
    const g = new GoogleGeoProvider('KEY', f as unknown as typeof fetch);
    const s = await g.autocomplete('a&c', { near: { lat: 5.6, lng: -0.2 }, sessionToken: 'sess12345' });
    expect(s).toEqual([{ placeId: 'abc', primary: 'A&C Mall', secondary: 'Accra, Ghana' }]);
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe('https://places.googleapis.com/v1/places:autocomplete');
    expect(init.headers['X-Goog-Api-Key']).toBe('KEY');
    expect(JSON.parse(init.body)).toMatchObject({ input: 'a&c', includedRegionCodes: ['gh'], sessionToken: 'sess12345',
      locationBias: { circle: { center: { latitude: 5.6, longitude: -0.2 } } } });
  });

  it('asks only for the cheap Essentials fields on place details', async () => {
    const f = vi.fn().mockReturnValue(ok({ id: 'abc', formattedAddress: 'Accra', location: { latitude: 5.1, longitude: -0.1 } }));
    const g = new GoogleGeoProvider('KEY', f as unknown as typeof fetch);
    expect(await g.placeDetails('abc', { sessionToken: 'sess12345' })).toEqual({ placeId: 'abc', address: 'Accra', lat: 5.1, lng: -0.1 });
    expect(f.mock.calls[0]![0]).toBe('https://places.googleapis.com/v1/places/abc?sessionToken=sess12345');
    expect(f.mock.calls[0]![1].headers['X-Goog-FieldMask']).toBe('id,formattedAddress,location');
  });

  it('does not leak the key in errors', async () => {
    const f = vi.fn().mockReturnValue(Promise.resolve(new Response('denied for key=KEY', { status: 403 })));
    const g = new GoogleGeoProvider('KEY', f as unknown as typeof fetch);
    await expect(g.reverseGeocode({ lat: 5, lng: 0 })).rejects.toThrow(/^Maps provider returned 403$/);
  });

  it('caching avoids repeat vendor calls', async () => {
    const inner = new FakeGeoProvider();
    const spy = vi.spyOn(inner, 'reverseGeocode');
    const c = new CachedGeoProvider(inner);
    await c.reverseGeocode({ lat: 5.63701, lng: -0.16001 });
    await c.reverseGeocode({ lat: 5.63702, lng: -0.16002 });
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('geo config', () => {
  const base = { DATABASE_URL: 'x', JWT_SECRET: 'x'.repeat(32), OTP_PEPPER: 'p' };
  it('uses Google when a server key is set, otherwise the offline list', () => {
    expect(loadConfig(base).geoProvider).toBe('fake');
    expect(loadConfig({ ...base, GOOGLE_MAPS_SERVER_KEY: 'k' }).geoProvider).toBe('google');
    expect(() => loadConfig({ ...base, GEO_PROVIDER: 'google' })).toThrow(/GOOGLE_MAPS_SERVER_KEY/);
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', PAYMENTS_PROVIDER: 'paystack' })).toThrow(/GEO_PROVIDER=fake/);
  });
});
