import crypto from 'node:crypto';
import type { Server as HttpServer, IncomingMessage } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import {
  blockUserPair,
  checkAndRecordRateLimit,
  createAbuseReport,
  createRestriction,
  getActiveRestriction,
  hashIdentifier,
} from './db/database.js';
import { detectGeoFromRequest, extractClientIp } from './services/geo.js';
import { matchingEngine, type ChatMode, type RegionMode } from './services/matcher.js';
import { moderateMessage } from './services/moderation.js';

function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  }
  return out;
}

export function attachWebSocketServer(httpServer: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  const broadcastOnlineCount = () => {
    const payload = JSON.stringify({
      type: 'stats:online',
      onlineCount: matchingEngine.getOnlineCount(),
    });
    for (const client of matchingEngine.clients.values()) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(payload);
      }
    }
  };

  // Run fast 1.5s interval for responsive queue suggestions & heartbeat
  let pingCounter = 0;
  const interval = setInterval(() => {
    matchingEngine.checkQueueTimeouts();
    pingCounter++;
    if (pingCounter % 10 === 0) {
      for (const client of matchingEngine.clients.values()) {
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      }
    }
  }, 1500);

  wss.on('close', () => clearInterval(interval));

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const cookies = parseCookies(req.headers.cookie);
    const clientDeviceToken = cookies.ochin_device || url.searchParams.get('deviceId') || crypto.randomUUID();
    const tabId = url.searchParams.get('tabId') || crypto.randomUUID();
    const tzParam = url.searchParams.get('tz') || undefined;

    const rawIp = extractClientIp(req);
    const ipHash = hashIdentifier(`ip:${rawIp}`);
    const deviceHash = hashIdentifier(`dev:${clientDeviceToken}`);
    const geo = detectGeoFromRequest(req, tzParam);
    const socketId = crypto.randomUUID();

    matchingEngine.registerClient({
      socketId,
      tabId,
      ws,
      deviceHash,
      ipHash,
      geo,
      ageConfirmed: false,
      status: 'idle',
      mode: null,
      region: null,
      roomId: null,
      queueJoinedAt: null,
      worldwideSuggested: false,
      recentPeers: [],
      messageTimestamps: [],
      lastMessageText: '',
      duplicateCount: 0,
    });

    const activeRestriction = getActiveRestriction(deviceHash, ipHash);
    ws.send(
      JSON.stringify({
        type: 'connection:ready',
        socketId,
        onlineCount: matchingEngine.getOnlineCount(),
        geo,
        restriction: activeRestriction
          ? {
              id: activeRestriction.id,
              reason: activeRestriction.reason,
              languageDetected: activeRestriction.language_detected,
              endsAt: activeRestriction.ends_at,
              evidenceExcerpt: activeRestriction.evidence_excerpt,
            }
          : null,
      })
    );

    broadcastOnlineCount();

    ws.on('message', async (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString());
      } catch {
        return;
      }

      const client = matchingEngine.clients.get(socketId);
      if (!client) return;

      const type = typeof msg.type === 'string' ? msg.type : '';

      const restriction = getActiveRestriction(client.deviceHash, client.ipHash);
      if (
        restriction &&
        [
          'queue:join',
          'queue:switch_worldwide',
          'chat:message',
          'webrtc:offer',
          'webrtc:answer',
          'webrtc:ice-candidate',
        ].includes(type)
      ) {
        if (client.roomId) {
          matchingEngine.teardownRoom(client.roomId, 'moderation', socketId);
        }
        matchingEngine.removeFromQueue(socketId);
        ws.send(
          JSON.stringify({
            type: 'moderation:restricted',
            restriction: {
              id: restriction.id,
              reason: restriction.reason,
              languageDetected: restriction.language_detected,
              endsAt: restriction.ends_at,
              evidenceExcerpt: restriction.evidence_excerpt,
            },
          })
        );
        return;
      }

      switch (type) {
        case 'queue:join': {
          const mode = msg.mode === 'video' ? 'video' : msg.mode === 'text' ? 'text' : null;
          const region =
            msg.region === 'bangladesh' ? 'bangladesh' : msg.region === 'worldwide' ? 'worldwide' : null;
          const ageConfirmed = msg.ageConfirmed === true;

          if (!ageConfirmed) {
            ws.send(
              JSON.stringify({
                type: 'error',
                code: 'AGE_REQUIRED',
                message: 'You must confirm you are 18 years or older before starting a chat.',
              })
            );
            return;
          }

          if (!mode || !region) {
            ws.send(
              JSON.stringify({
                type: 'error',
                code: 'INVALID_OPTIONS',
                message: 'Please choose both a matching region and chat mode.',
              })
            );
            return;
          }

          if (!checkAndRecordRateLimit(client.deviceHash, 'queue_join', 30, 60_000)) {
            ws.send(
              JSON.stringify({
                type: 'error',
                code: 'RATE_LIMITED',
                message: 'You are starting searches too quickly. Please wait a few seconds.',
              })
            );
            return;
          }

          client.ageConfirmed = true;
          const result = matchingEngine.enqueueAndMatch(socketId, mode as ChatMode, region as RegionMode);
          if (result.error) {
            ws.send(JSON.stringify({ type: 'match:error', message: result.error }));
          } else if (!result.matched) {
            ws.send(JSON.stringify({ type: 'match:searching', mode, region }));
            if (result.suggestWorldwide) {
              ws.send(
                JSON.stringify({
                  type: 'match:suggest_worldwide',
                  worldwideWaitingCount: result.worldwideWaitingCount ?? 1,
                  message:
                    'No users are available in Bangladesh mode right now. Would you like to switch to Worldwide to connect with someone right away?',
                })
              );
            }
          }
          break;
        }

        case 'queue:switch_worldwide': {
          if (!client.ageConfirmed) return;
          const mode = client.mode || 'video';
          const result = matchingEngine.switchToWorldwide(socketId);
          if (result.error) {
            ws.send(JSON.stringify({ type: 'match:error', message: result.error }));
          } else if (!result.matched) {
            ws.send(JSON.stringify({ type: 'match:searching', mode, region: 'worldwide' }));
          }
          break;
        }

        case 'queue:leave': {
          matchingEngine.removeFromQueue(socketId);
          ws.send(JSON.stringify({ type: 'match:cancelled' }));
          break;
        }

        case 'session:next': {
          const mode = client.mode || (msg.mode === 'video' ? 'video' : 'text');
          const region = client.region || (msg.region === 'bangladesh' ? 'bangladesh' : 'worldwide');

          if (client.roomId) {
            matchingEngine.teardownRoom(client.roomId, 'partner_next', socketId);
          }
          matchingEngine.removeFromQueue(socketId);

          if (!client.ageConfirmed) {
            ws.send(JSON.stringify({ type: 'error', message: 'Age confirmation required.' }));
            return;
          }

          const result = matchingEngine.enqueueAndMatch(socketId, mode, region);
          if (result.error) {
            ws.send(JSON.stringify({ type: 'match:error', message: result.error }));
          } else if (!result.matched) {
            ws.send(JSON.stringify({ type: 'match:searching', mode, region }));
            if (result.suggestWorldwide) {
              ws.send(
                JSON.stringify({
                  type: 'match:suggest_worldwide',
                  worldwideWaitingCount: result.worldwideWaitingCount ?? 1,
                  message:
                    'No users are available in Bangladesh mode right now. Would you like to switch to Worldwide to connect with someone right away?',
                })
              );
            }
          }
          break;
        }

        case 'session:leave': {
          matchingEngine.removeFromQueue(socketId);
          if (client.roomId) {
            matchingEngine.teardownRoom(client.roomId, 'partner_left', socketId);
          }
          ws.send(JSON.stringify({ type: 'session:left' }));
          break;
        }

        case 'chat:typing': {
          const partner = matchingEngine.getPartner(socketId);
          if (partner && partner.ws.readyState === WebSocket.OPEN) {
            partner.ws.send(
              JSON.stringify({
                type: 'chat:typing',
                isTyping: Boolean(msg.isTyping),
              })
            );
          }
          break;
        }

        case 'chat:message': {
          const partner = matchingEngine.getPartner(socketId);
          if (!partner || !client.roomId) return;

          const text = typeof msg.text === 'string' ? msg.text.trim() : '';
          if (!text || text.length > 1000) return;

          const now = Date.now();
          client.messageTimestamps = client.messageTimestamps.filter((t) => now - t < 10_000);
          client.messageTimestamps.push(now);
          if (client.messageTimestamps.length > 12) {
            ws.send(
              JSON.stringify({
                type: 'chat:warning',
                message: 'Slow down — sending messages too rapidly triggers spam protection.',
              })
            );
            return;
          }

          if (text.toLowerCase() === client.lastMessageText.toLowerCase()) {
            client.duplicateCount += 1;
          } else {
            client.lastMessageText = text;
            client.duplicateCount = 0;
          }

          if (client.duplicateCount >= 4) {
            ws.send(
              JSON.stringify({
                type: 'chat:warning',
                message: 'Repeated identical messages are blocked by spam protection.',
              })
            );
            return;
          }

          const mod = await moderateMessage(text);
          if (mod.shouldPenalize) {
            const roomId = client.roomId;
            matchingEngine.teardownRoom(roomId, 'moderation', socketId);
            const newRestriction = createRestriction({
              deviceHash: client.deviceHash,
              ipHash: client.ipHash,
              reason: mod.reason,
              languageDetected: mod.language,
              severity: mod.severity === 'severe' ? 'severe' : mod.severity === 'high' ? 'high' : 'medium',
              evidenceExcerpt: text,
              durationMs: 5 * 60 * 1000,
            });

            ws.send(
              JSON.stringify({
                type: 'moderation:restricted',
                restriction: {
                  id: newRestriction.id,
                  reason: newRestriction.reason,
                  languageDetected: newRestriction.language_detected,
                  endsAt: newRestriction.ends_at,
                  evidenceExcerpt: newRestriction.evidence_excerpt,
                },
              })
            );
            return;
          }

          const messageId = crypto.randomUUID();
          const sentAt = Date.now();

          if (partner.ws.readyState === WebSocket.OPEN) {
            partner.ws.send(
              JSON.stringify({
                type: 'chat:message',
                id: messageId,
                sender: 'stranger',
                text,
                sentAt,
              })
            );
          }

          ws.send(
            JSON.stringify({
              type: 'chat:message',
              id: messageId,
              sender: 'you',
              text,
              sentAt,
            })
          );
          break;
        }

        case 'webrtc:ready':
        case 'webrtc:offer':
        case 'webrtc:answer':
        case 'webrtc:ice-candidate':
        case 'webrtc:ice-candidates': {
          const partner = matchingEngine.getPartner(socketId);
          if (!partner || partner.ws.readyState !== WebSocket.OPEN) return;
          partner.ws.send(
            JSON.stringify({
              type,
              payload: msg.payload,
            })
          );
          break;
        }

        case 'safety:block': {
          const partner = matchingEngine.getPartner(socketId);
          const roomId = client.roomId;
          if (partner && client.deviceHash !== partner.deviceHash) {
            blockUserPair(client.deviceHash, partner.deviceHash);
          }
          if (roomId) {
            matchingEngine.teardownRoom(roomId, 'safety_action', socketId);
          }
          ws.send(
            JSON.stringify({
              type: 'safety:blocked',
              message: 'User blocked and disconnected. You will not be matched with them again.',
            })
          );
          break;
        }

        case 'safety:report': {
          const partner = matchingEngine.getPartner(socketId);
          const roomId = client.roomId || 'none';
          const allowedCategories = [
            'harassment',
            'hate_speech',
            'nudity_sexual',
            'underage_concern',
            'spam_bot',
            'threats',
            'other',
          ] as const;
          const category = allowedCategories.includes(msg.category as (typeof allowedCategories)[number])
            ? (msg.category as (typeof allowedCategories)[number])
            : 'other';
          const details = typeof msg.details === 'string' ? msg.details.trim() : '';

          if (!checkAndRecordRateLimit(client.deviceHash, 'abuse_report', 8, 10 * 60_000)) {
            ws.send(
              JSON.stringify({
                type: 'error',
                message: 'Too many reports submitted recently. Please wait before reporting again.',
              })
            );
            return;
          }

          if (partner) {
            if (client.deviceHash !== partner.deviceHash) {
              blockUserPair(client.deviceHash, partner.deviceHash);
            }
            const reportRes = createAbuseReport({
              reporterHash: client.deviceHash,
              reportedHash: partner.deviceHash,
              roomId,
              category,
              details,
              corroborated: false,
            });

            if (reportRes.recentDistinctReporters >= 3) {
              const autoRestriction = createRestriction({
                deviceHash: partner.deviceHash,
                ipHash: partner.ipHash,
                reason: 'Multiple independent community safety reports received within a short window.',
                languageDetected: 'mixed',
                severity: 'high',
                evidenceExcerpt: `Category: ${category}`,
                durationMs: 5 * 60 * 1000,
              });
              if (partner.ws.readyState === WebSocket.OPEN) {
                partner.ws.send(
                  JSON.stringify({
                    type: 'moderation:restricted',
                    restriction: {
                      id: autoRestriction.id,
                      reason: autoRestriction.reason,
                      languageDetected: autoRestriction.language_detected,
                      endsAt: autoRestriction.ends_at,
                      evidenceExcerpt: autoRestriction.evidence_excerpt,
                    },
                  })
                );
              }
            }
          }

          if (roomId !== 'none') {
            matchingEngine.teardownRoom(roomId, 'safety_action', socketId);
          }

          ws.send(
            JSON.stringify({
              type: 'safety:reported',
              message: 'Report submitted and user disconnected. You will not be matched with them again.',
            })
          );
          break;
        }
      }
    });

    ws.on('close', () => {
      matchingEngine.handleDisconnect(socketId);
      broadcastOnlineCount();
    });
  });

  return wss;
}
