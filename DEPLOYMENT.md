# Ochinn Deployment Guide (Netlify Serverless + Optional Node.js Backend)

Ochinn works **out of the box on Netlify** using Netlify Functions + Netlify Blobs for real-time presence, random matching, WebRTC signaling, and text chat, AND also supports a dedicated Node.js WebSocket server (`server.ts`) for ultra-low-latency scaling.

---

## 1. Deploy Directly to Netlify (Zero External Server Required)

1. Push/connect your repository to **Netlify** (or deploy with Netlify CLI: `netlify deploy --prod`).
2. `netlify.toml` automatically configures:
   - Build command: `npm run build`
   - Publish directory: `dist`
   - Serverless Functions directory: `netlify/functions` (`/api/*` -> `/.netlify/functions/api/:splat`)
   - Permissions headers: `camera=(self), microphone=(self)`
3. **Optional Netlify Environment Variables**:
   - `GEMINI_API_KEY`: Enables contextual Bangla/Banglish/English AI moderation and appeal review.
   - `STUN_URLS` / `TURN_URLS` / `TURN_USERNAME` / `TURN_CREDENTIAL`: Custom TURN relay servers for strict symmetric NAT mobile networks.

> **Important**: Always deploy via Git integration or `netlify deploy` (not static-only HTML drag-and-drop) so `netlify/functions/api.ts` and Netlify Blobs are active for real-time matching.

---

## 2. Optional Dedicated Node.js + WebSocket Backend

For high-concurrency WebSocket signaling (`/ws`) on Render, Fly.io, Railway, or Google Cloud Run:

- **Node.js**: `>= 22.14.0`
- **Build**: `npm install && npm run build`
- **Start**: `npm start` (`NODE_ENV=production tsx server.ts`)
- **Env Vars**: `PORT`, `ALLOWED_ORIGINS`, `GEMINI_API_KEY`, `STUN_URLS`, `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL`.
- On Netlify, set `VITE_API_URL` and `VITE_WS_URL` to point to your Node.js server URL.
