import { describe, expect, it } from 'vitest';
import { DEFAULT_TIER_RULES, ghs, settleApprovedJob, settleCalloutOnly, summariseQuote } from '../src';

const standard = DEFAULT_TIER_RULES.standard;

describe('quotes', () => {
  it('separates labour from materials and checks the band', () => {
    const q = summariseQuote([
      { kind: 'labour', description: 'Replace fitting and trap seal', qty: 1, unitPrice: ghs(220) },
      { kind: 'material', description: '1/2" compression fitting', qty: 1, unitPrice: ghs(45) },
      { kind: 'material', description: 'Trap washer set', qty: 1, unitPrice: ghs(15) },
    ], standard);
    expect(q).toMatchObject({ labour: 22000, materials: 6000, total: 28000, withinBand: true, warnings: [] });
  });
  it('warns above the band', () => {
    const q = summariseQuote([{ kind: 'labour', description: 'Rewire', qty: 1, unitPrice: ghs(900) }], standard);
    expect(q.withinBand).toBe(false);
    expect(q.warnings[0]).toMatch(/above the band/);
  });
  it('inspection tier has no ceiling', () => {
    const q = summariseQuote([{ kind: 'labour', description: 'Rewire flat', qty: 1, unitPrice: ghs(5000) }], DEFAULT_TIER_RULES.inspection);
    expect(q.withinBand).toBe(true);
  });
  it('rejects a materials-only quote', () => {
    expect(() => summariseQuote([{ kind: 'material', description: 'Pipe', qty: 1, unitPrice: 100 }], standard)).toThrow(/labour/);
  });
});

describe('settlement', () => {
  it('credits the call-out and takes commission on labour only (mockup example)', () => {
    const s = settleApprovedJob({ callout: ghs(60), labour: ghs(220), materials: ghs(60), takeRateBps: 1300, method: 'momo' });
    expect(s).toEqual({ calloutPaid: 6000, balanceDue: 22000, clientTotal: 28000, platformFee: 2860, artisanEarnings: 25140, artisanDebt: 0 });
  });
  it('turns the fee into artisan debt on cash jobs', () => {
    const s = settleApprovedJob({ callout: ghs(60), labour: ghs(220), materials: 0, takeRateBps: 1300, method: 'cash' });
    expect(s.artisanDebt).toBe(s.platformFee);
  });
  it('never lets labour fall below the call-out already paid', () => {
    const s = settleApprovedJob({ callout: ghs(60), labour: ghs(40), materials: 0, takeRateBps: 1300, method: 'momo' });
    expect(s.balanceDue).toBe(0);
    expect(s.clientTotal).toBe(6000);
  });
  it('declined quote: artisan keeps the full call-out', () => {
    expect(settleCalloutOnly(ghs(60))).toMatchObject({ artisanEarnings: 6000, platformFee: 0 });
  });
});
