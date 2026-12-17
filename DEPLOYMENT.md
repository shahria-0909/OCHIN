# Ochin Deployment Guide

Ochin uses a split-capable architecture:
1. **Frontend (Static SPA)**: Deployable to **Netlify** (`dist/`).
2. **Backend (Express + WebSocket Signaling + SQLite)**: Deployable to any persistent Node.js 22+ host supporting WebSockets (Render, Fly.io, Railway, or Google Cloud Run).

---

## 1. Deploying the Backend Signaling & Matching Server

WebRTC signaling and real-time random matching require persistent WebSocket connections (`/ws`).

### Required Runtime
- **Node.js**: `>= 22.14.0` (uses built-in `node:sqlite`)
- **Build & Start Commands**:
  - Build: `npm install`
  - Start: `npm start` (runs `NODE_ENV=production tsx server.ts`)
- **Persistent Disk (Recommended)**: Mount a small persistent volume at `/app/data` and set `SQLITE_PATH=/app/data/ochin.db` so active 5-minute restrictions and user blocks persist across container restarts.

### Environment Variables (Backend)
| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | Yes | Port for HTTP + WebSocket server (default `3000`) |
| `APP_URL` | Yes | Public backend URL |
| `GEMINI_API_KEY` | Optional | Server-side Gemini API key for contextual Bangla/Banglish/English moderation |
| `STUN_URLS` | Recommended | Comma-separated STUN URLs (default Google public STUN) |
| `TURN_URLS` | Recommended (Prod) | Comma-separated TURN server URLs (e.g. metered/coturn) for strict symmetric NATs |
| `TURN_USERNAME` | If TURN used | TURN username |
| `TURN_CREDENTIAL` | If TURN used | TURN credential |
| `SQLITE_PATH` | Optional | Path to SQLite DB (default `./data/ochin.db`) |

> **GeoIP Note**: Behind Cloudflare (`CF-IPCountry`), Cloud Run, or Nginx (`X-Country-Code`), Ochin automatically reads country headers to verify **Bangladeshi (`BD`)** vs **Worldwide** eligibility server-side.

---

## 2. Deploying the Frontend on Netlify

1. Connect your repository to **Netlify**.
2. Set the **Build command** to `npm run build` and **Publish directory** to `dist`.
3. In `netlify.toml`, replace `https://YOUR_OCHIN_BACKEND_HOST` with your deployed backend HTTPS origin so `/api/*` proxies cleanly.
4. Set the Netlify environment variable:
   - `VITE_WS_URL`: `wss://your-ochin-backend-host`
5. Deploy! The `Permissions-Policy: camera=(self), microphone=(self)` header in `netlify.toml` ensures WebRTC camera/microphone permissions work cleanly in browsers.
