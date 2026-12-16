import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createTaskService } from './services/taskService.js';
import { createTaskRouter } from './routes/taskRoutes.js';
import { errorHandler } from './middleware/errorHandler.js';

const distPath = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));

export function createApp({ rateLimitEnabled = true } = {}) {
  const app = express();
  app.disable('x-powered-by');
  // Local development and submission run over HTTP. Keep CSP protection without
  // making browsers (notably Safari) upgrade localhost requests to HTTPS.
  app.use(helmet({
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
  }));

  if (rateLimitEnabled) {
    app.use(['/tasks', '/api'], rateLimit({
      windowMs: 60_000,
      limit: 300,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: 'Too many requests. Please try again in a minute.' },
    }));
  }
  app.use(express.json({ limit: '2mb', strict: true }));

  app.use(['/tasks', '/api/tasks'], createTaskRouter(createTaskService()));
  app.use(['/tasks', '/api'], (_req, res) => res.status(404).json({ error: 'API route not found.' }));

  if (existsSync(path.join(distPath, 'index.html'))) {
    app.use(express.static(distPath));
    app.get('/', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
  }

  app.use((_req, res) => res.status(404).json({ error: 'Route not found.' }));
  app.use(errorHandler);
  return app;
}
