import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { cleanupExpiredEphemeralData } from './server/db/database.js';
import { createApiRouter } from './server/routes/api.js';
import { attachWebSocketServer } from './server/ws.js';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  // Periodic cleanup of expired ephemeral sessions, rate-limit windows, and expired blocks
  cleanupExpiredEphemeralData();
  setInterval(cleanupExpiredEphemeralData, 5 * 60 * 1000);

  // API routes
  app.use('/api', createApiRouter());

  const httpServer = http.createServer(app);
  attachWebSocketServer(httpServer);

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve('./dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Ochin server listening on http://0.0.0.0:${PORT} (${isProd ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Ochin server:', err);
  process.exit(1);
});
