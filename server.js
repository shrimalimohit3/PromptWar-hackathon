import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import sessionHandler from './api/session.js';
import turnHandler, { createTurnHandler } from './api/turn.js';
import { applySecurityHeaders } from './lib/httpUtils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp({ generateFn = null } = {}) {
  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    applySecurityHeaders(res, { isApi: req.path.startsWith('/api/') });
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    );
    next();
  });

  app.use(express.json({ limit: '32kb' }));

  app.all('/api/session', sessionHandler);
  app.all('/api/turn', generateFn ? createTurnHandler({ generateFn }) : turnHandler);

  app.use(
    express.static(path.join(__dirname, 'public'), {
      etag: true,
      maxAge: 0,
    })
  );

  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
    return res.status(500).json({ error: 'Unexpected server error.' });
  });

  return app;
}

if (process.argv[1] === __filename) {
  const port = Number.parseInt(process.env.PORT || '3000', 10);
  const app = createApp();
  app.listen(port, () => {
    console.log(`Binary Search AI Tutor listening on http://localhost:${port}`);
  });
}
