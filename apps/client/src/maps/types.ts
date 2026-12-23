import type { LatLng } from '@amrevo/domain';
import type { StyleProp, ViewStyle } from 'react-native';

export interface MapPin { id: string; at: LatLng; kind: 'job' | 'artisan'; label?: string }

/**
 * The only map API screens use. Screens never import react-native-maps (or any vendor SDK)
 * directly, so the vendor can change by editing files in src/maps/ only.
 */
export interface AppMapProps {
  center: LatLng;
  pins?: MapPin[];
  /** Pin-drop mode: a fixed pin sits in the middle and the user pans the map under it. */
  pickMode?: boolean;
  /** Called when the user stops panning in pickMode, with the new centre. */
  onCenterChange?(c: LatLng): void;
  /** Zoom to fit all pins (artisan on the way + job). */
  fitPins?: boolean;
  style?: StyleProp<ViewStyle>;
}
