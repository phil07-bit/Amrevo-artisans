# Working on Amrevo Artisans

- Read README.md "Conventions" before changing money, job state or ledger code.
- Business rules belong in `packages/domain` (pure, unit tested). The API wires them to the database.
- API tests need Postgres with PostGIS at TEST_DATABASE_URL; they drop and recreate the `public` schema.
- Run `npm run typecheck && npm test` before pushing.
- New schema changes go in a new numbered file in `apps/api/migrations/`; never edit an applied migration.
- Client app (`apps/client`, Expo SDK 58): screens never import a maps SDK; use `src/maps/AppMap` and `createPlaceSearch()`. Vendor place search lives behind `GeoProvider` in `apps/api/src/lib/geo/`.
- `npm run sim:artisan -w @amrevo/api` plays an artisan so the client flow can be clicked through end to end.
