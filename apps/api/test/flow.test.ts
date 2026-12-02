import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { harness, type Harness } from './helpers';

// Sample locations in Accra.
const EAST_LEGON = { lat: 5.6370, lng: -0.1600 };
const NEAR = { lat: 5.6400, lng: -0.1650 };   // ~0.6 km
const FURTHER = { lat: 5.6200, lng: -0.1750 };// ~2.5 km

let h: Harness;
let client: { token: string; id: string };
let kwame: { token: string; id: string };
let esi: { token: string; id: string };
let ops: { token: string; id: string };
let standardPlumbing: number;

async function onboard(userId: string, level = 'verified') {
  const r = await h.call('POST', `/ops/artisans/${userId}`, ops.token, { level, categories: ['plumbing'] });
  expect(r.status).toBe(200);
}

beforeAll(async () => {
  h = await harness();
  client = await h.login('024 111 1111');
  kwame = await h.login('024 222 2222');
  esi = await h.login('020 333 3333');
  const o = await h.login('055 444 4444');
  await h.db.query('UPDATE users SET is_ops = true WHERE id = $1', [o.id]);
  ops = await h.login('055 444 4444');
  await onboard(kwame.id); await onboard(esi.id);
  kwame = await h.login('024 222 2222'); esi = await h.login('020 333 3333');
  // Kwame is nearer but has weak history; Esi is a little further with excellent ratings.
  await h.db.query('UPDATE artisan_profiles SET rating_sum = 60, rating_count = 20 WHERE user_id = $1', [kwame.id]);
  await h.db.query('UPDATE artisan_profiles SET rating_sum = 980, rating_count = 200 WHERE user_id = $1', [esi.id]);
  expect((await h.call('POST', '/artisan/status', kwame.token, { online: true, ...NEAR })).status).toBe(200);
  expect((await h.call('POST', '/artisan/status', esi.token, { online: true, ...FURTHER })).status).toBe(200);
  const cat = await h.call('GET', '/catalog');
  standardPlumbing = cat.body.categories.find((c: any) => c.id === 'plumbing').tiers.find((t: any) => t.tier === 'standard').serviceId;
});
afterAll(async () => h.close());

const newJob = (extra: object = {}) => h.call('POST', '/jobs', client.token, {
  serviceId: standardPlumbing, ...EAST_LEGON, addressText: '14 Lagos Ave, East Legon', ghanaPostGps: 'GA-492-7781',
  landmark: 'Blue gate opposite Shell', description: 'Water leaking under the kitchen sink', ...extra,
});

describe('a full job, booking to blind ratings', () => {
  let jobId: string; let startCode: string;

  it('client books and pays the call-out; best-scored artisan gets the first offer', async () => {
    const r = await newJob();
    expect(r.status).toBe(201);
    ({ id: jobId, startCode } = r.body);
    expect(r.body.calloutFee).toBe(6000);
    const pay = await h.call('POST', `/jobs/${jobId}/callout/pay`, client.token);
    expect(pay.body).toEqual({ state: 'matching', offeredTo: esi.id });
  });

  it('artisan sees a blurred location and no address before accepting', async () => {
    const j = await h.call('GET', `/jobs/${jobId}`, esi.token);
    expect(j.status).toBe(200);
    expect(j.body.addressText).toBeNull();
    expect(j.body.startCode).toBeUndefined();
    expect(j.body.location.lat).toBe(5.64);
  });

  it('a decline passes the offer to the next artisan', async () => {
    const offers = await h.call('GET', '/artisan/offers', esi.token);
    const d = await h.call('POST', `/offers/${offers.body[0].id}/decline`, esi.token);
    expect(d.body).toEqual({ status: 'declined', nextOfferedTo: kwame.id });
  });

  it('accepting assigns the job and reveals the address', async () => {
    const offers = await h.call('GET', '/artisan/offers', kwame.token);
    expect(offers.body).toHaveLength(1);
    const a = await h.call('POST', `/offers/${offers.body[0].id}/accept`, kwame.token);
    expect(a.body.status).toBe('accepted');
    const j = await h.call('GET', `/jobs/${jobId}`, kwame.token);
    expect(j.body.addressText).toBe('14 Lagos Ave, East Legon');
    expect(j.body.state).toBe('assigned');
  });

  it('client sees the artisan card (no phone) and their live position while assigned', async () => {
    const j = await h.call('GET', `/jobs/${jobId}`, client.token);
    expect(j.body.artisan).toMatchObject({ id: kwame.id, ratingCount: 20, location: NEAR });
    expect(j.body.artisan.phone).toBeUndefined();
    expect(j.body.service).toMatchObject({ categoryId: 'plumbing', tier: 'standard', bandMin: 15000, bandMax: 45000 });
    const list = await h.call('GET', '/jobs', client.token);
    expect(list.body[0]).toMatchObject({ id: jobId, state: 'assigned', category: 'Plumbing' });
  });

  it('arrival needs the client\'s start code', async () => {
    expect((await h.call('POST', `/jobs/${jobId}/events`, kwame.token, { type: 'DEPART' })).body.state).toBe('en_route');
    const wrong = startCode === '0000' ? '1111' : '0000';
    const bad = await h.call('POST', `/jobs/${jobId}/events`, kwame.token, { type: 'ARRIVE', startCode: wrong });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe('wrong_start_code');
    expect((await h.call('POST', `/jobs/${jobId}/events`, kwame.token, { type: 'ARRIVE', startCode })).body.state).toBe('arrived');
  });

  it('client cannot send a quote; artisan can, and a revised quote supersedes the first', async () => {
    const items = [{ kind: 'labour', description: 'Replace fitting', qty: 1, unitPrice: 20000 }];
    expect((await h.call('POST', `/jobs/${jobId}/quotes`, client.token, { items })).status).toBe(404);
    const q1 = await h.call('POST', `/jobs/${jobId}/quotes`, kwame.token, { items });
    expect(q1.body.version).toBe(1);
    const q2 = await h.call('POST', `/jobs/${jobId}/quotes`, kwame.token, { items: [
      { kind: 'labour', description: 'Replace fitting and trap seal', qty: 1, unitPrice: 22000 },
      { kind: 'material', description: '1/2" compression fitting', qty: 1, unitPrice: 4500 },
      { kind: 'material', description: 'Trap washer set', qty: 1, unitPrice: 1500 },
    ] });
    expect(q2.body).toMatchObject({ version: 2, labour: 22000, materials: 6000, withinBand: true });
    const j = await h.call('GET', `/jobs/${jobId}`, client.token);
    expect(j.body.latestQuote.items).toHaveLength(3);
    expect(j.body.latestQuote.items[1]).toEqual({ kind: 'material', description: '1/2" compression fitting', qty: 1, unitPrice: 4500 });
    expect(j.body.artisan.location).toBeNull(); // position stops being shared on arrival
  });

  it('approving a stale quote version is refused', async () => {
    const stale = await h.call('POST', `/jobs/${jobId}/quotes/1/approve`, client.token);
    expect(stale.status).toBe(409);
    expect((await h.call('POST', `/jobs/${jobId}/quotes/2/approve`, client.token)).body.state).toBe('in_progress');
  });

  it('completion and confirmation settle money through a balanced ledger', async () => {
    expect((await h.call('POST', `/jobs/${jobId}/events`, kwame.token, { type: 'COMPLETE' })).body.state).toBe('completed');
    expect((await h.call('POST', `/jobs/${jobId}/events`, client.token, { type: 'CONFIRM' })).body.state).toBe('paid');
    const w = await h.call('GET', '/artisan/wallet', kwame.token);
    expect(w.body.balance).toBe(25140); // 220 + 60 materials − 13% of 220
    const sums = await h.db.query('SELECT entry_id, sum(amount)::int AS s FROM ledger_entries GROUP BY entry_id');
    for (const r of sums.rows) expect(r.s).toBe(0);
    const rev = await h.db.query(`SELECT -sum(amount)::int AS r FROM ledger_entries WHERE account = 'platform:revenue'`);
    expect(rev.rows[0].r).toBe(2860);
  });

  it('ratings stay hidden until both sides rate', async () => {
    expect((await h.call('POST', `/jobs/${jobId}/ratings`, client.token, { stars: 5, tags: ['quality', 'on_time'] })).status).toBe(201);
    expect((await h.call('GET', `/jobs/${jobId}/ratings`, kwame.token)).body).toEqual([]);
    expect((await h.call('POST', `/jobs/${jobId}/ratings`, client.token, { stars: 1 })).status).toBe(409);
    const r = await h.call('POST', `/jobs/${jobId}/ratings`, kwame.token, { stars: 4, tags: ['paid_promptly'] });
    expect(r.body.state).toBe('rated');
    expect((await h.call('GET', `/jobs/${jobId}/ratings`, kwame.token)).body).toHaveLength(2);
    const events = await h.call('GET', `/jobs/${jobId}/events`, client.token);
    expect(events.body.map((e: any) => e.event)).toEqual([
      'AUTHORISE_CALLOUT', 'ACCEPT', 'DEPART', 'ARRIVE', 'SEND_QUOTE', 'SEND_QUOTE', 'APPROVE_QUOTE', 'COMPLETE', 'CONFIRM', 'BOTH_RATED']);
  });
});

describe('edge cases', () => {
  it('an unanswered offer expires and moves on; matching times out after 5 minutes', async () => {
    const { body } = await newJob();
    const pay = await h.call('POST', `/jobs/${body.id}/callout/pay`, client.token);
    expect(pay.body.offeredTo).toBeTruthy();
    h.clock.now = new Date(h.clock.now.getTime() + 31_000);
    const s1 = await h.call('POST', '/ops/sweep', ops.token);
    expect(s1.body).toMatchObject({ expired: 1, reoffered: 1 });
    h.clock.now = new Date(h.clock.now.getTime() + 31_000);
    expect((await h.call('POST', '/ops/sweep', ops.token)).body).toMatchObject({ expired: 1, reoffered: 0 });
    h.clock.now = new Date(h.clock.now.getTime() + 5 * 60_000);
    expect((await h.call('POST', '/ops/sweep', ops.token)).body.timedOut).toBe(1);
    const j = await h.call('GET', `/jobs/${body.id}`, client.token);
    expect(j.body.state).toBe('unmatched');
    const sch = await h.call('POST', `/jobs/${body.id}/events`, client.token, { type: 'SCHEDULE', scheduledFor: '2026-12-03T09:00:00Z' });
    expect(sch.body.state).toBe('scheduled');
  });

  it('cash jobs put the commission on the artisan\'s debt', async () => {
    await h.call('POST', '/artisan/status', kwame.token, { online: true, ...NEAR });
    await h.call('POST', '/artisan/status', esi.token, { online: false });
    const { body } = await newJob({ paymentMethod: 'cash' });
    const pay = await h.call('POST', `/jobs/${body.id}/callout/pay`, client.token);
    expect(pay.body.offeredTo).toBe(kwame.id);
    const offer = (await h.call('GET', '/artisan/offers', kwame.token)).body[0];
    await h.call('POST', `/offers/${offer.id}/accept`, kwame.token);
    await h.call('POST', `/jobs/${body.id}/events`, kwame.token, { type: 'ARRIVE', startCode: body.startCode });
    await h.call('POST', `/jobs/${body.id}/quotes`, kwame.token, { items: [{ kind: 'labour', description: 'Fix', qty: 1, unitPrice: 20000 }] });
    await h.call('POST', `/jobs/${body.id}/quotes/1/approve`, client.token);
    await h.call('POST', `/jobs/${body.id}/events`, kwame.token, { type: 'COMPLETE' });
    await h.call('POST', `/jobs/${body.id}/events`, client.token, { type: 'CONFIRM' });
    const w = await h.call('GET', '/artisan/wallet', kwame.token);
    expect(w.body.debt).toBe(2600);
    const sums = await h.db.query('SELECT entry_id, sum(amount)::int AS s FROM ledger_entries GROUP BY entry_id');
    for (const r of sums.rows) expect(r.s).toBe(0);
  });

  it('declining a quote pays the artisan the call-out only', async () => {
    const before = (await h.call('GET', '/artisan/wallet', kwame.token)).body.balance;
    const { body } = await newJob();
    await h.call('POST', `/jobs/${body.id}/callout/pay`, client.token);
    const offer = (await h.call('GET', '/artisan/offers', kwame.token)).body[0];
    await h.call('POST', `/offers/${offer.id}/accept`, kwame.token);
    await h.call('POST', `/jobs/${body.id}/events`, kwame.token, { type: 'ARRIVE', startCode: body.startCode });
    await h.call('POST', `/jobs/${body.id}/quotes`, kwame.token, { items: [{ kind: 'labour', description: 'Fix', qty: 1, unitPrice: 40000 }] });
    const d = await h.call('POST', `/jobs/${body.id}/events`, client.token, { type: 'DECLINE_QUOTE' });
    expect(d.body.state).toBe('closed_callout_only');
    expect((await h.call('GET', '/artisan/wallet', kwame.token)).body.balance - before).toBe(6000);
  });

  it('an artisan over the debt limit gets no offers', async () => {
    await h.db.query('UPDATE artisan_profiles SET debt = debt_limit WHERE user_id = $1', [kwame.id]);
    const { body } = await newJob();
    const pay = await h.call('POST', `/jobs/${body.id}/callout/pay`, client.token);
    expect(pay.body.offeredTo).toBeNull();
    await h.db.query('UPDATE artisan_profiles SET debt = 0 WHERE user_id = $1', [kwame.id]);
    expect((await h.call('POST', `/jobs/${body.id}/events`, client.token, { type: 'CANCEL' })).body.state).toBe('cancelled');
  });

  it('cannot cancel once work has started', async () => {
    const { body } = await newJob();
    await h.call('POST', `/jobs/${body.id}/callout/pay`, client.token);
    const offer = (await h.call('GET', '/artisan/offers', kwame.token)).body[0];
    await h.call('POST', `/offers/${offer.id}/accept`, kwame.token);
    await h.call('POST', `/jobs/${body.id}/events`, kwame.token, { type: 'ARRIVE', startCode: body.startCode });
    await h.call('POST', `/jobs/${body.id}/quotes`, kwame.token, { items: [{ kind: 'labour', description: 'Fix', qty: 1, unitPrice: 20000 }] });
    await h.call('POST', `/jobs/${body.id}/quotes/1/approve`, client.token);
    const c = await h.call('POST', `/jobs/${body.id}/events`, client.token, { type: 'CANCEL' });
    expect(c.status).toBe(409);
    expect(c.body.error).toBe('illegal_transition');
  });

  it('inspection-first jobs must be scheduled', async () => {
    const cat = await h.call('GET', '/catalog');
    const insp = cat.body.categories.find((c: any) => c.id === 'plumbing').tiers.find((t: any) => t.tier === 'inspection').serviceId;
    const r = await newJob({ serviceId: insp });
    expect(r.body.error).toBe('schedule_required');
  });

  it('other people cannot see a job', async () => {
    const stranger = await h.login('024 999 9999');
    const { body } = await newJob();
    expect((await h.call('GET', `/jobs/${body.id}`, stranger.token)).status).toBe(404);
    expect((await h.call('GET', `/jobs/${body.id}`)).status).toBe(401);
  });

  it('non-ops users cannot reach ops endpoints', async () => {
    expect((await h.call('POST', '/ops/sweep', client.token)).status).toBe(403);
  });
});

describe('sign-in', () => {
  it('locks a code after 5 wrong attempts', async () => {
    await h.call('POST', '/auth/otp/request', undefined, { phone: '027 555 0000' });
    for (let i = 0; i < 5; i++) expect((await h.call('POST', '/auth/otp/verify', undefined, { phone: '0275550000', code: '000000' })).status).toBe(400);
    const code = /(\d{6})/.exec(h.sms.last.get('+233275550000')!)![1];
    expect((await h.call('POST', '/auth/otp/verify', undefined, { phone: '0275550000', code })).status).toBe(429);
  });
  it('limits code requests to 3 per 15 minutes', async () => {
    for (let i = 0; i < 3; i++) expect((await h.call('POST', '/auth/otp/request', undefined, { phone: '0266660000' })).status).toBe(200);
    expect((await h.call('POST', '/auth/otp/request', undefined, { phone: '0266660000' })).status).toBe(429);
  });
  it('rejects numbers that are not Ghanaian mobiles', async () => {
    expect((await h.call('POST', '/auth/otp/request', undefined, { phone: '12345' })).body.error).toBe('invalid_phone');
  });
});
