export const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE}${normalized}`;
}

export function buildWsUrl(queryParams: string): string {
  const explicitWs = (import.meta.env.VITE_WS_URL || '').replace(/\/$/, '');
  if (explicitWs) {
    return `${explicitWs}/ws?${queryParams}`;
  }

  if (API_BASE) {
    const wsFromApi = API_BASE.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
    return `${wsFromApi}/ws?${queryParams}`;
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws?${queryParams}`;
}
