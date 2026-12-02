import type { LatLng } from '@amrevo/domain';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';
import { c } from '../lib/theme';
import type { AppMapProps } from './types';

/** Degrees of longitude across the view at the default zoom (~2.2 km in Accra). */
const SPAN_LNG = 0.02;

/**
 * A no-network stand-in for a real map: a plain grid with pins placed by an equirectangular
 * projection (accurate enough at city scale). Used on web and on Android builds without a
 * Google Maps key, so the booking flow works before billing is set up. Pin-drop works by panning.
 */
export function SchematicMap({ center, pins = [], pickMode, onCenterChange, fitPins, style }: AppMapProps) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<LatLng>(center);
  const [drag, setDrag] = useState({ dx: 0, dy: 0 });
  const span = useMemo(() => {
    if (!fitPins || pins.length < 2) return SPAN_LNG;
    const lngs = pins.map((p) => p.at.lng), lats = pins.map((p) => p.at.lat);
    const need = Math.max(Math.max(...lngs) - Math.min(...lngs), (Math.max(...lats) - Math.min(...lats)) * (size.w / Math.max(size.h, 1)));
    return Math.max(SPAN_LNG / 2, need * 1.6);
  }, [fitPins, pins, size]);

  // Follow the centre prop (e.g. after a search). When fitting pins, centre on their midpoint.
  useEffect(() => {
    if (fitPins && pins.length >= 2) {
      setView({ lat: pins.reduce((s, p) => s + p.at.lat, 0) / pins.length, lng: pins.reduce((s, p) => s + p.at.lng, 0) / pins.length });
    } else setView(center);
  }, [center.lat, center.lng, fitPins, pins.map((p) => `${p.at.lat},${p.at.lng}`).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  const pxPerDeg = size.w > 0 ? size.w / span : 1;
  const project = (p: LatLng) => ({
    x: size.w / 2 + (p.lng - view.lng) * pxPerDeg + drag.dx,
    y: size.h / 2 - (p.lat - view.lat) * pxPerDeg + drag.dy,
  });

  const viewRef = useRef(view); viewRef.current = view;
  const pxRef = useRef(pxPerDeg); pxRef.current = pxPerDeg;
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => !!pickMode,
    onMoveShouldSetPanResponder: () => !!pickMode,
    onPanResponderMove: (_e, g) => setDrag({ dx: g.dx, dy: g.dy }),
    onPanResponderRelease: (_e, g) => {
      const next = { lat: viewRef.current.lat + g.dy / pxRef.current, lng: viewRef.current.lng - g.dx / pxRef.current };
      setDrag({ dx: 0, dy: 0 });
      setView(next);
      onCenterChange?.(next);
    },
  }), [pickMode, onCenterChange]);

  // Decorative streets that move with the map, so panning feels like panning.
  const grid = 60;
  const offX = ((((view.lng * pxPerDeg) % grid) + grid) % grid) - drag.dx;
  const offY = ((((-view.lat * pxPerDeg) % grid) + grid) % grid) - drag.dy;
  const lines = size.w ? [
    ...Array.from({ length: Math.ceil(size.w / grid) + 2 }, (_, i) => <View key={`v${i}`} style={[s.vroad, { left: i * grid - offX }]} />),
    ...Array.from({ length: Math.ceil(size.h / grid) + 2 }, (_, i) => <View key={`h${i}`} style={[s.hroad, { top: i * grid - offY }]} />),
  ] : null;

  return (
    <View style={[s.map, style]} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })} {...pan.panHandlers}
      accessibilityLabel={pickMode ? 'Map. Drag to move the pin to your exact location.' : 'Map'}>
      {lines}
      {size.w > 0 && pins.map((p) => {
        const { x, y } = project(p.at);
        return (
          <View key={p.id} style={[s.pin, p.kind === 'artisan' ? s.artisanPin : s.jobPin, { left: x - 14, top: y - 14 }]} pointerEvents="none">
            <Text style={s.pinText}>{p.label ?? ''}</Text>
          </View>
        );
      })}
      {pickMode && <View pointerEvents="none" style={s.centerPin}><View style={s.centerHead} /><View style={s.centerStem} /></View>}
      <Text style={s.badge} pointerEvents="none">Map preview · add a Google Maps key for the real map</Text>
    </View>
  );
}

const s = StyleSheet.create({
  map: { backgroundColor: c.map, overflow: 'hidden' },
  vroad: { position: 'absolute', top: 0, bottom: 0, width: 8, backgroundColor: c.road },
  hroad: { position: 'absolute', left: 0, right: 0, height: 8, backgroundColor: c.road },
  pin: { position: 'absolute', width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: c.surface },
  jobPin: { backgroundColor: c.ink },
  artisanPin: { backgroundColor: c.accent },
  pinText: { color: c.surface, fontSize: 10, fontWeight: '700' },
  centerPin: { position: 'absolute', left: '50%', top: '50%', marginLeft: -12, marginTop: -40, alignItems: 'center' },
  centerHead: { width: 24, height: 24, borderRadius: 12, backgroundColor: c.accent, borderWidth: 4, borderColor: c.surface },
  centerStem: { width: 3, height: 16, backgroundColor: c.ink },
  badge: { position: 'absolute', left: 8, bottom: 6, fontSize: 10, color: c.muted, backgroundColor: 'rgba(255,255,255,0.8)', paddingHorizontal: 6, borderRadius: 4 },
});
