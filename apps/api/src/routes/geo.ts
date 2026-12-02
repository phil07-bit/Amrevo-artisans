import type { FastifyInstance } from 'fastify';
import { requireUser } from '../lib/auth';
import { HttpError, notFound } from '../lib/errors';
import { GeoUpstreamError } from '../lib/geo';

const latLng = { lat: { type: 'number', minimum: -90, maximum: 90 }, lng: { type: 'number', minimum: -180, maximum: 180 } } as const;
const session = { type: 'string', pattern: '^[A-Za-z0-9_-]{8,64}$' } as const;

/**
 * Place search and geocoding, proxied so the vendor key never ships in the app and every
 * call is authenticated, cached and attributable. Signed-in users only, to stop key abuse.
 */
export async function geoRoutes(app: FastifyInstance) {
  const { geo } = app.deps;
  app.addHook('preHandler', requireUser);

  const upstream = async <T>(fn: () => Promise<T>) => {
    try { return await fn(); } catch (e) {
      if (e instanceof GeoUpstreamError) {
        app.log.warn({ err: e.message, provider: geo.name }, 'geo upstream failed');
        throw new HttpError(502, 'maps_unavailable', 'Search is unavailable right now. Drag the pin to your location instead.');
      }
      throw e;
    }
  };

  app.get<{ Querystring: { q: string; lat?: number; lng?: number; session?: string } }>('/geo/autocomplete', {
    schema: { querystring: { type: 'object', required: ['q'], properties: { q: { type: 'string', minLength: 2, maxLength: 100 }, ...latLng, session } } },
  }, async (req) => {
    const { q, lat, lng, session: sessionToken } = req.query;
    const near = lat !== undefined && lng !== undefined ? { lat, lng } : undefined;
    return { provider: geo.name, suggestions: await upstream(() => geo.autocomplete(q, { near, sessionToken })) };
  });

  app.get<{ Params: { placeId: string }; Querystring: { session?: string } }>('/geo/places/:placeId', {
    schema: { params: { type: 'object', properties: { placeId: { type: 'string', minLength: 1, maxLength: 300 } } }, querystring: { type: 'object', properties: { session } } },
  }, async (req) => {
    const p = await upstream(() => geo.placeDetails(req.params.placeId, { sessionToken: req.query.session }));
    if (!p) throw notFound('Place not found');
    return p;
  });

  app.get<{ Querystring: { lat: number; lng: number } }>('/geo/reverse', {
    schema: { querystring: { type: 'object', required: ['lat', 'lng'], properties: latLng } },
  }, async (req) => {
    const r = await upstream(() => geo.reverseGeocode({ lat: req.query.lat, lng: req.query.lng }));
    return { address: r?.address ?? null };
  });
}
