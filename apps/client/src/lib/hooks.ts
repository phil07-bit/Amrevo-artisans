import type { LatLng } from '@amrevo/domain';
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

/**
 * Poll while the app is in the foreground. Stops in the background (saves data and battery)
 * and polls once immediately on return. Interval can change between renders.
 */
export function usePoll(fn: () => Promise<unknown>, intervalMs: number | null) {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    if (intervalMs === null) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = AppState.currentState !== 'background';
    let stopped = false;
    const tick = async () => {
      if (stopped || !active) return;
      try { await fnRef.current(); } catch { /* surfaced by the caller's own state */ }
      if (!stopped && active) timer = setTimeout(tick, intervalMs);
    };
    timer = setTimeout(tick, intervalMs);
    const sub = AppState.addEventListener('change', (s) => {
      const was = active;
      active = s === 'active';
      if (active && !was) { clearTimeout(timer); void tick(); }
      if (!active) clearTimeout(timer);
    });
    return () => { stopped = true; clearTimeout(timer); sub.remove(); };
  }, [intervalMs]);
}

/**
 * One-shot device position. Uses the last known fix first (instant, no GPS warm-up), then a
 * balanced-accuracy fix. Returns null if permission is refused, so callers fall back to a pin.
 */
export function useDevicePosition() {
  const [pos, setPos] = useState<LatLng | null>(null);
  const [status, setStatus] = useState<'pending' | 'granted' | 'denied'>('pending');
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (cancelled) return;
        if (perm.status !== 'granted') { setStatus('denied'); return; }
        setStatus('granted');
        const last = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 });
        if (last && !cancelled) setPos({ lat: last.coords.latitude, lng: last.coords.longitude });
        const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (!cancelled) setPos({ lat: fix.coords.latitude, lng: fix.coords.longitude });
      } catch {
        if (!cancelled) setStatus('denied');
      }
    })();
    return () => { cancelled = true; };
  }, []);
  return { pos, status };
}
