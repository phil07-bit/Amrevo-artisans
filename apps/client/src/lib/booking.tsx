import type { LatLng } from '@amrevo/domain';
import { createContext, type ReactNode, useContext, useMemo, useState } from 'react';
import type { Catalog, CatalogTier, Category } from './api';
import { DEFAULT_CENTER } from './config';

/** The booking being assembled across the home, tier and confirm screens. */
export interface Draft {
  location: LatLng;
  /** Human address shown to the artisan after they accept. */
  addressText: string;
  /** Where the location came from; a searched place is precise, a GPS fix may be off by 50 m+. */
  locationSource: 'default' | 'gps' | 'search' | 'pin';
  category: Category | null;
  tier: CatalogTier | null;
}

interface Booking {
  draft: Draft;
  update(p: Partial<Draft>): void;
  reset(): void;
  catalog: Catalog | null;
  setCatalog(c: Catalog): void;
}
const Ctx = createContext<Booking | null>(null);
const EMPTY: Draft = { location: DEFAULT_CENTER, addressText: '', locationSource: 'default', category: null, tier: null };

export function BookingProvider({ children }: { children: ReactNode }) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const v = useMemo<Booking>(() => ({
    draft, catalog, setCatalog,
    update: (p) => setDraft((d) => ({ ...d, ...p })),
    reset: () => setDraft((d) => ({ ...EMPTY, location: d.location, addressText: d.addressText, locationSource: d.locationSource })),
  }), [draft, catalog]);
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}

export function useBooking(): Booking {
  const b = useContext(Ctx);
  if (!b) throw new Error('useBooking outside BookingProvider');
  return b;
}
