import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import { USING_HOSTED_DB, db } from './db.js';
import { HttpError } from './http.js';
import { smtpSummary } from './integrations/email.js';
import { apiRouter } from './routes/index.js';

export function createApp() {
  const app = express();

  // Hosts such as Render put a proxy in front of the server. Trust it so req.ip is the real client, not the proxy
  // (otherwise the wrong-code limiter would lock every user out after ten mistakes by anyone).
  app.set('trust proxy', 1);

  app.use(
    cors({
      origin: '*',
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-demo-role'],
      maxAge: 86_400,
    }),
  );

  // One line per request: method, path (no query string), status, time. Never logs bodies, headers or tokens.
  app.use((req, res, next) => {
    const started = Date.now();
    res.on('finish', () => {
      console.log(`[req] ${req.method} ${req.path} ${res.statusCode} ${Date.now() - started}ms`);
    });
    next();
  });

  app.use(express.json({ limit: '8mb' }));

  // Cheap and public: used by the app to wake a sleeping free-tier server and by uptime pingers to keep it awake.
  const startedAt = Date.now();
  const health = (_req: express.Request, res: express.Response) => {
    const email = smtpSummary();
    res.json({
      ok: true,
      service: 'eldercare-api',
      version: '1.0.0',
      uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
      database: USING_HOSTED_DB ? 'hosted-postgres' : 'local-pglite',
      accounts: db.accounts.length,
      email: { configured: email.configured, provider: email.provider, devFallback: email.devFallback },
    });
  };
  app.get('/', health);
  app.get('/health', health);
  app.get('/api/v1/health', health);

  app.use('/api/v1', apiRouter);

  app.use(((error, req, res, _next) => {
    // body-parser errors (bad JSON, body too large) carry their own 4xx status; everything else unexpected is a 500.
    const given = (error as { status?: unknown; statusCode?: unknown } | null) ?? {};
    const parserStatus = typeof given.status === 'number' ? given.status : typeof given.statusCode === 'number' ? given.statusCode : 0;
    const status = error instanceof HttpError ? error.status : parserStatus >= 400 && parserStatus < 500 ? parserStatus : 500;
    const reason = error instanceof Error ? error.message : 'Unexpected server error';
    let message = reason;
    if (!(error instanceof HttpError)) {
      if (status === 500) message = 'The server hit an unexpected problem. Please try again in a moment.';
      else if (status === 413) message = 'That upload is too large.';
      else if (status === 400) message = 'The request could not be read. Update the app and try again.';
    }
    // The real reason always goes to the server log, never silently dropped.
    if (status >= 500) console.error(`[api] ${req.method} ${req.path} -> ${status}:`, error);
    else if (status === 401 || status === 403) console.warn(`[auth] ${req.method} ${req.path} -> ${status}: ${reason}`);
    res.status(status).json({ error: { message, status } });
  }) as ErrorRequestHandler);

  return app;
}
