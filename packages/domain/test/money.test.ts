import { describe, expect, it } from 'vitest';
import { applyBps, formatGhs, ghs } from '../src';

describe('money', () => {
  it('converts cedis to pesewas without float drift', () => {
    expect(ghs(0.1 + 0.2)).toBe(30);
    expect(ghs(12.5)).toBe(1250);
  });
  it('rounds basis points half-up', () => {
    expect(applyBps(22000, 1300)).toBe(2860);
    expect(applyBps(5, 1000)).toBe(1); // 0.5 → 1
    expect(applyBps(4, 1000)).toBe(0); // 0.4 → 0
  });
  it('rejects non-integer amounts', () => {
    expect(() => applyBps(10.5, 100)).toThrow(RangeError);
  });
  it('formats for receipts', () => expect(formatGhs(31140)).toBe('GHS 311.40'));
});
