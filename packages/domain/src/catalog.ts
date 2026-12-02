import { ghs, type Pesewas } from './money';

export type Tier = 'quick_fix' | 'standard' | 'inspection';
export const TIERS: readonly Tier[] = ['quick_fix', 'standard', 'inspection'];

export interface TierRules {
  label: string;
  calloutFee: Pesewas;
  /** Labour band shown to the client. `null` max means "written quote, no ceiling". */
  bandMin: Pesewas;
  bandMax: Pesewas | null;
  instant: boolean;
  scheduled: boolean;
  /** Minimum artisan level allowed to take this tier. */
  minLevel: ArtisanLevel;
}

export type ArtisanLevel = 'probation' | 'verified' | 'pro';
const LEVEL_RANK: Record<ArtisanLevel, number> = { probation: 0, verified: 1, pro: 2 };
export const levelAtLeast = (have: ArtisanLevel, need: ArtisanLevel) => LEVEL_RANK[have] >= LEVEL_RANK[need];

/**
 * Default tier rules. PLACEHOLDER figures: replace with bands measured during the
 * concierge pilot. The database `services` table can override these per category.
 */
export const DEFAULT_TIER_RULES: Record<Tier, TierRules> = {
  quick_fix: { label: 'Quick fix', calloutFee: ghs(40), bandMin: ghs(60), bandMax: ghs(150), instant: true, scheduled: true, minLevel: 'probation' },
  standard: { label: 'Standard repair', calloutFee: ghs(60), bandMin: ghs(150), bandMax: ghs(450), instant: true, scheduled: true, minLevel: 'verified' },
  inspection: { label: 'Inspection first', calloutFee: ghs(100), bandMin: ghs(0), bandMax: null, instant: false, scheduled: true, minLevel: 'verified' },
};
