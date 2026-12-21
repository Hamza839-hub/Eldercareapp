import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import { HttpError } from './http.js';
import { apiRouter } from './routes/index.js';

export function createApp() {
  const app = express();

  app.use(cors({ origin: '*' }));
  app.use(express.json({ limit: '8mb' }));

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'eldercare-api', version: '1.0.0' });
  });

  app.use('/api/v1', apiRouter);

  app.use(((error, _req, res, _next) => {
    const status = error instanceof HttpError ? error.status : 500;
    const message = error instanceof Error ? error.message : 'Unexpected server error';
    if (status >= 500) console.error('[api]', error);
    res.status(status).json({ error: { message, status } });
  }) as ErrorRequestHandler);

  return app;
}
