# Ochinn Deployment Guide (Netlify + Node.js Signaling Backend)

Ochinn uses a split-capable architecture designed for Netlify frontend hosting:
1. **Frontend (Static SPA)**: Deployable directly to **Netlify** (`npm run build` -> `dist/`).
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
| `ALLOWED_ORIGINS` | Recommended | Your Netlify URL (e.g. `https://your-site.netlify.app`) |
| `GEMINI_API_KEY` | Optional | Server-side Gemini API key for contextual Bangla/Banglish/English moderation |
| `STUN_URLS` | Recommended | Comma-separated STUN URLs (default Google public STUN) |
| `TURN_URLS` | Recommended (Prod) | Comma-separated TURN server URLs (e.g. metered/coturn) for strict symmetric NATs |
| `TURN_USERNAME` | If TURN used | TURN username |
| `TURN_CREDENTIAL` | If TURN used | TURN credential |
| `SQLITE_PATH` | Optional | Path to SQLite DB (default `./data/ochin.db`) |

---

## 2. Deploying the Frontend on Netlify

1. Connect your repository to **Netlify**.
2. Build settings are pre-configured in `netlify.toml` (`npm run build`, publish `dist`).
3. In Netlify **Site configuration -> Environment variables**, set:
   - `VITE_API_URL`: `https://your-ochinn-backend-host`
   - `VITE_WS_URL`: `wss://your-ochinn-backend-host`
   *(Alternatively, replace `YOUR_OCHINN_BACKEND_HOST` inside `netlify.toml` if you prefer same-origin `/api/*` proxying.)*
4. Deploy! `netlify.toml` automatically sets `Permissions-Policy = "camera=(self), microphone=(self)"` so WebRTC camera and microphone permissions work properly in production.
