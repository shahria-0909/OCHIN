import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import { isPairBlocked, upsertEphemeralSession, deleteEphemeralSession } from '../db/database.js';
import type { GeoDetectionResult } from './geo.js';

export type ChatMode = 'text' | 'video';
export type RegionMode = 'bangladesh' | 'worldwide';

export interface ConnectedClient {
  socketId: string;
  ws: WebSocket;
  deviceHash: string;
  ipHash: string;
  geo: GeoDetectionResult;
  ageConfirmed: boolean;
  status: 'idle' | 'searching' | 'matched';
  mode: ChatMode | null;
  region: RegionMode | null;
  roomId: string | null;
  queueJoinedAt: number | null;
  worldwideSuggested: boolean;
  recentPeers: string[];
  messageTimestamps: number[];
  lastMessageText: string;
  duplicateCount: number;
}

export interface ActiveRoom {
  roomId: string;
  mode: ChatMode;
  region: RegionMode;
  initiatorSocketId: string;
  peerA: string; // socketId
  peerB: string; // socketId
  createdAt: number;
}

export class MatchingEngine {
  public clients = new Map<string, ConnectedClient>();
  public rooms = new Map<string, ActiveRoom>();
  private queues: Record<string, string[]> = {
    'text:bangladesh': [],
    'text:worldwide': [],
    'video:bangladesh': [],
    'video:worldwide': [],
  };

  public getOnlineCount(): number {
    return this.clients.size;
  }

  public getQueueKey(mode: ChatMode, region: RegionMode): string {
    return `${mode}:${region}`;
  }

  public registerClient(client: ConnectedClient): void {
    this.clients.set(client.socketId, client);
  }

  public hasOtherActiveSession(deviceHash: string, currentSocketId: string): boolean {
    for (const [id, c] of this.clients.entries()) {
      if (id !== currentSocketId && c.deviceHash === deviceHash && c.status !== 'idle') {
        return true;
      }
    }
    return false;
  }

  public removeFromQueue(socketId: string): void {
    for (const key of Object.keys(this.queues)) {
      this.queues[key] = this.queues[key].filter((id) => id !== socketId);
    }
    const client = this.clients.get(socketId);
    if (client && client.status === 'searching') {
      client.status = 'idle';
      client.queueJoinedAt = null;
      client.worldwideSuggested = false;
    }
  }

  public teardownRoom(
    roomId: string,
    reason: 'partner_left' | 'partner_next' | 'partner_disconnected' | 'moderation' | 'safety_action',
    actingSocketId?: string
  ): void {
    const room = this.rooms.get(roomId);
    if (!room) return;
    this.rooms.delete(roomId);

    const participants = [room.peerA, room.peerB];
    for (const sid of participants) {
      const c = this.clients.get(sid);
      if (!c) continue;
      c.roomId = null;
      c.status = 'idle';
      deleteEphemeralSession(sid);

      if (sid !== actingSocketId && c.ws.readyState === c.ws.OPEN) {
        c.ws.send(
          JSON.stringify({
            type: 'session:ended',
            reason,
            message:
              reason === 'moderation'
                ? 'This conversation was closed by Ochinn Safety Moderation.'
                : reason === 'safety_action'
                  ? 'Conversation ended.'
                  : 'Stranger has disconnected from the conversation.',
          })
        );
      }
    }
  }

  private countEligibleInQueue(client: ConnectedClient, mode: ChatMode, region: RegionMode): number {
    const queue = this.queues[this.getQueueKey(mode, region)] || [];
    let count = 0;
    for (const cid of queue) {
      const cand = this.clients.get(cid);
      if (
        cand &&
        cand.ws.readyState === cand.ws.OPEN &&
        cand.status === 'searching' &&
        cand.socketId !== client.socketId &&
        cand.deviceHash !== client.deviceHash &&
        !isPairBlocked(client.deviceHash, cand.deviceHash)
      ) {
        count++;
      }
    }
    return count;
  }

  public enqueueAndMatch(
    socketId: string,
    mode: ChatMode,
    region: RegionMode
  ): { matched: boolean; error?: string; suggestWorldwide?: boolean; worldwideWaitingCount?: number } {
    const client = this.clients.get(socketId);
    if (!client) return { matched: false, error: 'Session not found.' };

    // Prevent duplicate simultaneous sessions from the same browser device
    if (this.hasOtherActiveSession(client.deviceHash, socketId)) {
      return {
        matched: false,
        error: 'You already have an active Ochinn chat in another tab. Please finish or close it first.',
      };
    }

    // Region verification for Bangladeshi mode
    if (region === 'bangladesh' && client.geo.source === 'proxy_header' && !client.geo.isBangladesh) {
      return {
        matched: false,
        error:
          'Bangladesh mode is strictly for users located in Bangladesh. Please select Worldwide mode instead.',
      };
    }

    // Clean up any prior room or queue position
    if (client.roomId) {
      this.teardownRoom(client.roomId, 'partner_next', socketId);
    }
    this.removeFromQueue(socketId);

    client.mode = mode;
    client.region = region;
    client.status = 'searching';
    client.queueJoinedAt = Date.now();
    client.worldwideSuggested = false;

    const queueKey = this.getQueueKey(mode, region);
    const queue = this.queues[queueKey];

    // Search for the best eligible candidate:
    // 1. Not self (socketId or same deviceHash)
    // 2. Not blocked in either direction
    // 3. In worldwide mode, slightly prefer candidates from a different country when available
    // 4. Prefer candidates not in recentPeers
    let bestIndex = -1;
    let bestScore = -1;

    for (let i = 0; i < queue.length; i++) {
      const candidateId = queue[i];
      const candidate = this.clients.get(candidateId);
      if (!candidate || candidate.ws.readyState !== candidate.ws.OPEN || candidate.status !== 'searching') {
        continue;
      }
      if (candidate.socketId === client.socketId || candidate.deviceHash === client.deviceHash) {
        continue;
      }
      if (isPairBlocked(client.deviceHash, candidate.deviceHash)) {
        continue;
      }

      let score = 10;
      if (client.recentPeers.includes(candidate.deviceHash) || candidate.recentPeers.includes(client.deviceHash)) {
        score -= 5;
      }
      if (
        region === 'worldwide' &&
        client.geo.countryCode !== 'UN' &&
        candidate.geo.countryCode !== 'UN' &&
        client.geo.countryCode !== candidate.geo.countryCode
      ) {
        score += 3;
      }

      if (score > bestScore) {
        bestScore = score;
        bestIndex = i;
      }
    }

    if (bestIndex !== -1) {
      const partnerId = queue.splice(bestIndex, 1)[0];
      const partner = this.clients.get(partnerId);
      if (!partner) {
        queue.push(socketId);
        return { matched: false };
      }

      const roomId = crypto.randomUUID();
      const room: ActiveRoom = {
        roomId,
        mode,
        region,
        initiatorSocketId: partner.socketId,
        peerA: partner.socketId,
        peerB: client.socketId,
        createdAt: Date.now(),
      };
      this.rooms.set(roomId, room);

      partner.status = 'matched';
      partner.roomId = roomId;
      partner.queueJoinedAt = null;
      partner.worldwideSuggested = false;
      partner.recentPeers = [client.deviceHash, ...partner.recentPeers].slice(0, 5);

      client.status = 'matched';
      client.roomId = roomId;
      client.queueJoinedAt = null;
      client.worldwideSuggested = false;
      client.recentPeers = [partner.deviceHash, ...client.recentPeers].slice(0, 5);

      upsertEphemeralSession({
        sessionId: partner.socketId,
        deviceHash: partner.deviceHash,
        ipHash: partner.ipHash,
        countryCode: partner.geo.countryCode,
        mode,
        region,
      });
      upsertEphemeralSession({
        sessionId: client.socketId,
        deviceHash: client.deviceHash,
        ipHash: client.ipHash,
        countryCode: client.geo.countryCode,
        mode,
        region,
      });

      const sendMatched = (target: ConnectedClient, isInitiator: boolean) => {
        if (target.ws.readyState === target.ws.OPEN) {
          target.ws.send(
            JSON.stringify({
              type: 'match:found',
              roomId,
              mode,
              region,
              initiator: isInitiator,
              matchedAt: room.createdAt,
            })
          );
        }
      };

      sendMatched(partner, true);
      sendMatched(client, false);
      return { matched: true };
    }

    // No match yet: place in server queue
    queue.push(socketId);

    // If user searched Bangladeshi mode, check if Worldwide has waiting peers right now
    // so we can promptly ask if they'd like to switch when nobody is in Bangladesh queue.
    if (region === 'bangladesh') {
      const worldwideWaitingCount = this.countEligibleInQueue(client, mode, 'worldwide');
      if (worldwideWaitingCount > 0) {
        client.worldwideSuggested = true;
        return {
          matched: false,
          suggestWorldwide: true,
          worldwideWaitingCount,
        };
      }
    }

    return { matched: false };
  }

  public switchToWorldwide(socketId: string): { matched: boolean; error?: string } {
    const client = this.clients.get(socketId);
    if (!client) return { matched: false, error: 'Session not found.' };
    const mode = client.mode || 'video';
    return this.enqueueAndMatch(socketId, mode, 'worldwide');
  }

  public getPartner(socketId: string): ConnectedClient | null {
    const client = this.clients.get(socketId);
    if (!client || !client.roomId) return null;
    const room = this.rooms.get(client.roomId);
    if (!room) return null;
    const partnerId = room.peerA === socketId ? room.peerB : room.peerA;
    return this.clients.get(partnerId) ?? null;
  }

  public checkQueueTimeouts(): void {
    const now = Date.now();
    for (const queueKey of Object.keys(this.queues)) {
      const surviving: string[] = [];
      for (const sid of this.queues[queueKey]) {
        const client = this.clients.get(sid);
        if (!client || client.ws.readyState !== client.ws.OPEN || client.status !== 'searching') {
          continue;
        }
        const waitedMs = client.queueJoinedAt ? now - client.queueJoinedAt : 0;

        // If searching in Bangladeshi mode for >= 4 seconds without a match, ask the user
        // whether they want to switch to Worldwide mode!
        if (
          client.region === 'bangladesh' &&
          !client.worldwideSuggested &&
          waitedMs >= 4_000
        ) {
          client.worldwideSuggested = true;
          const worldwideWaitingCount = this.countEligibleInQueue(
            client,
            client.mode || 'video',
            'worldwide'
          );
          client.ws.send(
            JSON.stringify({
              type: 'match:suggest_worldwide',
              worldwideWaitingCount,
              message:
                'No users are available in Bangladesh mode right now. Would you like to switch to Worldwide to connect with strangers globally?',
            })
          );
        }

        if (waitedMs >= 60_000) {
          client.status = 'idle';
          client.queueJoinedAt = null;
          client.worldwideSuggested = false;
          client.ws.send(
            JSON.stringify({
              type: 'match:timeout',
              message:
                'No stranger is available in this mode right now. You can retry or switch between Bangladesh and Worldwide modes.',
            })
          );
          continue;
        }

        if (waitedMs >= 18_000 && waitedMs < 20_000) {
          client.ws.send(
            JSON.stringify({
              type: 'match:waiting_extended',
              message: 'Still searching for an available stranger. Thanks for your patience.',
            })
          );
        }

        surviving.push(sid);
      }
      this.queues[queueKey] = surviving;
    }
  }

  public handleDisconnect(socketId: string): void {
    const client = this.clients.get(socketId);
    if (!client) return;

    this.removeFromQueue(socketId);
    if (client.roomId) {
      this.teardownRoom(client.roomId, 'partner_disconnected', socketId);
    }
    deleteEphemeralSession(socketId);
    this.clients.delete(socketId);
  }
}

export const matchingEngine = new MatchingEngine();
