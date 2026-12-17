# Ochin — Anonymous 1-on-1 Random Video & Text Chat

Ochin is a free, privacy-first anonymous video and text chat platform for adults 18+ featuring dedicated **Bangladeshi** and **Worldwide** matching queues, real-time WebRTC peer-to-peer video, double-confirmed **Next** transitions, and context-aware Bangla, Banglish, and English safety moderation.

## Key Features

- **100% Free Initial Release**: Zero paywalls or subscription prompts, with a modular `server/services/entitlements.ts` abstraction ready for future plan/bKash integration without touching matching or WebRTC.
- **Bangladeshi & Worldwide Matching**: Server-side separate matching queues (`text:bangladesh`, `text:worldwide`, `video:bangladesh`, `video:worldwide`) with GeoIP verification, self-match prevention, duplicate-tab session guards, recent-peer avoidance, and queue timeout recovery.
- **Real WebRTC Video + STUN/TURN**: Real peer-to-peer video/audio with camera/mic permission status indicators, mute/unmute, camera toggle, live `Connected` telemetry, and server-supplied ICE credentials.
- **Double-Confirmed Next & Zero Chat History**: Confirming `"Yes, I’m Sure"` immediately destroys the WebRTC peer connection, wipes all session messages and state, and places the user back into a fresh queue. Nothing is saved to any archive.
- **Context-Aware Bangla / Banglish / English Moderation**: Distinguishes harmless casual banter from confirmed abuse, slurs, harassment, or threats. Confirmed violations terminate the chat immediately and enforce a 5-minute cooldown across refreshes/tabs via SQLite, with an interactive appeal system.

## Local Development

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables**:
   Copy `.env.example` to `.env` and fill in optional credentials:
   - `GEMINI_API_KEY`: Optional server-side key for contextual Bangla/Banglish/English moderation & appeals. Deterministic context rules run automatically even without it.
   - `STUN_URLS` / `TURN_URLS` / `TURN_USERNAME` / `TURN_CREDENTIAL`: Configure STUN/TURN for cross-network WebRTC NAT traversal.

3. **Run the full-stack dev server (Express + WebSocket + Vite)**:
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.
