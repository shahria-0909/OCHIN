import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import {
  getActiveRestriction,
  getAppealForRestriction,
  getRestrictionById,
  hashIdentifier,
  recordAppeal,
} from '../db/database.js';
import { entitlementService } from '../services/entitlements.js';
import { detectGeoFromRequest, extractClientIp } from '../services/geo.js';
import { createInMemoryKvStore, handleRealtimeRequest } from '../services/httpRealtime.js';
import { resolveIceServers } from '../services/iceServers.js';
import { matchingEngine } from '../services/matcher.js';
import { evaluateModerationAppeal } from '../services/moderation.js';

const expressRealtimeStore = createInMemoryKvStore();

function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0 && part.slice(0, idx).trim() === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function createApiRouter() {
  const router = express.Router();

  router.get('/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      runtime: 'node-ws',
      onlineCount: matchingEngine.getOnlineCount(),
      timestamp: Date.now(),
    });
  });

  router.post('/session/bootstrap', async (req: Request, res: Response) => {
    const clientTz = typeof req.body?.timezone === 'string' ? req.body.timezone : undefined;
    let deviceToken = parseCookieValue(req.headers.cookie, 'ochin_device');

    if (!deviceToken) {
      deviceToken = crypto.randomUUID();
      const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
      res.cookie('ochin_device', deviceToken, {
        httpOnly: true,
        secure: isHttps,
        sameSite: isHttps ? 'none' : 'lax',
        partitioned: isHttps,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
    }

    const rawIp = extractClientIp(req);
    const ipHash = hashIdentifier(`ip:${rawIp}`);
    const deviceHash = hashIdentifier(`dev:${deviceToken}`);
    const geo = detectGeoFromRequest(req, clientTz);
    const activeRestriction = getActiveRestriction(deviceHash, ipHash);
    const entitlements = await entitlementService.getEntitlements();

    let existingAppeal = null;
    if (activeRestriction) {
      existingAppeal = getAppealForRestriction(activeRestriction.id);
    }

    res.json({
      runtime: 'node-ws',
      deviceToken,
      geo,
      onlineCount: matchingEngine.getOnlineCount(),
      entitlements,
      restriction: activeRestriction
        ? {
            id: activeRestriction.id,
            reason: activeRestriction.reason,
            languageDetected: activeRestriction.language_detected,
            endsAt: activeRestriction.ends_at,
            evidenceExcerpt: activeRestriction.evidence_excerpt,
            appeal: existingAppeal
              ? {
                  id: existingAppeal.id,
                  status: existingAppeal.status,
                  reviewerNotes: existingAppeal.reviewer_notes,
                }
              : null,
          }
        : null,
    });
  });

  router.get('/ice-servers', async (_req: Request, res: Response) => {
    const config = await resolveIceServers();
    res.json(config);
  });

  router.post('/moderation/appeal', async (req: Request, res: Response) => {
    const restrictionId = typeof req.body?.restrictionId === 'string' ? req.body.restrictionId.trim() : '';
    const explanation = typeof req.body?.explanation === 'string' ? req.body.explanation.trim() : '';
    const deviceToken =
      parseCookieValue(req.headers.cookie, 'ochin_device') ||
      (typeof req.body?.deviceToken === 'string' ? req.body.deviceToken : '');

    if (!restrictionId || !explanation || explanation.length < 10) {
      res.status(400).json({
        error: 'Please provide a clear explanation (at least 10 characters) for your moderation appeal.',
      });
      return;
    }

    const restriction = getRestrictionById(restrictionId);
    if (!restriction) {
      res.status(404).json({ error: 'Restriction record not found.' });
      return;
    }

    const rawIp = extractClientIp(req);
    const ipHash = hashIdentifier(`ip:${rawIp}`);
    const deviceHash = deviceToken ? hashIdentifier(`dev:${deviceToken}`) : restriction.device_hash;

    if (restriction.device_hash !== deviceHash && restriction.ip_hash !== ipHash) {
      res.status(403).json({ error: 'You are not authorized to appeal this restriction.' });
      return;
    }

    const priorAppeal = getAppealForRestriction(restrictionId);
    if (priorAppeal) {
      res.status(409).json({
        error: 'An appeal has already been submitted for this restriction.',
        appeal: {
          id: priorAppeal.id,
          status: priorAppeal.status,
          reviewerNotes: priorAppeal.reviewer_notes,
        },
      });
      return;
    }

    const decision = await evaluateModerationAppeal({
      evidenceExcerpt: restriction.evidence_excerpt,
      originalReason: restriction.reason,
      severity: restriction.severity,
      explanation,
    });

    const appeal = recordAppeal({
      restrictionId,
      deviceHash: restriction.device_hash,
      explanation,
      approved: decision.approved,
      reviewerNotes: decision.reviewerNotes,
    });

    res.json({
      appeal: {
        id: appeal.id,
        status: appeal.status,
        reviewerNotes: appeal.reviewer_notes,
      },
      restored: decision.approved,
    });
  });

  router.get('/entitlements', async (_req: Request, res: Response) => {
    const entitlements = await entitlementService.getEntitlements();
    res.json({ entitlements });
  });

  router.post('/rt/:action', async (req: Request, res: Response) => {
    const action = req.params.action;
    const tz = typeof req.body?.timezone === 'string' ? req.body.timezone : undefined;
    const geo = detectGeoFromRequest(req, tz);
    const result = await handleRealtimeRequest(`/${action}`, req.body || {}, expressRealtimeStore, geo);
    res.status(result.status).json(result.data);
  });

  return router;
}
