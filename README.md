# Amrevo Artisans

Book a vetted plumber, electrician or AC technician the way you book a ride: pick the job and tier,
see the price band, get matched with a nearby artisan, approve their quote on site, pay with MoMo,
and rate each other.

Product and system design: https://claude.ai/artifact/24BoNznhP2ffcQEkxJAinC
Build plan: [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md)

## What is here (Milestone 1)

```
packages/domain   Pure business rules shared by the API and (later) both apps. No I/O.
                  money (pesewas), tiers, job state machine, quote and settlement maths,
                  matching score, Bayesian ratings, Ghana phone normalisation.
apps/client       Expo (React Native) client app: book, track, approve the quote, pay, rate.
                  See apps/client/README.md. Maps setup: docs/MAPS_SETUP.md.
apps/api          Fastify + PostgreSQL/PostGIS backend: phone OTP sign-in, catalogue, bookings,
                  sequential dispatch with 30 s offers, quotes, settlement into a double-entry
                  ledger, cash commission debt, blind two-way ratings, ops onboarding.
```

## Run it

Needs Node 20+ and Docker (or a local Postgres 16 with PostGIS).

```bash
cp .env.example .env            # then edit secrets
docker compose up -d            # Postgres + PostGIS, creates amrevo and amrevo_test
npm install
set -a; . ./.env; set +a
npm run migrate                 # creates tables and seeds the launch catalogue
npm run dev                     # API on http://localhost:3000
npm test                        # domain unit tests + API tests against amrevo_test
npm run typecheck
```

In development the SMS sender prints OTP codes to the console, and `POST /jobs/:id/callout/pay`
marks the call-out as paid. Both are refused in production.

## API sketch

| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | `/auth/otp/request`, `/auth/otp/verify` | anyone | Phone sign-in |
| GET | `/catalog` | anyone | Categories and tiers with fees and bands |
| GET | `/geo/autocomplete`, `/geo/places/:id`, `/geo/reverse` | signed in | Place search and geocoding via `GeoProvider` |
| GET | `/jobs` | client | The client's recent jobs |
| POST | `/jobs` | client | Book a job, returns the 4-digit start code |
| POST | `/jobs/:id/callout/pay` | client | Dev payment stub, starts matching |
| GET | `/jobs/:id` | participants | Job; artisans see the address only after accepting |
| POST | `/jobs/:id/events` | participants | DEPART, ARRIVE (needs start code), COMPLETE, CONFIRM, CANCEL... |
| POST | `/jobs/:id/quotes` | artisan | Itemised quote; new version supersedes the old |
| POST | `/jobs/:id/quotes/:v/approve` | client | Approve a specific version |
| POST/GET | `/jobs/:id/ratings` | participants | Blind two-way ratings |
| POST | `/artisan/status` | artisan | Online/offline plus location ping |
| GET | `/artisan/offers`, POST `/offers/:id/accept|decline` | artisan | Dispatch |
| GET | `/artisan/wallet` | artisan | Balance, cash-commission debt, rating |
| POST | `/ops/artisans/:userId`, `/ops/sweep` | ops | Onboard artisan; run offer sweep |

## Conventions

- Money is integer pesewas everywhere. Percentages are basis points.
- Every job transition goes through `nextState()` in `packages/domain/src/jobState.ts` and is
  appended to `job_events`. Never update `jobs.state` directly.
- Every money movement writes balanced `ledger_entries` (rows for one `entry_id` sum to zero).
- Prices in `002_seed_catalog.sql` are placeholders until real bands are measured.
