import { DEFAULT_TIER_RULES, formatGhs, type Tier } from '@amrevo/domain';

export const money = formatGhs;
/** "GHS 150" rather than "GHS 150.00" for whole amounts, which reads better on small screens. */
export const ghsShort = (p: number) => (p % 100 === 0 ? `GHS ${(p / 100).toLocaleString('en-GH')}` : formatGhs(p));
export const band = (min: number, max: number | null) => (max === null ? 'written quote' : `${ghsShort(min)}–${ghsShort(max).replace('GHS ', '')}`);
export const tierLabel = (t: Tier) => DEFAULT_TIER_RULES[t].label;
export const TIER_BLURB: Record<Tier, string> = {
  quick_fix: 'Known small task, menu price',
  standard: 'Diagnose and fix, quoted on site',
  inspection: 'Bigger work, written quote. Scheduled only',
};
export const TIER_ICON: Record<Tier, string> = { quick_fix: 'QF', standard: 'SR', inspection: 'IN' };
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0]!.toUpperCase()).join('') || '?';
