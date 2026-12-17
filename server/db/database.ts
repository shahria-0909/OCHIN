import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export interface RestrictionRecord {
  id: string;
  device_hash: string;
  ip_hash: string;
  reason: string;
  language_detected: string;
  severity: 'medium' | 'high' | 'severe';
  evidence_excerpt: string;
  starts_at: number;
  ends_at: number;
  status: 'active' | 'expired' | 'appeal_approved' | 'appeal_denied';
  created_at: number;
}

export interface AppealRecord {
  id: string;
  restriction_id: string;
  device_hash: string;
  explanation: string;
  status: 'pending' | 'approved' | 'denied';
  reviewer_notes: string | null;
  created_at: number;
  reviewed_at: number | null;
}

const dbPath = path.resolve(process.env.SQLITE_PATH || './data/ochin.db');
const dataDir = path.dirname(dbPath);
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

export const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

const schemaPath = path.resolve('./server/db/schema.sql');
const schemaSql = fs.readFileSync(schemaPath, 'utf-8');
db.exec(schemaSql);

const runtimeSecret = process.env.OCHIN_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');

export function hashIdentifier(rawValue: string): string {
  return crypto.createHmac('sha256', runtimeSecret).update(rawValue).digest('hex');
}

export function getActiveRestriction(deviceHash: string, ipHash: string): RestrictionRecord | null {
  const now = Date.now();
  // Expire elapsed active restrictions automatically
  db.prepare(
    `UPDATE moderation_restrictions
     SET status = 'expired'
     WHERE status = 'active' AND ends_at <= ?`
  ).run(now);

  const row = db
    .prepare(
      `SELECT * FROM moderation_restrictions
       WHERE (device_hash = ? OR ip_hash = ?)
         AND status = 'active'
         AND ends_at > ?
       ORDER BY ends_at DESC
       LIMIT 1`
    )
    .get(deviceHash, ipHash, now) as RestrictionRecord | undefined;

  return row ?? null;
}

export function createRestriction(params: {
  deviceHash: string;
  ipHash: string;
  reason: string;
  languageDetected: string;
  severity: 'medium' | 'high' | 'severe';
  evidenceExcerpt: string;
  durationMs?: number;
}): RestrictionRecord {
  const now = Date.now();
  const duration = params.durationMs ?? 5 * 60 * 1000;
  const id = crypto.randomUUID();
  const endsAt = now + duration;

  db.prepare(
    `INSERT INTO moderation_restrictions
     (id, device_hash, ip_hash, reason, language_detected, severity, evidence_excerpt, starts_at, ends_at, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`
  ).run(
    id,
    params.deviceHash,
    params.ipHash,
    params.reason,
    params.languageDetected,
    params.severity,
    params.evidenceExcerpt.slice(0, 120),
    now,
    endsAt,
    now
  );

  return {
    id,
    device_hash: params.deviceHash,
    ip_hash: params.ipHash,
    reason: params.reason,
    language_detected: params.languageDetected,
    severity: params.severity,
    evidence_excerpt: params.evidenceExcerpt.slice(0, 120),
    starts_at: now,
    ends_at: endsAt,
    status: 'active',
    created_at: now,
  };
}

export function getRestrictionById(restrictionId: string): RestrictionRecord | null {
  const row = db
    .prepare(`SELECT * FROM moderation_restrictions WHERE id = ? LIMIT 1`)
    .get(restrictionId) as RestrictionRecord | undefined;
  return row ?? null;
}

export function getAppealForRestriction(restrictionId: string): AppealRecord | null {
  const row = db
    .prepare(`SELECT * FROM moderation_appeals WHERE restriction_id = ? ORDER BY created_at DESC LIMIT 1`)
    .get(restrictionId) as AppealRecord | undefined;
  return row ?? null;
}

export function recordAppeal(params: {
  restrictionId: string;
  deviceHash: string;
  explanation: string;
  approved: boolean;
  reviewerNotes: string;
}): AppealRecord {
  const now = Date.now();
  const id = crypto.randomUUID();
  const status = params.approved ? 'approved' : 'denied';

  db.prepare(
    `INSERT INTO moderation_appeals
     (id, restriction_id, device_hash, explanation, status, reviewer_notes, created_at, reviewed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.restrictionId,
    params.deviceHash,
    params.explanation.slice(0, 600),
    status,
    params.reviewerNotes,
    now,
    now
  );

  db.prepare(
    `UPDATE moderation_restrictions SET status = ? WHERE id = ?`
  ).run(params.approved ? 'appeal_approved' : 'appeal_denied', params.restrictionId);

  return {
    id,
    restriction_id: params.restrictionId,
    device_hash: params.deviceHash,
    explanation: params.explanation.slice(0, 600),
    status,
    reviewer_notes: params.reviewerNotes,
    created_at: now,
    reviewed_at: now,
  };
}

export function blockUserPair(blockerHash: string, blockedHash: string): void {
  const now = Date.now();
  const expiresAt = now + 7 * 24 * 60 * 60 * 1000; // 7-day block persistence without user profiles
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO user_blocks (id, blocker_hash, blocked_hash, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(blocker_hash, blocked_hash) DO UPDATE SET expires_at = excluded.expires_at`
  ).run(id, blockerHash, blockedHash, now, expiresAt);
}

export function isPairBlocked(hashA: string, hashB: string): boolean {
  const now = Date.now();
  const row = db
    .prepare(
      `SELECT 1 FROM user_blocks
       WHERE ((blocker_hash = ? AND blocked_hash = ?) OR (blocker_hash = ? AND blocked_hash = ?))
         AND expires_at > ?
       LIMIT 1`
    )
    .get(hashA, hashB, hashB, hashA, now);
  return Boolean(row);
}

export function createAbuseReport(params: {
  reporterHash: string;
  reportedHash: string;
  roomId: string;
  category: 'harassment' | 'hate_speech' | 'nudity_sexual' | 'underage_concern' | 'spam_bot' | 'threats' | 'other';
  details: string;
  corroborated?: boolean;
}): { id: string; recentDistinctReporters: number } {
  const now = Date.now();
  const id = crypto.randomUUID();

  // Prevent spam/duplicate report flooding from the same reporter for the same target within 15 minutes
  const existing = db
    .prepare(
      `SELECT 1 FROM abuse_reports
       WHERE reporter_hash = ? AND reported_hash = ? AND created_at > ?
       LIMIT 1`
    )
    .get(params.reporterHash, params.reportedHash, now - 15 * 60 * 1000);

  if (!existing) {
    db.prepare(
      `INSERT INTO abuse_reports (id, reporter_hash, reported_hash, room_id, category, details, corroborated, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      params.reporterHash,
      params.reportedHash,
      params.roomId,
      params.category,
      params.details.slice(0, 400),
      params.corroborated ? 1 : 0,
      now
    );
  }

  const countRow = db
    .prepare(
      `SELECT COUNT(DISTINCT reporter_hash) AS cnt FROM abuse_reports
       WHERE reported_hash = ? AND created_at > ?`
    )
    .get(params.reportedHash, now - 30 * 60 * 1000) as { cnt: number };

  return { id, recentDistinctReporters: countRow?.cnt ?? 0 };
}

export function checkAndRecordRateLimit(
  actorHash: string,
  eventType: string,
  maxEvents: number,
  windowMs: number
): boolean {
  const now = Date.now();
  const windowStart = now - windowMs;
  const countRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM rate_limit_events
       WHERE actor_hash = ? AND event_type = ? AND created_at > ?`
    )
    .get(actorHash, eventType, windowStart) as { cnt: number };

  if ((countRow?.cnt ?? 0) >= maxEvents) {
    return false;
  }

  db.prepare(
    `INSERT INTO rate_limit_events (id, actor_hash, event_type, created_at)
     VALUES (?, ?, ?, ?)`
  ).run(crypto.randomUUID(), actorHash, eventType, now);

  return true;
}

export function upsertEphemeralSession(params: {
  sessionId: string;
  deviceHash: string;
  ipHash: string;
  countryCode: string;
  mode: 'text' | 'video';
  region: 'bangladesh' | 'worldwide';
}): void {
  const now = Date.now();
  db.prepare(
    `INSERT INTO ephemeral_sessions (session_id, device_hash, ip_hash, country_code, mode, region, age_confirmed_at, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(session_id) DO UPDATE SET last_seen_at = excluded.last_seen_at`
  ).run(
    params.sessionId,
    params.deviceHash,
    params.ipHash,
    params.countryCode,
    params.mode,
    params.region,
    now,
    now,
    now
  );
}

export function deleteEphemeralSession(sessionId: string): void {
  db.prepare(`DELETE FROM ephemeral_sessions WHERE session_id = ?`).run(sessionId);
}

export function cleanupExpiredEphemeralData(): void {
  const now = Date.now();
  db.prepare(`DELETE FROM ephemeral_sessions WHERE last_seen_at < ?`).run(now - 30 * 60 * 1000);
  db.prepare(`DELETE FROM rate_limit_events WHERE created_at < ?`).run(now - 60 * 60 * 1000);
  db.prepare(`DELETE FROM user_blocks WHERE expires_at <= ?`).run(now);
  db.prepare(
    `UPDATE moderation_restrictions SET status = 'expired' WHERE status = 'active' AND ends_at <= ?`
  ).run(now);
}
