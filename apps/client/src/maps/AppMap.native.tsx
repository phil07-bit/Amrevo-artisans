import Constants, { ExecutionEnvironment } from 'expo-constants';
import { useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import MapView, { Marker, PROVIDER_DEFAULT, PROVIDER_GOOGLE, type Region } from 'react-native-maps';
import { GOOGLE_MAPS_CONFIGURED } from '../lib/config';
import { c } from '../lib/theme';
import { SchematicMap } from './SchematicMap';
import type { AppMapProps } from './types';

export type { AppMapProps, MapPin } from './types';

const DELTA = 0.012; // ~1.3 km tall: street level without loading too many tiles

/**
 * Which native map to draw:
 * - Android: Google Maps SDK. Needs a key in the build, except in Expo Go which ships its own.
 *   Without one the SDK shows a blank grey map, so fall back to the schematic map instead.
 * - iOS: Google Maps SDK when an iOS key is configured, otherwise Apple Maps (free, no key).
 */
const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
const useSchematic = Platform.OS === 'android' && !GOOGLE_MAPS_CONFIGURED.android && !inExpoGo;
const provider = Platform.OS === 'android' || GOOGLE_MAPS_CONFIGURED.ios ? PROVIDER_GOOGLE : PROVIDER_DEFAULT;

export function AppMap(props: AppMapProps) {
  if (useSchematic) return <SchematicMap {...props} />;
  return <NativeMap {...props} />;
}

function NativeMap({ center, pins = [], pickMode, onCenterChange, fitPins, style }: AppMapProps) {
  const ref = useRef<MapView>(null);
  const programmatic = useRef(false);

  useEffect(() => {
    if (fitPins && pins.length >= 2) {
      ref.current?.fitToCoordinates(pins.map((p) => ({ latitude: p.at.lat, longitude: p.at.lng })), {
        edgePadding: { top: 80, right: 60, bottom: 80, left: 60 }, animated: true,
      });
      return;
    }
    programmatic.current = true;
    ref.current?.animateToRegion({ latitude: center.lat, longitude: center.lng, latitudeDelta: DELTA, longitudeDelta: DELTA }, 400);
  }, [center.lat, center.lng, fitPins, pins.map((p) => `${p.at.lat},${p.at.lng}`).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  const onRegionChangeComplete = (r: Region) => {
    // Ignore the move we caused ourselves, or a search result would echo back as a "pin drop".
    if (programmatic.current) { programmatic.current = false; return; }
    if (pickMode) onCenterChange?.({ lat: r.latitude, lng: r.longitude });
  };

  return (
    <View style={[s.wrap, style]}>
      <MapView
        ref={ref}
        style={StyleSheet.absoluteFill}
        provider={provider}
        initialRegion={{ latitude: center.lat, longitude: center.lng, latitudeDelta: DELTA, longitudeDelta: DELTA }}
        onRegionChangeComplete={onRegionChangeComplete}
        showsUserLocation
        showsMyLocationButton={false}
        toolbarEnabled={false}
        showsBuildings={false}
        showsIndoors={false}
        showsTraffic={false}
        rotateEnabled={false}
        pitchEnabled={false}
        loadingEnabled
      >
        {pins.map((p) => (
          <Marker key={p.id} coordinate={{ latitude: p.at.lat, longitude: p.at.lng }} title={p.label}
            pinColor={p.kind === 'artisan' ? c.accent : c.ink} tracksViewChanges={false} />
        ))}
      </MapView>
      {pickMode && <View pointerEvents="none" style={s.centerPin}><View style={s.centerHead} /><View style={s.centerStem} /></View>}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { backgroundColor: c.map, overflow: 'hidden' },
  centerPin: { position: 'absolute', left: '50%', top: '50%', marginLeft: -12, marginTop: -40, alignItems: 'center' },
  centerHead: { width: 24, height: 24, borderRadius: 12, backgroundColor: c.accent, borderWidth: 4, borderColor: c.surface },
  centerStem: { width: 3, height: 16, backgroundColor: c.ink },
});
