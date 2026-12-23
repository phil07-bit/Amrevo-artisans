# Client app (Expo)

The customer app: pick a trade and tier, confirm the job, watch the artisan come, approve the
quote, pay and rate. Screens live in `src/app/` (Expo Router); maps sit behind `src/maps/`.

## Run it

From the repo root, with the API running (see the root README):

```bash
cp apps/client/.env.example apps/client/.env     # set EXPO_PUBLIC_API_URL
npm install
npm run sim:artisan -w @amrevo/api               # a pretend artisan who takes your bookings
cd apps/client && npx expo start                 # scan the QR code with Expo Go, or press w for web
```

- Sign in with any Ghana number; in development the API prints the SMS code to its console.
- `EXPO_PUBLIC_API_URL`: Android emulator `http://10.0.2.2:3000`; a phone on Wi-Fi needs your
  computer's LAN IP, e.g. `http://192.168.1.20:3000`.
- For the web preview, start the API with `CORS_ORIGINS=http://localhost:8081`.

## Maps

`AppMap` is the only map component screens use.

| Where | What draws the map |
|---|---|
| Android with `GOOGLE_MAPS_ANDROID_KEY`, or Expo Go | Google Maps SDK |
| Android build without a key | Schematic map (no network) |
| iOS | Apple Maps, or Google with `GOOGLE_MAPS_IOS_KEY` |
| Web with `EXPO_PUBLIC_GOOGLE_MAPS_WEB_KEY` | Google Maps JavaScript API (demo search uses Google Places too) |
| Web without a key | Schematic map |

Place search calls the API's `/geo/*` routes, never Google directly. Setup steps for keys and
billing: [docs/MAPS_SETUP.md](../../docs/MAPS_SETUP.md).

## Low-bandwidth choices

- Search waits 350 ms after typing stops and needs 3+ characters.
- The job screen polls every 4–15 s depending on state, and stops while the app is in the background.
- Requests time out after 15 s with a plain "check your data" message instead of hanging.
- No images or web fonts; the Android JS bundle is about 2.7 MB.

## Web preview for testers (no installs)

`EXPO_PUBLIC_DEMO=1` builds the app with an in-browser backend (`src/demo/`): same routes and
rules as the API (it reuses `@amrevo/domain`), demo data kept in the browser, sign-in code
always `123456`, and a pretend artisan who accepts, drives over, quotes and completes on a timer.
`netlify.toml` builds this for Netlify; with the repository linked there, every pull request
gets its own preview link. Demo mode never ships in a store build.

- Production (the `main` branch): https://amrevo-artisans.netlify.app
- A branch: `https://<branch-name-with-dashes>--amrevo-artisans.netlify.app`, e.g.
  https://claude-project-thread-5nbghc--amrevo-artisans.netlify.app
