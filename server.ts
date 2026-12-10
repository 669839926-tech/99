
import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import storageHandler from './api/storage';
import campusHandler from './api/campus';

async function startServer() {
  console.log('[Server] Starting server...');
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '100mb' }));
  app.use(express.urlencoded({ limit: '100mb', extended: true }));

  // CORS Middleware to support sandboxed/null origins and normal cross-origins
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    } else if (!req.path.startsWith('/api/campus')) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');

    if (req.method === 'OPTIONS') {
      res.sendStatus(200);
      return;
    }
    next();
  });

  // API Routes
  app.all('/api/storage', async (req, res) => {
    console.log(`[API] ${req.method} /api/storage`);
    try {
      await storageHandler(req, res);
    } catch (error) {
      console.error('[API Error] /api/storage:', error);
      res.status(500).json({ 
        error: 'Internal Server Error', 
        message: error instanceof Error ? error.message : 'Unknown error' 
      });
    }
  });

  app.use('/api/campus', async (req, res) => {
    try {
      await campusHandler(req, res);
    } catch (error) {
      console.error('[API Error] /api/campus:', error);
      res.status(500).json({
        error: 'Internal Server Error',
        message: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    console.log('[Server] Running in development mode with Vite middleware');
    let viteMiddlewares: express.RequestHandler | null = null;
    let viteInitError: Error | null = null;

    const viteReadyPromise = createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    })
      .then((vite) => {
        viteMiddlewares = vite.middlewares;
        console.log('[Server] Vite middleware initialized');
        return vite;
      })
      .catch((err) => {
        viteInitError = err instanceof Error ? err : new Error(String(err));
        console.error('[Server] Vite middleware initialization failed:', viteInitError);
        return null;
      });

    app.use(async (req, res, next) => {
      if (!viteMiddlewares && !viteInitError) {
        await viteReadyPromise;
      }
      if (viteInitError) {
        res.status(500).send(`Vite initialization error: ${viteInitError.message}`);
        return;
      }
      if (viteMiddlewares) {
        viteMiddlewares(req, res, next);
        return;
      }
      next();
    });
  } else {
    console.log('[Server] Running in production mode');
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*all', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Server] Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch(err => {
  console.error('[Server] Failed to start server:', err);
});
