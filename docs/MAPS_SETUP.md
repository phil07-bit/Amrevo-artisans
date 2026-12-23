# Maps setup (Google Maps Platform)

The apps run without any Google key: place search uses a small built-in list of Accra places,
Android shows a schematic map and iOS uses Apple Maps. Do the steps below when the Google
Cloud billing account is ready. Nothing in the code needs to change, only environment variables.

## How maps are wired

```
Phone (Expo app)                               API (apps/api)                     Vendor
────────────────                               ──────────────                     ──────
AppMap  ── react-native-maps ── Maps SDK for Android / iOS (map tiles only, key in the app)
AppMap (web) ── Maps JavaScript API (browser key, website-restricted)
search box ──► GET /geo/autocomplete  ──► GeoProvider ──► Places API (New) autocomplete
pick result ─► GET /geo/places/:id    ──► (cached)   ──► Places API (New) place details
drag pin ────► GET /geo/reverse       ──►            ──► Geocoding API
```

- **Web preview (Netlify, demo mode)** has no server, so with a browser key it draws the map and
  runs search and pin lookups with the Maps JavaScript API in the page. If the key is missing or
  rejected it falls back to the schematic map and the offline Accra place list.
- **The paid lookups (search, details, reverse geocoding) run on the server.** The server key
  never ships inside the app, results are cached in memory (`CachedGeoProvider`), and every
  call needs a signed-in user, so a leaked app cannot run up the bill.
- **Swapping vendor** means a new class implementing `GeoProvider`
  (`apps/api/src/lib/geo/types.ts`) for search, and a new `src/maps/AppMap.native.tsx` in the
  client for the map. Screens only use `AppMap` and `createPlaceSearch()`.
- Autocomplete uses **session tokens**: the keystrokes of one search plus the final details
  lookup are billed together as one session. Details requests ask only for
  `id,formattedAddress,location` (the cheapest field set).

## 1. Create the project and enable APIs

In [Google Cloud Console](https://console.cloud.google.com/) create a project (e.g. `amrevo-prod`),
attach the billing account, then enable:

| API | Used by | Needed |
|---|---|---|
| **Maps JavaScript API** | Web preview: the map, and (with the two below) search in the browser | Yes, for the Netlify preview |
| **Maps SDK for Android** | Client app map | Yes, for the Android app |
| **Places API (New)** | Server: search-as-you-type and place details | Yes |
| **Geocoding API** | Server: address for a dropped pin | Yes |
| Maps SDK for iOS | Client app map on iPhone | Only if you want Google rather than Apple Maps on iOS |
| Routes API | Server: road ETAs (milestone M3) | Later |

Enable **Places API (New)**, not the legacy "Places API"; the code calls `places.googleapis.com/v1`.

## 2. Create restricted keys (one per place it is used)

APIs & Services → Credentials → Create credentials → API key, then edit each:

| Key | Application restriction | API restriction | Goes in |
|---|---|---|---|
| Android | Android apps: package `com.amrevo.client` + SHA-1 of the signing certificate(s) | Maps SDK for Android | `GOOGLE_MAPS_ANDROID_KEY` (EAS secret) |
| iOS (optional) | iOS apps: bundle id `com.amrevo.client` | Maps SDK for iOS | `GOOGLE_MAPS_IOS_KEY` (EAS secret) |
| Web (Netlify preview) | Websites: `https://amrevo-artisans.netlify.app/*` and `https://*--amrevo-artisans.netlify.app/*` (previews and branches). If the console refuses that wildcard, list each preview host, e.g. `https://deploy-preview-2--amrevo-artisans.netlify.app/*` | Maps JavaScript API, Places API (New), Geocoding API | `EXPO_PUBLIC_GOOGLE_MAPS_WEB_KEY` (Netlify environment variable) |
| Server | IP addresses: your API server's outbound IP | Places API (New), Geocoding API | `GOOGLE_MAPS_SERVER_KEY` (API `.env`) |

SHA-1 fingerprints: run `eas credentials` (Android → keystore) for the upload key, and copy
the **app signing key** SHA-1 from Play Console → Setup → App signing. Add both, or the map
is blank in the Play Store build.

## 3. Cap the spend before launch

- Billing → Budgets & alerts: a monthly budget (e.g. USD 50) with alerts at 50/90/100%.
- APIs & Services → each API → Quotas: cap requests per day (e.g. Places autocomplete
  2,000/day during the pilot). A cap turns a bug or abuse into errors, not a bill.
- Check current prices and free monthly usage per SKU at
  https://developers.google.com/maps/billing-and-pricing/pricing. Pricing changed in 2025, so
  use the page rather than older blog posts.

## 4. Turn it on

Web preview (Netlify → project `amrevo-artisans` → Project configuration → Environment
variables → Add a variable):
```
EXPO_PUBLIC_GOOGLE_MAPS_WEB_KEY=...   # scope: Builds; all deploy contexts
```
Then Deploys → Trigger deploy (or push any commit). The key is baked into the page at build
time and is readable by anyone who opens it, which is normal for browser keys: the website
restriction is what protects it.

API (`.env`):
```
GOOGLE_MAPS_SERVER_KEY=...        # GEO_PROVIDER switches to google automatically
```
Client (EAS secrets, or `apps/client/.env` for local builds):
```
GOOGLE_MAPS_ANDROID_KEY=...
GOOGLE_MAPS_IOS_KEY=...           # optional
```
Keys are baked in at build time, so rebuild the app (`eas build`) after adding them. Expo Go
on Android uses its own Google key, so the real map already shows there during development.

## Accuracy in Ghana: what the code does about it

Google has the best coverage of places in Accra, but many homes still have no usable street
address. So the booking screen always asks for a **dragged pin** (the source of truth for
dispatch), a **landmark**, and optionally a **Ghana Post GPS** code. The artisan gets all three
after accepting.
