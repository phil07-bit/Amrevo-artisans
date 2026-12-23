// Web build. Google Maps when EXPO_PUBLIC_GOOGLE_MAPS_WEB_KEY is set at build time,
// otherwise the schematic map (no network, no key).
import { GoogleWebMap } from './GoogleWebMap';
import { googleWebEnabled } from './googleWeb';
import { SchematicMap } from './SchematicMap';
import type { AppMapProps } from './types';

export type { AppMapProps, MapPin } from './types';
export const AppMap = (props: AppMapProps) => (googleWebEnabled ? <GoogleWebMap {...props} /> : <SchematicMap {...props} />);
