-- Ochin Privacy-First Security & Temporary Session Schema
-- IMPORTANT: This schema intentionally contains NO conversation history,
-- NO message logs, NO media recordings, and NO public user profiles.

CREATE TABLE IF NOT EXISTS ephemeral_sessions (
  session_id TEXT PRIMARY KEY,
  device_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  country_code TEXT NOT NULL DEFAULT 'UN',
  mode TEXT NOT NULL CHECK (mode IN ('text', 'video')),
  region TEXT NOT NULL CHECK (region IN ('bangladesh', 'worldwide')),
  age_confirmed_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ephemeral_sessions_device ON ephemeral_sessions(device_hash);
CREATE INDEX IF NOT EXISTS idx_ephemeral_sessions_last_seen ON ephemeral_sessions(last_seen_at);

CREATE TABLE IF NOT EXISTS moderation_restrictions (
  id TEXT PRIMARY KEY,
  device_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  reason TEXT NOT NULL,
  language_detected TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('medium', 'high', 'severe')),
  evidence_excerpt TEXT NOT NULL,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'expired', 'appeal_approved', 'appeal_denied')),
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_restrictions_device_ends ON moderation_restrictions(device_hash, ends_at);
CREATE INDEX IF NOT EXISTS idx_restrictions_ip_ends ON moderation_restrictions(ip_hash, ends_at);

CREATE TABLE IF NOT EXISTS moderation_appeals (
  id TEXT PRIMARY KEY,
  restriction_id TEXT NOT NULL,
  device_hash TEXT NOT NULL,
  explanation TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'denied')),
  reviewer_notes TEXT,
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER,
  FOREIGN KEY (restriction_id) REFERENCES moderation_restrictions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_appeals_restriction ON moderation_appeals(restriction_id);

CREATE TABLE IF NOT EXISTS user_blocks (
  id TEXT PRIMARY KEY,
  blocker_hash TEXT NOT NULL,
  blocked_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  UNIQUE(blocker_hash, blocked_hash)
);

CREATE INDEX IF NOT EXISTS idx_blocks_pair ON user_blocks(blocker_hash, blocked_hash);

CREATE TABLE IF NOT EXISTS abuse_reports (
  id TEXT PRIMARY KEY,
  reporter_hash TEXT NOT NULL,
  reported_hash TEXT NOT NULL,
  room_id TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('harassment', 'hate_speech', 'nudity_sexual', 'underage_concern', 'spam_bot', 'threats', 'other')),
  details TEXT NOT NULL,
  corroborated INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reports_reported ON abuse_reports(reported_hash, created_at);

CREATE TABLE IF NOT EXISTS rate_limit_events (
  id TEXT PRIMARY KEY,
  actor_hash TEXT NOT NULL,
  event_type TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_actor ON rate_limit_events(actor_hash, event_type, created_at);

-- Future-ready subscription entitlement table (unused in v1; v1 is 100% free)
CREATE TABLE IF NOT EXISTS subscription_entitlements (
  id TEXT PRIMARY KEY,
  account_ref TEXT NOT NULL,
  plan_code TEXT NOT NULL DEFAULT 'free',
  payment_provider TEXT,
  payment_reference TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  starts_at INTEGER NOT NULL,
  expires_at INTEGER,
  created_at INTEGER NOT NULL
);
