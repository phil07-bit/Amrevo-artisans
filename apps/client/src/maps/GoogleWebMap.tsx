import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { c } from '../lib/theme';
import { loadGoogleMaps, onGoogleAuthFailure } from './googleWeb';
import { SchematicMap } from './SchematicMap';
import type { AppMapProps } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Google Maps (JavaScript API) behind the same props as every other AppMap. */
export function GoogleWebMap(props: AppMapProps) {
  const { center, pins = [], pickMode, onCenterChange, fitPins, style } = props;
  const host = useRef<any>(null);
  const map = useRef<any>(null);
  const markers = useRef<any[]>([]);
  // Time of our last own camera move; idle events soon after it are ours, not a user's drag.
  const programmatic = useRef(0);
  const onCenter = useRef(onCenterChange); onCenter.current = onCenterChange;
  const pick = useRef(pickMode); pick.current = pickMode;
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => onGoogleAuthFailure(() => setFailed(true)), []);

  // Create the map once.
  useEffect(() => {
    let cancelled = false;
    loadGoogleMaps().then(async (gm) => {
      const el = host.current as unknown as HTMLElement | null;
      if (cancelled || !el) return;
      const { Map } = await gm.importLibrary('maps');
      programmatic.current = Date.now();
      map.current = new Map(el, {
        center: { lat: center.lat, lng: center.lng }, zoom: 16,
        disableDefaultUI: true, zoomControl: true, clickableIcons: false, gestureHandling: 'greedy',
      });
      map.current.addListener('idle', () => {
        if (Date.now() - programmatic.current < 1500) return;
        if (!pick.current) return;
        const cc = map.current.getCenter();
        onCenter.current?.({ lat: cc.lat(), lng: cc.lng() });
      });
      setReady(true);
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Follow the centre, or fit all pins.
  const pinKey = pins.map((p) => `${p.id}:${p.at.lat},${p.at.lng}`).join('|');
  useEffect(() => {
    const m = map.current;
    const gm = (globalThis as any).google?.maps;
    if (!m || !gm || failed) return;
    for (const mk of markers.current) mk.setMap(null);
    markers.current = pins.map((p) => new gm.Marker({
      map: m, position: { lat: p.at.lat, lng: p.at.lng }, title: p.label, clickable: false,
      label: p.label ? { text: p.label, color: '#fff', fontSize: '10px', fontWeight: '700' } : undefined,
      icon: { path: gm.SymbolPath.CIRCLE, scale: 13, fillColor: p.kind === 'artisan' ? c.accent : c.ink, fillOpacity: 1, strokeColor: '#fff', strokeWeight: 3 },
    }));
    if (fitPins && pins.length >= 2) {
      const b = new gm.LatLngBounds();
      pins.forEach((p) => b.extend({ lat: p.at.lat, lng: p.at.lng }));
      programmatic.current = Date.now();
      m.fitBounds(b, 60);
    } else {
      const cur = m.getCenter();
      if (!cur || Math.abs(cur.lat() - center.lat) > 1e-6 || Math.abs(cur.lng() - center.lng) > 1e-6) {
        programmatic.current = Date.now();
        m.panTo({ lat: center.lat, lng: center.lng });
      }
    }
  }, [center.lat, center.lng, fitPins, pinKey, ready, failed]); // eslint-disable-line react-hooks/exhaustive-deps

  if (failed) return <SchematicMap {...props} />;
  return (
    <View style={[s.wrap, style]}>
      <View ref={host} style={StyleSheet.absoluteFill} />
      {pickMode && <View pointerEvents="none" style={s.centerPin}><View style={s.centerHead} /><View style={s.centerStem} /></View>}
      {!ready && <Text style={s.loading} pointerEvents="none">Loading map…</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { backgroundColor: c.map, overflow: 'hidden' },
  centerPin: { position: 'absolute', left: '50%', top: '50%', marginLeft: -12, marginTop: -40, alignItems: 'center' },
  centerHead: { width: 24, height: 24, borderRadius: 12, backgroundColor: c.accent, borderWidth: 4, borderColor: c.surface },
  centerStem: { width: 3, height: 16, backgroundColor: c.ink },
  loading: { position: 'absolute', alignSelf: 'center', top: '45%', color: c.muted, fontSize: 13 },
});
