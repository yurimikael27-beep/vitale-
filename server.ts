import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { requireAuth } from './src/middleware/auth.ts';
import { authRouter } from './src/server/routes/auth.ts';
import { clinicalRouter } from './src/server/routes/clinical.ts';
import { operationsRouter } from './src/server/routes/operations.ts';
import { analyticsRouter } from './src/server/routes/analytics.ts';

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '2mb' }));

  // Public auth & Meta webhook routes
  app.use('/api/auth', authRouter);
  app.use('/api/whatsapp/webhook', (req, res, next) => {
    req.url = '/whatsapp/webhook' + (req.url === '/' ? '' : req.url);
    analyticsRouter(req, res, next);
  });

  // Protected API routes (RBAC enforced per route)
  app.use('/api', requireAuth, clinicalRouter);
  app.use('/api', requireAuth, operationsRouter);
  app.use('/api', requireAuth, analyticsRouter);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Vitale Clínica Integrada server listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
