/**
 * Preset visit slots for scheduled jobs: the next three days at 09:00, 13:00 and 16:00
 * Accra time (GMT, no daylight saving). Presets avoid a date-picker dependency and are
 * quicker to tap on a small screen. Slots less than 2 hours away are skipped.
 */
export function upcomingSlots(now = new Date()): Array<{ iso: string; label: string }> {
  const out: Array<{ iso: string; label: string }> = [];
  const hours = [9, 13, 16];
  for (let d = 0; d < 3; d++) {
    for (const h of hours) {
      const t = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + d, h));
      if (t.getTime() - now.getTime() < 2 * 3_600_000) continue;
      const day = d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : t.toLocaleDateString('en-GH', { weekday: 'short', timeZone: 'UTC' });
      out.push({ iso: t.toISOString(), label: `${day} ${h <= 12 ? `${h} am` : `${h - 12} pm`}`.replace('12 am', '12 pm') });
    }
  }
  return out;
}

export const formatWhen = (iso: string) =>
  new Date(iso).toLocaleString('en-GH', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Accra' });
