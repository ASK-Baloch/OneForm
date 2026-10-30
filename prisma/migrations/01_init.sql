-- ==========================================================
-- OneForm Phase 10.1 Repeatable Production Migration
-- Target Database: oneform_production (PostgreSQL 16)
-- Dedicated Container: oneform-postgres:5434
-- ==========================================================

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'AGENT',
  agent_id TEXT,
  team_id TEXT NOT NULL DEFAULT 'TEAM_MEDICARE_PRIMARY',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS compliance_checks (
  id TEXT PRIMARY KEY,
  screening_id TEXT UNIQUE NOT NULL,
  phone TEXT NOT NULL,
  phone_masked TEXT NOT NULL,
  dnc_status TEXT NOT NULL,
  litigator_status TEXT NOT NULL,
  risk_score INT NOT NULL,
  result TEXT NOT NULL,
  reason TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY,
  lead_id TEXT UNIQUE NOT NULL,
  idempotency_key TEXT UNIQUE NOT NULL,
  screening_id TEXT NOT NULL REFERENCES compliance_checks(screening_id),
  candidate_id TEXT,
  address_id TEXT,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  age INT,
  phone_masked TEXT NOT NULL,
  email TEXT,
  address TEXT,
  city TEXT,
  state TEXT,
  zip TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  team_id TEXT NOT NULL DEFAULT 'TEAM_MEDICARE_PRIMARY',
  campaign TEXT NOT NULL DEFAULT 'Medicare • DEMO',
  consent_attested BOOLEAN NOT NULL DEFAULT TRUE,
  verified_by_agent BOOLEAN NOT NULL DEFAULT FALSE,
  verification_status TEXT NOT NULL DEFAULT 'NOT_STARTED',
  verified_at TIMESTAMPTZ,
  is_mixed_source BOOLEAN NOT NULL DEFAULT FALSE,
  field_selections JSONB NOT NULL DEFAULT '[]'::jsonb,
  manual_corrections JSONB NOT NULL DEFAULT '{}'::jsonb,
  customer_payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS delivery_jobs (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  destination_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'QUEUED',
  receipt TEXT,
  attempts INT NOT NULL DEFAULT 0,
  mapped_payload JSONB,
  error_message TEXT,
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sub_dest UNIQUE (submission_id, destination_id)
);

CREATE TABLE IF NOT EXISTS qa_cases (
  id TEXT PRIMARY KEY,
  case_id TEXT UNIQUE NOT NULL,
  submission_id TEXT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'PENDING',
  reviewer TEXT,
  notes TEXT,
  provenance_breakdown JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS outbox_events (
  id TEXT PRIMARY KEY,
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_submissions_lead_id ON submissions(lead_id);
CREATE INDEX IF NOT EXISTS idx_submissions_idempotency ON submissions(idempotency_key);
CREATE INDEX IF NOT EXISTS idx_submissions_team ON submissions(team_id);
CREATE INDEX IF NOT EXISTS idx_delivery_jobs_status ON delivery_jobs(status);
CREATE INDEX IF NOT EXISTS idx_outbox_events_status ON outbox_events(status);

