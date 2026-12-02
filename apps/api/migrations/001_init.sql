-- Amrevo Artisans: initial schema.
-- Money columns are integer pesewas (bigint). Locations are PostGIS geography points (WGS84).
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE users (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone       text NOT NULL UNIQUE CHECK (phone ~ '^\+233[0-9]{9}$'),
  name        text,
  is_artisan  boolean NOT NULL DEFAULT false,
  is_ops      boolean NOT NULL DEFAULT false,
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE otp_codes (
  id          bigserial PRIMARY KEY,
  phone       text NOT NULL,
  code_hash   text NOT NULL,
  expires_at  timestamptz NOT NULL,
  attempts    int NOT NULL DEFAULT 0,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX otp_codes_phone_idx ON otp_codes (phone, created_at DESC);

CREATE TABLE categories (
  id    text PRIMARY KEY,
  name  text NOT NULL
);

CREATE TABLE services (
  id           serial PRIMARY KEY,
  category_id  text NOT NULL REFERENCES categories(id),
  tier         text NOT NULL CHECK (tier IN ('quick_fix','standard','inspection')),
  callout_fee  bigint NOT NULL CHECK (callout_fee >= 0),
  band_min     bigint NOT NULL CHECK (band_min >= 0),
  band_max     bigint CHECK (band_max IS NULL OR band_max >= band_min),
  min_level    text NOT NULL CHECK (min_level IN ('probation','verified','pro')),
  active       boolean NOT NULL DEFAULT true,
  UNIQUE (category_id, tier)
);

CREATE TABLE artisan_profiles (
  user_id           uuid PRIMARY KEY REFERENCES users(id),
  level             text NOT NULL DEFAULT 'probation' CHECK (level IN ('probation','verified','pro')),
  online            boolean NOT NULL DEFAULT false,
  last_location     geography(Point, 4326),
  last_seen_at      timestamptz,
  last_assigned_at  timestamptz,
  wallet_balance    bigint NOT NULL DEFAULT 0,
  debt              bigint NOT NULL DEFAULT 0 CHECK (debt >= 0),
  debt_limit        bigint NOT NULL DEFAULT 15000,
  rating_sum        int NOT NULL DEFAULT 0,
  rating_count      int NOT NULL DEFAULT 0,
  payout_momo       text
);
CREATE INDEX artisan_profiles_location_idx ON artisan_profiles USING gist (last_location) WHERE online;

CREATE TABLE artisan_skills (
  artisan_id   uuid NOT NULL REFERENCES artisan_profiles(user_id),
  category_id  text NOT NULL REFERENCES categories(id),
  verified     boolean NOT NULL DEFAULT false,
  PRIMARY KEY (artisan_id, category_id)
);

CREATE TABLE verifications (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id),
  type         text NOT NULL CHECK (type IN ('ghana_card','face_match','trade_cert','guarantor','police','skill_test')),
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','passed','failed')),
  evidence_ref text,
  reviewed_by  uuid REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE jobs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id      uuid NOT NULL REFERENCES users(id),
  artisan_id     uuid REFERENCES artisan_profiles(user_id),
  service_id     int NOT NULL REFERENCES services(id),
  callout_fee    bigint NOT NULL,          -- copied at booking so later price changes don't alter it
  state          text NOT NULL DEFAULT 'requested',
  location       geography(Point, 4326) NOT NULL,
  address_text   text NOT NULL,
  ghana_post_gps text,
  landmark       text,
  description    text NOT NULL,
  start_code     char(4) NOT NULL,
  scheduled_for  timestamptz,
  matching_started_at timestamptz,
  approved_quote_version int,
  payment_method text NOT NULL DEFAULT 'momo' CHECK (payment_method IN ('momo','card','cash')),
  completed_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_client_idx ON jobs (client_id, created_at DESC);
CREATE INDEX jobs_artisan_idx ON jobs (artisan_id, created_at DESC);
CREATE INDEX jobs_state_idx ON jobs (state);

-- Append-only lifecycle log: evidence in disputes, and source of truth for offline sync.
CREATE TABLE job_events (
  id          bigserial PRIMARY KEY,
  job_id      uuid NOT NULL REFERENCES jobs(id),
  event       text NOT NULL,
  from_state  text NOT NULL,
  to_state    text NOT NULL,
  actor_id    uuid REFERENCES users(id),
  actor_role  text NOT NULL,
  at          timestamptz NOT NULL DEFAULT now(),
  client_ts   timestamptz,
  payload     jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX job_events_job_idx ON job_events (job_id, id);

CREATE TABLE job_offers (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id         uuid NOT NULL REFERENCES jobs(id),
  artisan_id     uuid NOT NULL REFERENCES artisan_profiles(user_id),
  rank           int NOT NULL,
  score          numeric NOT NULL,
  features       jsonb NOT NULL,           -- kept forever: training data for tuning matching
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','expired','withdrawn')),
  sent_at        timestamptz NOT NULL DEFAULT now(),
  expires_at     timestamptz NOT NULL,
  responded_at   timestamptz,
  UNIQUE (job_id, artisan_id)
);
CREATE INDEX job_offers_pending_idx ON job_offers (artisan_id) WHERE status = 'pending';

CREATE TABLE quotes (
  job_id      uuid NOT NULL REFERENCES jobs(id),
  version     int NOT NULL,
  labour      bigint NOT NULL,
  materials   bigint NOT NULL,
  within_band boolean NOT NULL,
  status      text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','approved','declined','superseded')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (job_id, version)
);

CREATE TABLE quote_items (
  id          bigserial PRIMARY KEY,
  job_id      uuid NOT NULL,
  version     int NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('labour','material')),
  description text NOT NULL,
  qty         int NOT NULL CHECK (qty > 0),
  unit_price  bigint NOT NULL CHECK (unit_price >= 0),
  FOREIGN KEY (job_id, version) REFERENCES quotes(job_id, version)
);

CREATE TABLE payments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id        uuid NOT NULL REFERENCES jobs(id),
  kind          text NOT NULL CHECK (kind IN ('callout','balance')),
  method        text NOT NULL CHECK (method IN ('momo','card','cash')),
  amount        bigint NOT NULL CHECK (amount >= 0),
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','failed','refunded')),
  provider      text NOT NULL,
  provider_ref  text,
  idempotency_key text NOT NULL UNIQUE,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Double-entry: every movement of money writes balanced rows (sum of amount per entry_id = 0).
CREATE TABLE ledger_entries (
  id        bigserial PRIMARY KEY,
  entry_id  uuid NOT NULL,
  job_id    uuid REFERENCES jobs(id),
  account   text NOT NULL,   -- 'artisan:<uuid>', 'platform:revenue', 'clearing:<provider>', 'artisan_debt:<uuid>'
  amount    bigint NOT NULL, -- positive = debit, negative = credit
  memo      text NOT NULL,
  at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ledger_entries_account_idx ON ledger_entries (account);

CREATE TABLE ratings (
  job_id     uuid NOT NULL REFERENCES jobs(id),
  rater_id   uuid NOT NULL REFERENCES users(id),
  ratee_id   uuid NOT NULL REFERENCES users(id),
  direction  text NOT NULL CHECK (direction IN ('client_to_artisan','artisan_to_client')),
  stars      int NOT NULL CHECK (stars BETWEEN 1 AND 5),
  tags       text[] NOT NULL DEFAULT '{}',
  comment    text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (job_id, direction)
);

CREATE TABLE disputes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id      uuid NOT NULL REFERENCES jobs(id),
  opened_by   uuid NOT NULL REFERENCES users(id),
  reason      text NOT NULL,
  resolution  text,
  refund_amount bigint,
  agent_id    uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
