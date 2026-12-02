import { describe, expect, it } from 'vitest';
import { bayesianAverage, haversineM, nextOffer, normaliseGhPhone, rankCandidates, ratingsRevealed, roughEtaMin, type CandidateFeatures } from '../src';

const base: CandidateFeatures = { artisanId: 'a', etaMin: 10, ratingSum: 0, ratingCount: 0, completionRate30d: 0.9, acceptanceRate30d: 0.8, idleMinutesToday: 0, hasWorkedForClient: false };

describe('matching', () => {
  it('a strong, slightly further artisan beats a weak, nearer one', () => {
    const near = { ...base, artisanId: 'near', etaMin: 6, ratingSum: 3 * 20, ratingCount: 20, completionRate30d: 0.6 };
    const good = { ...base, artisanId: 'good', etaMin: 11, ratingSum: 4.9 * 200, ratingCount: 200, completionRate30d: 0.97 };
    expect(rankCandidates([near, good])[0]!.artisanId).toBe('good');
  });
  it('fairness boost spreads work to idle artisans when otherwise equal', () => {
    const busy = { ...base, artisanId: 'busy' };
    const idle = { ...base, artisanId: 'idle', idleMinutesToday: 240 };
    expect(rankCandidates([busy, idle])[0]!.artisanId).toBe('idle');
  });
  it('ranking is deterministic on ties', () => {
    const r = rankCandidates([{ ...base, artisanId: 'b' }, { ...base, artisanId: 'a' }]);
    expect(r.map((x) => x.artisanId)).toEqual(['a', 'b']);
  });
  it('skips artisans already offered', () => {
    const r = rankCandidates([{ ...base, artisanId: 'a' }, { ...base, artisanId: 'b', etaMin: 20 }]);
    expect(nextOffer(r, new Set(['a']))?.artisanId).toBe('b');
    expect(nextOffer(r, new Set(['a', 'b']))).toBeNull();
  });
});

describe('ratings', () => {
  it('one lucky 5-star does not show as 5.0', () => {
    expect(bayesianAverage(5, 1)).toBeCloseTo(4.545, 2);
  });
  it('blind until both rate or 72 h pass', () => {
    const completedAt = new Date('2026-12-01T10:00:00Z');
    expect(ratingsRevealed({ clientRated: true, artisanRated: false, completedAt, now: new Date('2026-12-02T10:00:00Z') })).toBe(false);
    expect(ratingsRevealed({ clientRated: true, artisanRated: true, completedAt, now: completedAt })).toBe(true);
    expect(ratingsRevealed({ clientRated: false, artisanRated: false, completedAt, now: new Date('2026-12-04T10:00:00Z') })).toBe(true);
  });
});

describe('geo and phone', () => {
  it('East Legon to Spintex is roughly 7 km', () => {
    const d = haversineM({ lat: 5.6370, lng: -0.1600 }, { lat: 5.6320, lng: -0.0960 });
    expect(d).toBeGreaterThan(6500);
    expect(d).toBeLessThan(7500);
    expect(roughEtaMin(d)).toBeGreaterThan(20);
  });
  it('normalises Ghana numbers', () => {
    for (const n of ['024 123 4567', '+233 24 123 4567', '233241234567', '241234567']) expect(normaliseGhPhone(n)).toBe('+233241234567');
    expect(() => normaliseGhPhone('12345')).toThrow();
  });
});
