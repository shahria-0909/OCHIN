import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';
import {
  createInMemoryKvStore,
  handleRealtimeRequest,
  type GeoInfo,
  type KvStore,
} from '../../server/services/httpRealtime.js';

const memoryFallbackStore = createInMemoryKvStore();

function getKvStore(): KvStore {
  try {
    const store = getStore({ name: 'ochinn-realtime', consistency: 'strong' });
    return {
      async getWithMeta<T>(key: string) {
        const res = await store.getWithMetadata(key, { type: 'json' });
        if (!res) return { data: null, etag: undefined };
        return { data: (res.data as T) ?? null, etag: res.etag ?? undefined };
      },
      async setJSON<T>(key: string, value: T, onlyIfMatch?: string) {
        const res = await store.setJSON(
          key,
          value,
          onlyIfMatch ? { onlyIfMatch } : undefined
        );
        return { modified: Boolean(res?.modified ?? true) };
      },
      async delete(key: string) {
        await store.delete(key);
      },
    };
  } catch {
    return memoryFallbackStore;
  }
}

function detectNetlifyGeo(req: Request, clientTimezone?: string): GeoInfo {
  const candidates = [
    req.headers.get('x-nf-country-code'),
    req.headers.get('cf-ipcountry'),
    req.headers.get('x-country-code'),
  ];
  for (const raw of candidates) {
    if (raw && raw.trim().length === 2) {
      const code = raw.trim().toUpperCase();
      if (code !== 'XX' && code !== 'ZZ') {
        return {
          countryCode: code,
          isBangladesh: code === 'BD',
          source: 'proxy_header',
        };
      }
    }
  }
  const acceptLang = (req.headers.get('accept-language') || '').toLowerCase();
  if (clientTimezone === 'Asia/Dhaka' || acceptLang.includes('bn-bd') || acceptLang.includes('bn')) {
    return {
      countryCode: 'BD',
      isBangladesh: true,
      source: 'locale_hint',
    };
  }
  return {
    countryCode: 'UN',
    isBangladesh: false,
    source: 'unknown',
  };
}

function jsonResponse(status: number, data: Record<string, unknown>, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      ...extraHeaders,
    },
  });
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
    });
  }

  const url = new URL(req.url);
  let route = url.pathname;
  if (route.startsWith('/.netlify/functions/api')) {
    route = route.slice('/.netlify/functions/api'.length) || '/';
  } else if (route.startsWith('/api')) {
    route = route.slice('/api'.length) || '/';
  }

  let body: Record<string, unknown> = {};
  if (req.method === 'POST') {
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }
  }

  const store = getKvStore();
  const tz = typeof body.timezone === 'string' ? body.timezone : undefined;
  const geo = detectNetlifyGeo(req, tz);

  if (route === '/health') {
    return jsonResponse(200, {
      status: 'ok',
      runtime: 'netlify-functions',
      timestamp: Date.now(),
    });
  }

  if (route === '/ice-servers') {
    const stunList = (
      process.env.STUN_URLS ||
      'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302,stun:stun2.l.google.com:19302,stun:stun3.l.google.com:19302,stun:stun4.l.google.com:19302,stun:stun.cloudflare.com:3478'
    )
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
      { urls: stunList },
    ];

    const turnUrls = (process.env.TURN_URLS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (turnUrls.length > 0) {
      iceServers.push({
        urls: turnUrls,
        username: process.env.TURN_USERNAME || undefined,
        credential: process.env.TURN_CREDENTIAL || undefined,
      });
    }

    return jsonResponse(200, { iceServers });
  }

  if (route === '/session/bootstrap') {
    const deviceToken =
      typeof body.existingDeviceToken === 'string' && body.existingDeviceToken.trim()
        ? body.existingDeviceToken.trim()
        : crypto.randomUUID();
    const clientId =
      typeof body.clientId === 'string' && body.clientId.trim()
        ? body.clientId.trim()
        : deviceToken;

    const hb = await handleRealtimeRequest(
      '/heartbeat',
      { clientId, deviceToken },
      store,
      geo
    );

    return jsonResponse(200, {
      deviceToken,
      geo,
      onlineCount: hb.data.onlineCount ?? 1,
      entitlements: { tier: 'free', features: { unlimitedMatching: true } },
      restriction: hb.data.restriction ?? null,
    });
  }

  if (route === '/moderation/appeal') {
    const res = await handleRealtimeRequest('/appeal', body, store, geo);
    return jsonResponse(res.status, res.data);
  }

  if (route.startsWith('/rt/')) {
    const rtPath = route.slice('/rt'.length);
    const res = await handleRealtimeRequest(rtPath, body, store, geo);
    return jsonResponse(res.status, res.data);
  }

  return jsonResponse(404, { error: 'Not found' });
}
