import crypto from 'node:crypto';
import { evaluateModerationAppeal, moderateMessage } from './moderation.js';

export type ChatMode = 'text' | 'video';
export type RegionMode = 'bangladesh' | 'worldwide';

export interface GeoInfo {
  countryCode: string;
  isBangladesh: boolean;
  source: 'proxy_header' | 'locale_hint' | 'unknown';
}

export interface KvStore {
  getWithMeta<T>(key: string): Promise<{ data: T | null; etag?: string }>;
  setJSON<T>(key: string, value: T, onlyIfMatch?: string): Promise<{ modified: boolean }>;
  delete(key: string): Promise<void>;
}

export function createInMemoryKvStore(): KvStore {
  const map = new Map<string, { json: string; etag: string }>();
  return {
    async getWithMeta<T>(key: string) {
      const entry = map.get(key);
      if (!entry) return { data: null, etag: undefined };
      return { data: JSON.parse(entry.json) as T, etag: entry.etag };
    },
    async setJSON<T>(key: string, value: T, onlyIfMatch?: string) {
      const current = map.get(key);
      if (onlyIfMatch !== undefined) {
        if (!current || current.etag !== onlyIfMatch) {
          return { modified: false };
        }
      }
      const nextEtag = crypto.randomUUID();
      map.set(key, { json: JSON.stringify(value), etag: nextEtag });
      return { modified: true };
    },
    async delete(key: string) {
      map.delete(key);
    },
  };
}

interface ClientSlot {
  clientId: string;
  deviceHash: string;
  lastSeen: number;
  status: 'idle' | 'searching' | 'matched';
  mode: ChatMode | null;
  region: RegionMode | null;
  roomId: string | null;
  partnerId: string | null;
  initiator: boolean;
  queueJoinedAt: number | null;
  worldwideSuggested: boolean;
  recentPeers: string[];
}

interface RealtimeIndex {
  clients: Record<string, ClientSlot>;
  blocks: Record<string, number>; // "hashA|hashB" -> expiresAt
  restrictions: Record<
    string,
    {
      id: string;
      deviceHash: string;
      reason: string;
      languageDetected: string;
      severity: 'medium' | 'high' | 'severe';
      evidenceExcerpt: string;
      endsAt: number;
      appeal?: { id: string; status: string; reviewerNotes: string };
    }
  >;
}

export interface OutboxEvent {
  seq: number;
  type: string;
  payload?: unknown;
  id?: string;
  sender?: 'stranger' | 'you';
  text?: string;
  sentAt?: number;
  isTyping?: boolean;
  reason?: string;
  message?: string;
  ts: number;
}

interface OutboxDoc {
  events: OutboxEvent[];
  lastSeq: number;
}

const PRESENCE_TTL_MS = 25_000;
const SEARCH_TIMEOUT_MS = 60_000;
const SUGGEST_WORLDWIDE_MS = 4_000;

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function emptyIndex(): RealtimeIndex {
  return { clients: {}, blocks: {}, restrictions: {} };
}

function pruneIndex(index: RealtimeIndex, now: number): void {
  for (const [cid, slot] of Object.entries(index.clients)) {
    if (now - slot.lastSeen > PRESENCE_TTL_MS) {
      // If partner was still matched with this expired slot, keep room info for partner's next poll to detect
      delete index.clients[cid];
    }
  }
  for (const [k, exp] of Object.entries(index.blocks)) {
    if (exp <= now) delete index.blocks[k];
  }
  for (const [k, r] of Object.entries(index.restrictions)) {
    if (r.endsAt <= now) delete index.restrictions[k];
  }
}

async function mutateIndex<T>(
  store: KvStore,
  mutator: (index: RealtimeIndex, now: number) => T
): Promise<{ index: RealtimeIndex; result: T }> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const { data, etag } = await store.getWithMeta<RealtimeIndex>('rt:index');
    const index = data ? { clients: { ...data.clients }, blocks: { ...data.blocks }, restrictions: { ...data.restrictions } } : emptyIndex();
    const now = Date.now();
    pruneIndex(index, now);
    const result = mutator(index, now);
    const write = await store.setJSON('rt:index', index, etag);
    if (write.modified) {
      return { index, result };
    }
    await new Promise((r) => setTimeout(r, 25 + Math.floor(Math.random() * 45)));
  }
  // Last-resort write without ETag if heavily contended
  const { data } = await store.getWithMeta<RealtimeIndex>('rt:index');
  const index = data ? { clients: { ...data.clients }, blocks: { ...data.blocks }, restrictions: { ...data.restrictions } } : emptyIndex();
  const now = Date.now();
  pruneIndex(index, now);
  const result = mutator(index, now);
  await store.setJSON('rt:index', index);
  return { index, result };
}

async function appendOutbox(
  store: KvStore,
  roomId: string,
  senderId: string,
  event: Omit<OutboxEvent, 'seq' | 'ts'>
): Promise<OutboxEvent> {
  const key = `rt:outbox:${roomId}:${senderId}`;
  for (let attempt = 0; attempt < 14; attempt++) {
    const { data, etag } = await store.getWithMeta<OutboxDoc>(key);
    const doc: OutboxDoc = data
      ? { events: [...(data.events || [])], lastSeq: data.lastSeq || 0 }
      : { events: [], lastSeq: 0 };
    const nextSeq = doc.lastSeq + 1;
    const fullEvent: OutboxEvent = {
      ...event,
      seq: nextSeq,
      ts: Date.now(),
    };
    doc.lastSeq = nextSeq;
    doc.events = [...doc.events.slice(-119), fullEvent];
    const write = await store.setJSON(key, doc, etag);
    if (write.modified) {
      return fullEvent;
    }
    await new Promise((r) => setTimeout(r, 15 + attempt * 10 + Math.floor(Math.random() * 35)));
  }

  const { data } = await store.getWithMeta<OutboxDoc>(key);
  const doc: OutboxDoc = data
    ? { events: [...(data.events || [])], lastSeq: data.lastSeq || 0 }
    : { events: [], lastSeq: 0 };
  const nextSeq = doc.lastSeq + 1;
  const fullEvent: OutboxEvent = {
    ...event,
    seq: nextSeq,
    ts: Date.now(),
  };
  doc.lastSeq = nextSeq;
  doc.events = [...doc.events.slice(-119), fullEvent];
  await store.setJSON(key, doc);
  return fullEvent;
}

async function readOutboxSince(
  store: KvStore,
  roomId: string,
  partnerId: string,
  cursor: number
): Promise<{ events: OutboxEvent[]; nextCursor: number }> {
  const key = `rt:outbox:${roomId}:${partnerId}`;
  const { data } = await store.getWithMeta<OutboxDoc>(key);
  if (!data || !Array.isArray(data.events)) {
    return { events: [], nextCursor: cursor };
  }
  const filtered = data.events.filter((e) => e.seq > cursor);
  const nextCursor = filtered.length > 0 ? filtered[filtered.length - 1].seq : Math.max(cursor, data.lastSeq);
  return { events: filtered, nextCursor };
}

function tryMatchInIndex(
  index: RealtimeIndex,
  client: ClientSlot,
  now: number
): { matched: boolean; partner?: ClientSlot } {
  if (client.status !== 'searching' || !client.mode || !client.region) {
    return { matched: false };
  }

  let bestCandidate: ClientSlot | null = null;
  let bestScore = -1;

  for (const cand of Object.values(index.clients)) {
    if (cand.clientId === client.clientId) continue;
    if (cand.status !== 'searching') continue;
    if (cand.mode !== client.mode || cand.region !== client.region) continue;
    if (now - cand.lastSeen > PRESENCE_TTL_MS) continue;
    if (client.deviceHash !== cand.deviceHash && index.blocks[pairKey(client.deviceHash, cand.deviceHash)]) {
      continue;
    }

    let score = 10;
    if (client.recentPeers.includes(cand.clientId) || cand.recentPeers.includes(client.clientId)) {
      score -= 5;
    }
    if (score > bestScore) {
      bestScore = score;
      bestCandidate = cand;
    }
  }

  if (!bestCandidate) {
    return { matched: false };
  }

  const roomId = crypto.randomUUID();

  bestCandidate.status = 'matched';
  bestCandidate.roomId = roomId;
  bestCandidate.partnerId = client.clientId;
  bestCandidate.initiator = true;
  bestCandidate.queueJoinedAt = null;
  bestCandidate.worldwideSuggested = false;
  bestCandidate.recentPeers = [client.clientId, ...bestCandidate.recentPeers].slice(0, 5);

  client.status = 'matched';
  client.roomId = roomId;
  client.partnerId = bestCandidate.clientId;
  client.initiator = false;
  client.queueJoinedAt = null;
  client.worldwideSuggested = false;
  client.recentPeers = [bestCandidate.clientId, ...client.recentPeers].slice(0, 5);

  return { matched: true, partner: bestCandidate };
}

function countWorldwideWaiting(index: RealtimeIndex, client: ClientSlot, mode: ChatMode, now: number): number {
  let count = 0;
  for (const cand of Object.values(index.clients)) {
    if (
      cand.clientId !== client.clientId &&
      cand.status === 'searching' &&
      cand.mode === mode &&
      cand.region === 'worldwide' &&
      now - cand.lastSeen <= PRESENCE_TTL_MS
    ) {
      count++;
    }
  }
  return count;
}

export function hashSimple(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, 32);
}

export async function handleRealtimeRequest(
  routePath: string,
  body: Record<string, unknown>,
  store: KvStore,
  geo: GeoInfo
): Promise<{ status: number; data: Record<string, unknown> }> {
  const clientId = typeof body.clientId === 'string' && body.clientId.trim() ? body.clientId.trim() : '';
  const deviceToken =
    typeof body.deviceToken === 'string' && body.deviceToken.trim() ? body.deviceToken.trim() : clientId;
  const deviceHash = hashSimple(`dev:${deviceToken || 'anon'}`);

  if (!clientId) {
    return { status: 400, data: { error: 'Missing clientId' } };
  }

  switch (routePath) {
    case '/heartbeat': {
      const { index, result } = await mutateIndex(store, (idx, now) => {
        const existing = idx.clients[clientId];
        if (existing) {
          existing.lastSeen = now;
          existing.deviceHash = deviceHash;
        } else {
          idx.clients[clientId] = {
            clientId,
            deviceHash,
            lastSeen: now,
            status: 'idle',
            mode: null,
            region: null,
            roomId: null,
            partnerId: null,
            initiator: false,
            queueJoinedAt: null,
            worldwideSuggested: false,
            recentPeers: [],
          };
        }
        const restriction = idx.restrictions[deviceHash] || null;
        return {
          onlineCount: Object.keys(idx.clients).length,
          restriction,
        };
      });

      return {
        status: 200,
        data: {
          ok: true,
          onlineCount: Math.max(1, Object.keys(index.clients).length),
          geo,
          restriction: result.restriction,
        },
      };
    }

    case '/join': {
      const mode: ChatMode = body.mode === 'text' ? 'text' : 'video';
      const region: RegionMode = body.region === 'worldwide' ? 'worldwide' : 'bangladesh';
      const ageConfirmed = body.ageConfirmed === true;

      if (!ageConfirmed) {
        return {
          status: 400,
          data: { error: 'You must confirm you are 18 years or older before starting a chat.' },
        };
      }

      const { index, result } = await mutateIndex(store, (idx, now) => {
        const restriction = idx.restrictions[deviceHash];
        if (restriction) {
          return { restricted: restriction };
        }

        const prev = idx.clients[clientId];
        const slot: ClientSlot = {
          clientId,
          deviceHash,
          lastSeen: now,
          status: 'searching',
          mode,
          region,
          roomId: null,
          partnerId: null,
          initiator: false,
          queueJoinedAt: now,
          worldwideSuggested: false,
          recentPeers: prev?.recentPeers || [],
        };
        idx.clients[clientId] = slot;

        const matchRes = tryMatchInIndex(idx, slot, now);
        if (matchRes.matched) {
          return {
            matched: true,
            roomId: slot.roomId,
            initiator: slot.initiator,
            partnerId: slot.partnerId,
            mode,
            region,
          };
        }

        let suggestWorldwide = false;
        let worldwideWaitingCount = 0;
        if (region === 'bangladesh') {
          worldwideWaitingCount = countWorldwideWaiting(idx, slot, mode, now);
          if (worldwideWaitingCount > 0) {
            slot.worldwideSuggested = true;
            suggestWorldwide = true;
          }
        }

        return {
          matched: false,
          suggestWorldwide,
          worldwideWaitingCount,
          mode,
          region,
        };
      });

      if ('restricted' in result && result.restricted) {
        return {
          status: 200,
          data: { restricted: result.restricted, onlineCount: Object.keys(index.clients).length },
        };
      }

      return {
        status: 200,
        data: {
          ...result,
          onlineCount: Math.max(1, Object.keys(index.clients).length),
        },
      };
    }

    case '/switch-worldwide': {
      const { index, result } = await mutateIndex(store, (idx, now) => {
        const slot = idx.clients[clientId];
        if (!slot) {
          return { error: 'Session not found.' };
        }
        const mode: ChatMode = slot.mode || 'video';
        slot.region = 'worldwide';
        slot.status = 'searching';
        slot.lastSeen = now;
        slot.queueJoinedAt = now;
        slot.worldwideSuggested = false;

        const matchRes = tryMatchInIndex(idx, slot, now);
        if (matchRes.matched) {
          return {
            matched: true,
            roomId: slot.roomId,
            initiator: slot.initiator,
            partnerId: slot.partnerId,
            mode,
            region: 'worldwide' as RegionMode,
          };
        }
        return {
          matched: false,
          mode,
          region: 'worldwide' as RegionMode,
        };
      });

      return {
        status: 200,
        data: {
          ...result,
          onlineCount: Math.max(1, Object.keys(index.clients).length),
        },
      };
    }

    case '/poll': {
      const cursor = typeof body.cursor === 'number' ? body.cursor : 0;

      const { index, result } = await mutateIndex(store, (idx, now) => {
        let slot = idx.clients[clientId];
        if (!slot) {
          slot = {
            clientId,
            deviceHash,
            lastSeen: now,
            status: 'idle',
            mode: null,
            region: null,
            roomId: null,
            partnerId: null,
            initiator: false,
            queueJoinedAt: null,
            worldwideSuggested: false,
            recentPeers: [],
          };
          idx.clients[clientId] = slot;
        } else {
          slot.lastSeen = now;
        }

        const restriction = idx.restrictions[deviceHash] || null;
        if (restriction) {
          slot.status = 'idle';
          slot.roomId = null;
          slot.partnerId = null;
          return { restriction };
        }

        if (slot.status === 'searching') {
          const matchRes = tryMatchInIndex(idx, slot, now);
          if (matchRes.matched) {
            return {
              status: 'matched',
              roomId: slot.roomId,
              initiator: slot.initiator,
              partnerId: slot.partnerId,
              mode: slot.mode,
              region: slot.region,
            };
          }

          const waitedMs = slot.queueJoinedAt ? now - slot.queueJoinedAt : 0;
          if (waitedMs >= SEARCH_TIMEOUT_MS) {
            slot.status = 'idle';
            slot.queueJoinedAt = null;
            slot.worldwideSuggested = false;
            return {
              status: 'timeout',
              message:
                'No stranger is available in this mode right now. You can retry or switch between Bangladesh and Worldwide modes.',
            };
          }

          let suggestWorldwide = false;
          let worldwideWaitingCount = 0;
          if (slot.region === 'bangladesh' && !slot.worldwideSuggested && waitedMs >= SUGGEST_WORLDWIDE_MS) {
            slot.worldwideSuggested = true;
            suggestWorldwide = true;
            worldwideWaitingCount = countWorldwideWaiting(idx, slot, slot.mode || 'video', now);
          }

          return {
            status: 'searching',
            mode: slot.mode,
            region: slot.region,
            waitedMs,
            suggestWorldwide,
            worldwideWaitingCount,
          };
        }

        if (slot.status === 'matched' && slot.roomId && slot.partnerId) {
          const partner = idx.clients[slot.partnerId];
          if (!partner || partner.roomId !== slot.roomId) {
            const oldRoom = slot.roomId;
            const oldPartner = slot.partnerId;
            slot.status = 'idle';
            slot.roomId = null;
            slot.partnerId = null;
            return {
              status: 'matched_read_end',
              oldRoom,
              oldPartner,
            };
          }
          return {
            status: 'matched',
            roomId: slot.roomId,
            initiator: slot.initiator,
            partnerId: slot.partnerId,
            mode: slot.mode,
            region: slot.region,
          };
        }

        return { status: 'idle' };
      });

      const onlineCount = Math.max(1, Object.keys(index.clients).length);

      if ('restriction' in result && result.restriction) {
        return { status: 200, data: { restriction: result.restriction, onlineCount } };
      }

      if (result.status === 'matched' && result.roomId && result.partnerId) {
        const outbox = await readOutboxSince(store, result.roomId, result.partnerId, cursor);
        const endEvent = outbox.events.find((e) => e.type === 'session:ended');
        if (endEvent) {
          await mutateIndex(store, (idx) => {
            const slot = idx.clients[clientId];
            if (slot && slot.roomId === result.roomId) {
              slot.status = 'idle';
              slot.roomId = null;
              slot.partnerId = null;
            }
          });
          return {
            status: 200,
            data: {
              onlineCount,
              status: 'ended',
              reason: endEvent.reason || 'partner_left',
              message: endEvent.message || 'Stranger has disconnected from the conversation.',
              events: outbox.events.filter((e) => e.type !== 'session:ended'),
              nextCursor: outbox.nextCursor,
            },
          };
        }
        return {
          status: 200,
          data: {
            onlineCount,
            status: 'matched',
            roomId: result.roomId,
            initiator: result.initiator,
            mode: result.mode,
            region: result.region,
            events: outbox.events,
            nextCursor: outbox.nextCursor,
          },
        };
      }

      if (result.status === 'matched_read_end' && result.oldRoom && result.oldPartner) {
        const outbox = await readOutboxSince(store, result.oldRoom, result.oldPartner, cursor);
        const endEvent = outbox.events.find((e) => e.type === 'session:ended');
        return {
          status: 200,
          data: {
            onlineCount,
            status: 'ended',
            reason: endEvent?.reason || 'partner_disconnected',
            message: endEvent?.message || 'Stranger has disconnected from the conversation.',
            events: outbox.events.filter((e) => e.type !== 'session:ended'),
            nextCursor: outbox.nextCursor,
          },
        };
      }

      return {
        status: 200,
        data: {
          onlineCount,
          ...result,
          events: [],
          nextCursor: cursor,
        },
      };
    }

    case '/signal': {
      const roomId = typeof body.roomId === 'string' ? body.roomId : '';
      const type = typeof body.type === 'string' ? body.type : '';
      if (
        !roomId ||
        ![
          'webrtc:ready',
          'webrtc:offer',
          'webrtc:answer',
          'webrtc:ice-candidate',
          'webrtc:ice-candidates',
          'chat:typing',
        ].includes(type)
      ) {
        return { status: 400, data: { error: 'Invalid signal' } };
      }
      await appendOutbox(store, roomId, clientId, {
        type,
        payload: body.payload,
        isTyping: typeof body.isTyping === 'boolean' ? body.isTyping : undefined,
      });
      return { status: 200, data: { ok: true } };
    }

    case '/message': {
      const roomId = typeof body.roomId === 'string' ? body.roomId : '';
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!roomId || !text || text.length > 1000) {
        return { status: 400, data: { error: 'Invalid message' } };
      }

      const mod = await moderateMessage(text);
      if (mod.shouldPenalize) {
        const restrictionId = crypto.randomUUID();
        const endsAt = Date.now() + 5 * 60 * 1000;
        const restriction = {
          id: restrictionId,
          deviceHash,
          reason: mod.reason,
          languageDetected: mod.language,
          severity: (mod.severity === 'severe' ? 'severe' : mod.severity === 'high' ? 'high' : 'medium') as
            | 'medium'
            | 'high'
            | 'severe',
          evidenceExcerpt: text.slice(0, 140),
          endsAt,
        };
        await appendOutbox(store, roomId, clientId, {
          type: 'session:ended',
          reason: 'moderation',
          message: 'This conversation was closed by Ochinn Safety Moderation.',
        });
        await mutateIndex(store, (idx) => {
          idx.restrictions[deviceHash] = restriction;
          const slot = idx.clients[clientId];
          if (slot) {
            slot.status = 'idle';
            slot.roomId = null;
            slot.partnerId = null;
          }
        });
        return { status: 200, data: { restricted: restriction } };
      }

      const messageId = crypto.randomUUID();
      const sentAt = Date.now();
      await appendOutbox(store, roomId, clientId, {
        type: 'chat:message',
        id: messageId,
        sender: 'stranger',
        text,
        sentAt,
      });

      return {
        status: 200,
        data: {
          ok: true,
          message: {
            id: messageId,
            sender: 'you',
            text,
            sentAt,
          },
        },
      };
    }

    case '/next': {
      const mode: ChatMode = body.mode === 'text' ? 'text' : 'video';
      const region: RegionMode = body.region === 'worldwide' ? 'worldwide' : 'bangladesh';
      const roomId = typeof body.roomId === 'string' ? body.roomId : '';
      if (roomId) {
        await appendOutbox(store, roomId, clientId, {
          type: 'session:ended',
          reason: 'partner_next',
          message: 'Stranger has disconnected from the conversation.',
        });
      }

      const { index, result } = await mutateIndex(store, (idx, now) => {
        const prev = idx.clients[clientId];
        const slot: ClientSlot = {
          clientId,
          deviceHash,
          lastSeen: now,
          status: 'searching',
          mode,
          region,
          roomId: null,
          partnerId: null,
          initiator: false,
          queueJoinedAt: now,
          worldwideSuggested: false,
          recentPeers: prev?.recentPeers || [],
        };
        idx.clients[clientId] = slot;
        const matchRes = tryMatchInIndex(idx, slot, now);
        if (matchRes.matched) {
          return {
            matched: true,
            roomId: slot.roomId,
            initiator: slot.initiator,
            mode,
            region,
          };
        }
        let suggestWorldwide = false;
        let worldwideWaitingCount = 0;
        if (region === 'bangladesh') {
          worldwideWaitingCount = countWorldwideWaiting(idx, slot, mode, now);
          if (worldwideWaitingCount > 0) {
            slot.worldwideSuggested = true;
            suggestWorldwide = true;
          }
        }
        return { matched: false, suggestWorldwide, worldwideWaitingCount, mode, region };
      });

      return {
        status: 200,
        data: { ...result, onlineCount: Math.max(1, Object.keys(index.clients).length) },
      };
    }

    case '/leave': {
      const roomId = typeof body.roomId === 'string' ? body.roomId : '';
      if (roomId) {
        await appendOutbox(store, roomId, clientId, {
          type: 'session:ended',
          reason: 'partner_left',
          message: 'Stranger has disconnected from the conversation.',
        });
      }
      await mutateIndex(store, (idx, now) => {
        const slot = idx.clients[clientId];
        if (slot) {
          slot.lastSeen = now;
          slot.status = 'idle';
          slot.roomId = null;
          slot.partnerId = null;
          slot.queueJoinedAt = null;
          slot.worldwideSuggested = false;
        }
      });
      return { status: 200, data: { ok: true } };
    }

    case '/safety': {
      const action = body.action === 'report' ? 'report' : 'block';
      const roomId = typeof body.roomId === 'string' ? body.roomId : '';
      if (roomId) {
        await appendOutbox(store, roomId, clientId, {
          type: 'session:ended',
          reason: 'safety_action',
          message: 'Conversation ended.',
        });
      }
      await mutateIndex(store, (idx, now) => {
        const slot = idx.clients[clientId];
        if (slot?.partnerId) {
          const partner = idx.clients[slot.partnerId];
          if (partner && partner.deviceHash !== deviceHash) {
            idx.blocks[pairKey(deviceHash, partner.deviceHash)] = now + 24 * 60 * 60 * 1000;
          }
        }
        if (slot) {
          slot.status = 'idle';
          slot.roomId = null;
          slot.partnerId = null;
        }
      });
      return {
        status: 200,
        data: {
          ok: true,
          message:
            action === 'report'
              ? 'Report submitted and user disconnected. You will not be matched with them again.'
              : 'User blocked and disconnected. You will not be matched with them again.',
        },
      };
    }

    case '/appeal': {
      const restrictionId = typeof body.restrictionId === 'string' ? body.restrictionId.trim() : '';
      const explanation = typeof body.explanation === 'string' ? body.explanation.trim() : '';
      if (!restrictionId || explanation.length < 10) {
        return {
          status: 400,
          data: { error: 'Please provide a clear explanation (at least 10 characters) for your moderation appeal.' },
        };
      }
      const { data: idx } = await store.getWithMeta<RealtimeIndex>('rt:index');
      const restriction = idx?.restrictions?.[deviceHash];
      if (!restriction || restriction.id !== restrictionId) {
        return { status: 404, data: { error: 'Restriction record not found.' } };
      }
      const decision = await evaluateModerationAppeal({
        evidenceExcerpt: restriction.evidenceExcerpt,
        originalReason: restriction.reason,
        severity: restriction.severity,
        explanation,
      });
      const appeal = {
        id: crypto.randomUUID(),
        status: decision.approved ? 'approved' : 'denied',
        reviewerNotes: decision.reviewerNotes,
      };
      await mutateIndex(store, (cur) => {
        if (decision.approved) {
          delete cur.restrictions[deviceHash];
        } else if (cur.restrictions[deviceHash]) {
          cur.restrictions[deviceHash].appeal = appeal;
        }
      });
      return { status: 200, data: { appeal, restored: decision.approved } };
    }

    default:
      return { status: 404, data: { error: 'Unknown realtime route' } };
  }
}
