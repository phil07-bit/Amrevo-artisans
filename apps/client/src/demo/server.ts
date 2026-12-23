/**
 * Demo backend that runs inside the app (EXPO_PUBLIC_DEMO=1), so a hosted web preview needs
 * no server: same routes and response shapes as apps/api, same state machine and pricing rules
 * from @amrevo/domain, and a pretend artisan who moves the job forward on a timer.
 *
 * State lives in the browser's localStorage, so it survives a refresh and is private to each
 * tester. Nothing here is used in a real build.
 */
import {
  bayesianAverage, CLIENT_TAGS, DEFAULT_TIER_RULES, haversineM, type JobState, makeStartCode, nextState,
  normaliseGhPhone, type QuoteItem, ratingsRevealed, summariseQuote, type Tier, TIERS,
} from '@amrevo/domain';
import { googleAuthFailed, googleAutocomplete, googlePlaceDetails, googleReverse, googleWebEnabled } from '../maps/googleWeb';
import { DEMO_PLACES } from './places';

const CATEGORIES = [['ac', 'AC servicing'], ['appliances', 'Appliances'], ['carpentry', 'Carpentry'], ['electrical', 'Electrical'], ['plumbing', 'Plumbing']] as const;
const services = CATEGORIES.flatMap(([cid], ci) => TIERS.map((tier, ti) => ({
  id: ci * 3 + ti + 1, categoryId: cid, tier, calloutFee: DEFAULT_TIER_RULES[tier].calloutFee,
  bandMin: DEFAULT_TIER_RULES[tier].bandMin, bandMax: DEFAULT_TIER_RULES[tier].bandMax,
})));

/** Timings for the pretend artisan, in ms. Short enough to demo, long enough to see each screen. */
const T = { match: 5000, ready: 3000, drive: 15000, quote: 5000, work: 6000, artisanRates: 3000 };
const QUOTES: Record<string, QuoteItem[]> = {
  plumbing: [
    { kind: 'labour', description: 'Replace fitting and trap seal', qty: 1, unitPrice: 22000 },
    { kind: 'material', description: '1/2" compression fitting', qty: 1, unitPrice: 4500 },
    { kind: 'material', description: 'Trap washer set', qty: 1, unitPrice: 1500 },
  ],
  electrical: [
    { kind: 'labour', description: 'Trace fault and replace socket', qty: 1, unitPrice: 18000 },
    { kind: 'material', description: '13A double socket', qty: 1, unitPrice: 3500 },
  ],
  ac: [
    { kind: 'labour', description: 'Full service and gas top-up', qty: 1, unitPrice: 25000 },
    { kind: 'material', description: 'R410A gas (per kg)', qty: 1, unitPrice: 12000 },
  ],
};
const ARTISANS = [
  { id: 'a1', name: 'Kwame Asante', level: 'verified', ratingSum: 925, ratingCount: 196, jobsDone: 212 },
  { id: 'a2', name: 'Esi Owusu', level: 'pro', ratingSum: 1420, ratingCount: 298, jobsDone: 305 },
];

interface DJob {
  id: string; clientId: string; serviceId: number; state: JobState; at: number; createdAt: string;
  lat: number; lng: number; addressText: string; ghanaPostGps: string | null; landmark: string | null; description: string;
  startCode: string; scheduledFor: string | null; paymentMethod: 'momo' | 'card' | 'cash'; calloutFee: number;
  artisanIdx: number | null; from: { lat: number; lng: number } | null;
  quote: { version: number; items: QuoteItem[]; labour: number; materials: number; withinBand: boolean; status: string } | null;
  ratings: Array<{ direction: 'client_to_artisan' | 'artisan_to_client'; stars: number; tags: string[]; comment: string | null }>;
  completedAt: number | null;
}
interface DB { users: Record<string, { id: string; phone: string; name: string | null }>; jobs: DJob[]; otp: Record<string, string> }

const KEY = 'amrevo.demo.db.v1';
const load = (): DB => {
  try { const s = globalThis.localStorage?.getItem(KEY); if (s) return JSON.parse(s) as DB; } catch { /* ignore */ }
  return { users: {}, jobs: [], otp: {} };
};
const save = (db: DB) => { try { globalThis.localStorage?.setItem(KEY, JSON.stringify(db)); } catch { /* private mode */ } };
const uid = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);

class Fail extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }

/** Move a job forward according to the pretend artisan's timeline. */
function advance(j: DJob, now: number) {
  const step = (event: Parameters<typeof nextState>[1], actor: Parameters<typeof nextState>[2], at: number) => { j.state = nextState(j.state, event, actor); j.at = at; };
  for (let guard = 0; guard < 10; guard++) {
    const due = j.at;
    if (j.state === 'matching' && now - due >= T.match) {
      j.artisanIdx = j.serviceId % 2;
      // Start about 1.5 km north-west of the job.
      j.from = { lat: j.lat + 0.009, lng: j.lng - 0.01 };
      step('ACCEPT', 'artisan', due + T.match);
    } else if (j.state === 'assigned' && now - due >= T.ready) step('DEPART', 'artisan', due + T.ready);
    else if (j.state === 'en_route' && now - due >= T.drive) step('ARRIVE', 'artisan', due + T.drive);
    else if (j.state === 'arrived' && now - due >= T.quote) {
      const cat = services.find((s) => s.id === j.serviceId)!;
      const items = QUOTES[cat.categoryId] ?? QUOTES.plumbing!;
      const sum = summariseQuote(items, { bandMin: cat.bandMin, bandMax: cat.bandMax });
      j.quote = { version: 1, items, labour: sum.labour, materials: sum.materials, withinBand: sum.withinBand, status: 'sent' };
      step('SEND_QUOTE', 'artisan', due + T.quote);
    } else if (j.state === 'in_progress' && now - due >= T.work) { step('COMPLETE', 'artisan', due + T.work); j.completedAt = j.at; }
    else if (j.state === 'paid' && j.ratings.some((r) => r.direction === 'client_to_artisan') && !j.ratings.some((r) => r.direction === 'artisan_to_client') && now - due >= T.artisanRates) {
      j.ratings.push({ direction: 'artisan_to_client', stars: 5, tags: ['accurate_description', 'paid_promptly'], comment: null });
      step('BOTH_RATED', 'system', due + T.artisanRates);
    } else return;
  }
}

function artisanPos(j: DJob, now: number) {
  if (!j.from || (j.state !== 'assigned' && j.state !== 'en_route')) return null;
  const f = j.state === 'assigned' ? 0 : Math.min(1, (now - j.at) / T.drive);
  return { lat: j.from.lat + (j.lat - j.from.lat) * f, lng: j.from.lng + (j.lng - j.from.lng) * f };
}

function view(j: DJob, now: number) {
  const s = services.find((x) => x.id === j.serviceId)!;
  const a = j.artisanIdx === null ? null : ARTISANS[j.artisanIdx]!;
  return {
    id: j.id, state: j.state, serviceId: j.serviceId, calloutFee: j.calloutFee, description: j.description,
    scheduledFor: j.scheduledFor, paymentMethod: j.paymentMethod, artisanId: a?.id ?? null,
    location: { lat: j.lat, lng: j.lng }, addressText: j.addressText, ghanaPostGps: j.ghanaPostGps, landmark: j.landmark,
    startCode: j.startCode, createdAt: j.createdAt,
    latestQuote: j.quote ? { version: j.quote.version, labour: j.quote.labour, materials: j.quote.materials, within_band: j.quote.withinBand, status: j.quote.status, items: j.quote.items } : null,
    service: { categoryId: s.categoryId, category: CATEGORIES.find(([id]) => id === s.categoryId)![1], tier: s.tier, bandMin: s.bandMin, bandMax: s.bandMax },
    artisan: a ? { id: a.id, name: a.name, level: a.level, rating: Math.round(bayesianAverage(a.ratingSum, a.ratingCount) * 10) / 10,
      ratingCount: a.ratingCount, jobsDone: a.jobsDone, location: artisanPos(j, now) } : null,
    viewerRole: 'client',
  };
}

/** Handle one API call. Mirrors apps/api routes and error codes closely enough for the client. */
export async function demoCall(method: string, path: string, body: any, token: string | null): Promise<{ status: number; json: unknown }> {
  await new Promise((r) => setTimeout(r, 150 + Math.random() * 200)); // feel like a network
  const db = load();
  const now = Date.now();
  try {
    const json = await route(db, method, path.split('?')[0]!, new URLSearchParams(path.split('?')[1] ?? ''), body ?? {}, token, now);
    // Geo lookups can take seconds (Google) and change nothing: never write back a db snapshot
    // read before them, or a booking made meanwhile would be overwritten.
    if (!path.startsWith('/geo/')) save(db);
    return { status: method === 'POST' && /^\/jobs$|\/ratings$/.test(path) ? 201 : 200, json };
  } catch (e) {
    if (e instanceof Fail) return { status: e.status, json: { error: e.code, message: e.message } };
    if (e instanceof Error && e.name === 'IllegalTransition') return { status: 409, json: { error: 'illegal_transition', message: 'That step is no longer possible. Pull to refresh.' } };
    return { status: 500, json: { error: 'internal', message: 'Something went wrong in the demo.' } };
  }
}

async function route(db: DB, method: string, p: string, q: URLSearchParams, b: any, token: string | null, now: number): Promise<unknown> {
  // With a browser Google key, the demo's place search uses Google Places for real.
  // If Google fails (key rejected, slow network), fall back to the offline place list below.
  if (googleWebEnabled && !googleAuthFailed() && method === 'GET' && p.startsWith('/geo/') && !/^\/geo\/places\/dev(:|%3A)/i.test(p)) {
    try {
      return await Promise.race([googleGeo(p, q), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000))]);
    } catch (e) {
      if (e instanceof Fail) throw e;
      console.warn('Google place search failed; using the offline list', e);
    }
  }
  const me = () => { const u = token ? db.users[token] : undefined; if (!u) throw new Fail(401, 'unauthorized', 'Sign in again'); return u; };
  const job = (id: string) => { const j = db.jobs.find((x) => x.id === id && x.clientId === me().id); if (!j) throw new Fail(404, 'not_found', 'Job not found'); advance(j, now); return j; };

  if (method === 'POST' && p === '/auth/otp/request') {
    let phone: string;
    try { phone = normaliseGhPhone(String(b.phone)); } catch (e) { throw new Fail(400, 'invalid_phone', (e as Error).message); }
    db.otp[phone] = '123456';
    return { sent: true, phone };
  }
  if (method === 'POST' && p === '/auth/otp/verify') {
    const phone = normaliseGhPhone(String(b.phone));
    if (db.otp[phone] !== b.code) throw new Fail(400, 'wrong_code', 'In the demo the code is always 123456.');
    let u = Object.values(db.users).find((x) => x.phone === phone);
    if (!u) { u = { id: uid(), phone, name: null }; db.users[u.id] = u; }
    return { token: u.id, user: u };
  }
  if (method === 'PATCH' && p === '/me') { me().name = String(b.name).trim(); return { ok: true }; }
  if (method === 'GET' && p === '/catalog') {
    return { currency: 'GHS', minorUnit: 'pesewas', categories: CATEGORIES.map(([id, name]) => ({
      id, name, tiers: services.filter((s) => s.categoryId === id).map((s) => ({ serviceId: s.id, tier: s.tier as Tier, calloutFee: s.calloutFee, bandMin: s.bandMin, bandMax: s.bandMax })),
    })) };
  }
  if (method === 'GET' && p === '/geo/autocomplete') {
    me();
    const text = (q.get('q') ?? '').toLowerCase();
    const near = q.get('lat') ? { lat: Number(q.get('lat')), lng: Number(q.get('lng')) } : null;
    const hits = DEMO_PLACES.filter((x) => `${x.name} ${x.area}`.toLowerCase().includes(text));
    if (near) hits.sort((a, c) => haversineM(near, a) - haversineM(near, c));
    return { provider: 'demo', suggestions: hits.slice(0, 5).map((x) => ({ placeId: x.id, primary: x.name, secondary: x.area })) };
  }
  let m = /^\/geo\/places\/(.+)$/.exec(p);
  if (method === 'GET' && m) {
    const x = DEMO_PLACES.find((y) => y.id === decodeURIComponent(m![1]!));
    if (!x) throw new Fail(404, 'not_found', 'Place not found');
    return { placeId: x.id, address: `${x.name}, ${x.area}`, lat: x.lat, lng: x.lng };
  }
  if (method === 'GET' && p === '/geo/reverse') {
    const at = { lat: Number(q.get('lat')), lng: Number(q.get('lng')) };
    let best = DEMO_PLACES[0]!;
    for (const x of DEMO_PLACES) if (haversineM(at, x) < haversineM(at, best)) best = x;
    return { address: haversineM(at, best) > 25_000 ? null : `Near ${best.name}, ${best.area}` };
  }
  if (method === 'POST' && p === '/jobs') {
    const s = services.find((x) => x.id === b.serviceId);
    if (!s) throw new Fail(400, 'unknown_service', 'That service is not available');
    if (s.tier === 'inspection' && !b.scheduledFor) throw new Fail(400, 'schedule_required', 'Inspection-first jobs must be scheduled');
    const j: DJob = {
      id: `${uid()}-demo`, clientId: me().id, serviceId: s.id, state: 'requested', at: now, createdAt: new Date(now).toISOString(),
      lat: b.lat, lng: b.lng, addressText: b.addressText, ghanaPostGps: b.ghanaPostGps ?? null, landmark: b.landmark ?? null,
      description: b.description, startCode: makeStartCode(), scheduledFor: b.scheduledFor ?? null, paymentMethod: b.paymentMethod ?? 'momo',
      calloutFee: s.calloutFee, artisanIdx: null, from: null, quote: null, ratings: [], completedAt: null,
    };
    db.jobs.unshift(j);
    return { id: j.id, startCode: j.startCode, calloutFee: j.calloutFee };
  }
  if (method === 'GET' && p === '/jobs') {
    return db.jobs.filter((j) => j.clientId === me().id).slice(0, 30).map((j) => {
      advance(j, now);
      const v = view(j, now);
      return { id: j.id, state: j.state, createdAt: j.createdAt, addressText: j.addressText, category: v.service.category, tier: v.service.tier, calloutFee: j.calloutFee, artisanName: v.artisan?.name ?? null };
    });
  }
  m = /^\/jobs\/([^/]+)(\/.*)?$/.exec(p);
  if (!m) throw new Fail(404, 'not_found', 'Not found');
  const j = job(m[1]!);
  const rest = m[2] ?? '';
  if (method === 'GET' && rest === '') return view(j, now);
  if (method === 'POST' && rest === '/callout/pay') { if (j.state === 'requested') { j.state = nextState(j.state, 'AUTHORISE_CALLOUT', 'system'); j.at = now; } return { state: j.state, offeredTo: 'a1' }; }
  if (method === 'POST' && rest === '/events') {
    const from = j.state;
    if (b.type === 'SCHEDULE') j.scheduledFor = b.scheduledFor;
    j.state = nextState(j.state, b.type, 'client'); j.at = now;
    if (b.type === 'SCHEDULE') { j.state = 'matching'; } // demo: an artisan takes the slot straight away
    if (b.type === 'DECLINE_QUOTE' && j.quote) j.quote.status = 'declined';
    return { from, state: j.state };
  }
  m = /^\/quotes\/(\d+)\/approve$/.exec(rest);
  if (method === 'POST' && m) {
    if (!j.quote || j.quote.version !== Number(m[1]) || j.quote.status !== 'sent') throw new Fail(409, 'quote_changed', 'This quote has been replaced. Review the latest one.');
    j.state = nextState(j.state, 'APPROVE_QUOTE', 'client'); j.at = now; j.quote.status = 'approved';
    return { state: j.state, version: j.quote.version };
  }
  if (rest === '/ratings' && method === 'POST') {
    if (j.state !== 'paid') throw new Fail(409, 'not_rateable', 'You can rate once the job is paid');
    if (j.ratings.some((r) => r.direction === 'client_to_artisan')) throw new Fail(409, 'already_rated', 'You have already rated this job');
    const tags = (b.tags ?? []).filter((t: string) => (CLIENT_TAGS as readonly string[]).includes(t));
    j.ratings.push({ direction: 'client_to_artisan', stars: b.stars, tags, comment: b.comment ?? null });
    j.at = now;
    return { state: j.state };
  }
  if (rest === '/ratings' && method === 'GET') {
    const revealed = ratingsRevealed({ clientRated: j.ratings.some((r) => r.direction === 'client_to_artisan'), artisanRated: j.ratings.some((r) => r.direction === 'artisan_to_client'), completedAt: new Date(j.completedAt ?? now), now: new Date(now) });
    return j.ratings.filter((r) => revealed || r.direction === 'client_to_artisan');
  }
  throw new Fail(404, 'not_found', 'Not found');
}

async function googleGeo(p: string, q: URLSearchParams): Promise<unknown> {
  const near = q.get('lat') ? { lat: Number(q.get('lat')), lng: Number(q.get('lng')) } : undefined;
  const session = q.get('session') ?? undefined;
  if (p === '/geo/autocomplete') return { provider: 'google', suggestions: await googleAutocomplete(q.get('q') ?? '', near, session) };
  if (p === '/geo/reverse') return { address: await googleReverse({ lat: Number(q.get('lat')), lng: Number(q.get('lng')) }) };
  const m = /^\/geo\/places\/(.+)$/.exec(p);
  if (m) {
    const r = await googlePlaceDetails(decodeURIComponent(m[1]!), session);
    if (!r) throw new Fail(404, 'not_found', 'Place not found');
    return r;
  }
  throw new Fail(404, 'not_found', 'Not found');
}

/** Wipe the demo's saved state (used by "Reset demo"). */
export const resetDemo = () => { try { globalThis.localStorage?.removeItem(KEY); } catch { /* ignore */ } };
