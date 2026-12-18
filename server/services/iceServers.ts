export interface IceServerEntry {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface IceConfigResponse {
  iceServers: IceServerEntry[];
  hasTurnServer: boolean;
}

const DEFAULT_STUN_URLS = [
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
  'stun:stun2.l.google.com:19302',
  'stun:stun3.l.google.com:19302',
  'stun:stun4.l.google.com:19302',
  'stun:stun.cloudflare.com:3478',
];

let cachedTurn: { iceServers: IceServerEntry[]; expiresAt: number } | null = null;

export async function resolveIceServers(): Promise<IceConfigResponse> {
  const stunList = (process.env.STUN_URLS || DEFAULT_STUN_URLS.join(','))
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const iceServers: IceServerEntry[] = [{ urls: stunList }];
  let hasTurnServer = false;

  // 1. Static TURN credentials via env vars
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
    hasTurnServer = true;
  }

  // 2. Cached dynamic TURN credentials (Metered Open Relay or Cloudflare Calls TURN)
  if (!hasTurnServer && cachedTurn && cachedTurn.expiresAt > Date.now()) {
    iceServers.push(...cachedTurn.iceServers);
    hasTurnServer = cachedTurn.iceServers.length > 0;
  }

  // 3. Metered TURN API (https://dashboard.metered.ca)
  if (!hasTurnServer && process.env.METERED_TURN_DOMAIN && process.env.METERED_API_KEY) {
    try {
      const domain = process.env.METERED_TURN_DOMAIN.replace(/^https?:\/\//i, '').replace(/\/$/, '');
      const key = encodeURIComponent(process.env.METERED_API_KEY);
      const res = await fetch(`https://${domain}/api/v1/turn/credentials?apiKey=${key}`, {
        signal: AbortSignal.timeout(3500),
      });
      if (res.ok) {
        const list = (await res.json()) as IceServerEntry[];
        if (Array.isArray(list) && list.length > 0) {
          const turnEntries = list.filter((entry) => {
            const urls = Array.isArray(entry.urls) ? entry.urls : [entry.urls];
            return urls.some((u) => typeof u === 'string' && /^turns?:/i.test(u));
          });
          if (turnEntries.length > 0) {
            cachedTurn = { iceServers: turnEntries, expiresAt: Date.now() + 10 * 60 * 1000 };
            iceServers.push(...turnEntries);
            hasTurnServer = true;
          }
        }
      }
    } catch {
      // Fall back to STUN-only if credential provider is unreachable
    }
  }

  // 4. Cloudflare Calls TURN API
  if (!hasTurnServer && process.env.CLOUDFLARE_TURN_KEY_ID && process.env.CLOUDFLARE_TURN_API_TOKEN) {
    try {
      const keyId = encodeURIComponent(process.env.CLOUDFLARE_TURN_KEY_ID);
      const res = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${keyId}/credentials/generate`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.CLOUDFLARE_TURN_API_TOKEN}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ttl: 3600 }),
          signal: AbortSignal.timeout(3500),
        }
      );
      if (res.ok) {
        const data = (await res.json()) as { iceServers?: IceServerEntry | IceServerEntry[] };
        const entries = Array.isArray(data.iceServers)
          ? data.iceServers
          : data.iceServers
            ? [data.iceServers]
            : [];
        if (entries.length > 0) {
          cachedTurn = { iceServers: entries, expiresAt: Date.now() + 10 * 60 * 1000 };
          iceServers.push(...entries);
          hasTurnServer = true;
        }
      }
    } catch {
      // Fall back to STUN-only
    }
  }

  return { iceServers, hasTurnServer };
}
