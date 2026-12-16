import express from 'express';
import helmet from 'helmet';
import sanitizeHtml from 'sanitize-html';
import { decodeHTML } from 'entities';
import { rateLimit } from 'express-rate-limit';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const VALID_STATUSES = new Set(['Pending', 'Completed']);
const distPath = fileURLToPath(new URL('../frontend/dist/', import.meta.url));

// A separate store per application makes tests independent. Restarting clears it.
export function createApp({ rateLimitEnabled = true } = {}) {
  const app = express();
  const tasks = [];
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

  const router = express.Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (['POST', 'PUT'].includes(req.method) && !req.is('application/json')) {
      return res.status(415).json({ error: 'Content-Type must be application/json.' });
    }
    next();
  });

  router.get('/', (_req, res) => res.json(tasks));

  router.post('/', (req, res) => {
    const body = req.body;
    if (!isRecord(body) || Object.keys(body).some((key) => !['name', 'description', 'descriptionHtml', 'status'].includes(key))) {
      return res.status(400).json({ error: 'Provide only a task name, optional description, optional descriptionHtml, and optional status.' });
    }
    if (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 200) {
      return res.status(400).json({ error: 'Task name must contain 1 to 200 characters.' });
    }
    const description = body.description === undefined ? '' : body.description;
    if (typeof description !== 'string') {
      return res.status(400).json({ error: 'Description must be text.' });
    }
    if (description.trim().length > 32767) {
      return res.status(400).json({ error: 'Description is too long. Please shorten it.' });
    }
    const rawHtml = body.descriptionHtml === undefined ? '' : body.descriptionHtml;
    if (typeof rawHtml !== 'string') {
      return res.status(400).json({ error: 'Rich description must be text.' });
    }
    if (rawHtml.length > 262144) {
      return res.status(400).json({ error: 'Description is too long. Please shorten it.' });
    }
    // Rich text is untrusted input. Store only a minimal formatting allowlist;
    // links, embedded resources, event handlers, styles, and scripts cannot survive.
    const descriptionHtml = sanitizeHtml(rawHtml, {
      allowedTags: ['p', 'br', 'strong', 'em', 'u', 's', 'ul', 'ol', 'li'],
      allowedAttributes: {},
      disallowedTagsMode: 'discard',
      transformTags: { b: 'strong', i: 'em', strike: 's', div: 'p' },
      nonTextTags: ['script', 'style', 'textarea', 'option', 'noscript'],
    }).trim();
    const richText = decodeHTML(sanitizeHtml(descriptionHtml, {
      allowedTags: [], allowedAttributes: {},
    })).trim();
    if (richText.length > 32767) {
      return res.status(400).json({ error: 'Description is too long. Please shorten it.' });
    }
    const status = body.status === undefined ? 'Pending' : body.status;
    if (!VALID_STATUSES.has(status)) {
      return res.status(400).json({ error: 'Status must be Pending or Completed.' });
    }
    const task = { id: randomUUID(), name: body.name.trim(), description: description.trim(), descriptionHtml, status };
    tasks.push(task);
    return res.status(201).json(task);
  });

  router.put('/:id', (req, res) => {
    const body = req.body;
    if (!isRecord(body) || Object.keys(body).length !== 1 || !VALID_STATUSES.has(body.status)) {
      return res.status(400).json({ error: 'Provide only status, either Pending or Completed.' });
    }
    const task = tasks.find((entry) => entry.id === req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found.' });
    task.status = body.status;
    return res.json(task);
  });

  router.delete('/:id', (req, res) => {
    const index = tasks.findIndex((entry) => entry.id === req.params.id);
    if (index === -1) return res.status(404).json({ error: 'Task not found.' });
    tasks.splice(index, 1);
    return res.status(204).end();
  });

  app.use(['/tasks', '/api/tasks'], router);
  app.use(['/tasks', '/api'], (_req, res) => res.status(404).json({ error: 'API route not found.' }));

  if (existsSync(path.join(distPath, 'index.html'))) {
    app.use(express.static(distPath));
    app.get('/', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
  }

  app.use((_req, res) => res.status(404).json({ error: 'Route not found.' }));
  app.use((error, _req, res, _next) => {
    if (error.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request body is too large.' });
    }
    if (error.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Request body must be valid JSON.' });
    }
    if (error.status === 415) {
      return res.status(415).json({ error: 'Unsupported request encoding or character set.' });
    }
    if (error instanceof URIError && error.status === 400) {
      return res.status(400).json({ error: 'Request URL is invalid.' });
    }
    console.error('Unhandled request error:', error);
    return res.status(500).json({ error: 'An unexpected server error occurred.' });
  });
  return app;
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
