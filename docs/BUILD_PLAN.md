# Phase 1 build plan

Goal: a client app, an artisan app and an ops console good enough to run a closed pilot in two
Accra neighbourhoods with 20 to 30 vetted artisans and three categories (plumbing, electrical, AC).

Estimates assume one full-time engineer. They are planning figures, not commitments.

| # | Milestone | Weeks | Status |
|---|---|---|---|
| M1 | Foundation and core booking API | 1–2 | **Done in this PR** |
| M2 | Real payments, SMS and background worker | 3–4 | Next |
| M3 | Realtime location and tracking | 5 | |
| M4 | Artisan app (React Native / Expo) | 6–8 | |
| M5 | Client app (React Native / Expo) | 8–10 | **Started early**: tappable flow, maps layer |
| M6 | Ops console (Next.js) | 10–11 | |
| M7 | Pilot hardening and closed beta | 12–14 | |

The artisan app comes before the client app: supply is the harder side, and artisans can start
using it for jobs the ops team books by hand while the client app is built.

## M1 · Foundation and core booking API (done)

- Monorepo: `packages/domain` (pure rules) and `apps/api` (Fastify, Postgres + PostGIS).
- Domain: job state machine, tiers, quote validation against bands, settlement with call-out
  credit and commission on labour only, cash commission as artisan debt, matching score,
  Bayesian ratings with blind reveal, Ghana phone normalisation.
- API: phone OTP with hashing, expiry, attempt and request limits; bookings; sequential
  dispatch (30 s offers, radius widening 5 → 8 → 12 km, 5 min timeout to "unmatched");
  versioned quotes; double-entry ledger; ratings; ops onboarding.
- Tests: 28 domain unit tests, 20 API tests running a full job end to end against PostGIS.
- CI: GitHub Actions with a PostGIS service.

## M2 · Payments, SMS and worker

- Payment provider adapter (`PaymentProvider` interface) with one real implementation.
  Paystack and Hubtel both collect MTN MoMo, Telecel Cash and AT Money in Ghana; choose on
  fees, payout support and settlement time after talking to both.
  - Call-out: charge on booking, webhook → `startMatching`. Verify webhook signatures.
  - Balance: charge on completion, auto-confirm after 24 h via the worker.
  - Payouts to artisans' MoMo, daily batch; 24 h hold after a payout number changes.
- SMS adapter (Hubtel or Africa's Talking) for OTP and job offers (offers also go by SMS
  because push is unreliable on budget Android phones). Register a sender ID.
- Move the offer sweep out of the API process into a worker guarded by a Postgres advisory
  lock, so running two API instances is safe.
- Rate limiting per IP and per phone at the edge (`@fastify/rate-limit`).
- Exit: a real MoMo payment moves a job from booked to matching in staging.

## M3 · Realtime

- WebSocket gateway: job state changes pushed to both parties; artisan location streamed to
  the client while en route.
- Redis GEO for live artisan positions; Postgres keeps snapshots at state changes only.
- Replace `roughEtaMin` with a routing provider (Google Routes, or self-hosted OSRM if cost
  matters), cached per artisan-job pair.
- Exit: client sees the artisan's dot move with under 5 s lag on a 3G connection.

## M4 · Artisan app

- Expo app sharing `@amrevo/domain`. Screens: sign in, go online (foreground + background
  location), offer with countdown, navigate (hand off to Google Maps), arrival code, quote
  builder with photo capture, complete with after photos and receipt, wallet and debt, rate client.
- Offline queue: every action carries a client timestamp and idempotency key and is retried.
- Photo upload to object storage via presigned URLs; server stores references only.
- Exit: an artisan completes a job end to end on a low-end Android phone (2 GB RAM).

## M5 · Client app

- Screens follow the mockups: home map, category and tier, describe and confirm (photo, Ghana
  Post GPS address, landmark), matching, artisan on the way with start code, approve quote,
  pay and rate, job history, favourite artisans.
- Exit: five non-technical testers book a job without help.
- Done so far (`apps/client`): phone sign-in, home map with pin drop and place search, tier
  picker, confirm (landmark, Ghana Post GPS, now or a slot, payment method), matching, artisan
  card with start code, quote approve/decline, confirm and pay, blind rating, job history.
  API additions: `/geo/*` place search proxy behind `GeoProvider` (Google or offline list),
  `GET /jobs`, artisan card and quote items on `GET /jobs/:id`, CORS for the web preview, and
  `npm run sim:artisan` to click through a whole job without the artisan app.
- Still to do: photos on the booking, real payment prompt (M2), live tracking over WebSocket
  (M3, polling for now), favourite artisans, in-app call/chat with masked numbers, choosing
  from the top 3 artisans for scheduled jobs, offline action queue.

## M6 · Ops console

- Artisan onboarding with verification checklist (Ghana Card, face match, trade cert,
  guarantor, skill test), level changes, suspension.
- Live jobs board and map, manual dispatch for concierge bookings, disputes with event log,
  photos and quote history, refunds, debt collection.
- Exit: ops can run a day of jobs without database access.

## M7 · Pilot hardening

- Sentry, structured logs, dashboard of match rate, time to accept, completion, dispute rate.
- Load test dispatch at 10× pilot volume.
- Register with the Data Protection Commission; short legal review of payment flows against
  the Payment Systems and Services Act, 2019.
- Play Store internal testing track, then closed beta.
- Exit criteria for Phase 1 (from the design): median time to accept under 5 minutes,
  completion at least 85%, dispute rate under 5%.

## Things you need to set up (owner actions)

- Merchant accounts with the chosen payment provider (business registration documents needed).
- SMS provider account and sender ID.
- Google Maps Platform project with billing and API key restrictions: see [MAPS_SETUP.md](MAPS_SETUP.md).
- Google Play developer account.
- Hosting: managed Postgres with PostGIS (e.g. Supabase, Neon, RDS) and a container host.

## Decisions taken in M1 (change them deliberately)

- Modular monolith in TypeScript; no microservices until a module needs separate scaling.
- Sequential offers, not broadcast.
- Commission 13% of labour (`TAKE_RATE_BPS`), none on materials; call-out credited to labour.
- Ratings blind for 72 h; displayed score is a Bayesian average with prior 4.5 × 10.
- Before acceptance an artisan sees the job location rounded to about 1 km and no address.
