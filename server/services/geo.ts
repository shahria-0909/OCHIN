import type { IncomingMessage } from 'node:http';

export interface GeoDetectionResult {
  countryCode: string; // ISO-3166-1 alpha-2 or 'UN'
  isBangladesh: boolean;
  source: 'proxy_header' | 'locale_hint' | 'unknown';
}

export function extractClientIp(req: IncomingMessage): string {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();

  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }

  return req.socket.remoteAddress || '127.0.0.1';
}

export function detectGeoFromRequest(
  req: IncomingMessage,
  clientTimezone?: string
): GeoDetectionResult {
  const headerCandidates = [
    req.headers['cf-ipcountry'],
    req.headers['x-vercel-ip-country'],
    req.headers['x-appengine-country'],
    req.headers['x-country-code'],
  ];

  for (const raw of headerCandidates) {
    if (typeof raw === 'string' && raw.trim().length === 2) {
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

  // Fallback when running locally or behind proxies without GeoIP headers:
  // inspect Accept-Language & timezone signal only when proxy country isn't explicitly non-BD.
  const acceptLang = typeof req.headers['accept-language'] === 'string'
    ? req.headers['accept-language'].toLowerCase()
    : '';
  const hasBengaliLocale = acceptLang.includes('bn-bd') || acceptLang.includes('bn');
  const hasDhakaTz = clientTimezone === 'Asia/Dhaka';

  if (hasDhakaTz || hasBengaliLocale) {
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
