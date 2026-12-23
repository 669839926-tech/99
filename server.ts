
import 'dotenv/config';
import express from 'express';
import path from 'path';

let storageHandlerPromise: Promise<(req: any, res: any) => Promise<any>> | null = null;
const getStorageHandler = () => {
  if (!storageHandlerPromise) {
    storageHandlerPromise = import('./api/storage').then((m) => m.default);
  }
  return storageHandlerPromise;
};

let campusHandlerPromise: Promise<(req: any, res: any) => Promise<any>> | null = null;
const getCampusHandler = () => {
  if (!campusHandlerPromise) {
    campusHandlerPromise = import('./api/campus').then((m) => m.default);
  }
  return campusHandlerPromise;
};

function resolvePort(): number {
  const portArgIndex = process.argv.indexOf('--port');
  if (portArgIndex !== -1 && process.argv[portArgIndex + 1]) {
    const cliPort = Number(process.argv[portArgIndex + 1]);
    if (Number.isFinite(cliPort) && cliPort > 0) return cliPort;
  }
  for (const arg of process.argv) {
    if (arg.startsWith('--port=')) {
      const cliPort = Number(arg.slice('--port='.length));
      if (Number.isFinite(cliPort) && cliPort > 0) return cliPort;
    }
  }
  if (process.env.NODE_ENV === 'production') {
    const envPort = Number(process.env.PORT);
    if (Number.isFinite(envPort) && envPort > 0) return envPort;
  }
  return 3000;
}

async function startServer() {
  console.log('[Server] Starting server...');
  const app = express();
  const PORT = resolvePort();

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

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  // API Routes
  app.all('/api/storage', async (req, res) => {
    console.log(`[API] ${req.method} /api/storage`);
    try {
      const storageHandler = await getStorageHandler();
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
      const campusHandler = await getCampusHandler();
      await campusHandler(req, res);
    } catch (error) {
      console.error('[API Error] /api/campus:', error);
      res.status(500).json({
        error: 'Internal Server Error',
        message: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  });

  let closeVite: (() => Promise<void>) | null = null;

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    console.log('[Server] Running in development mode with Vite middleware');
    let viteMiddlewares: express.RequestHandler | null = null;
    let viteInitError: Error | null = null;

    const viteReadyPromise = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: {
            middlewareMode: true,
            hmr: false,
            ws: false,
          },
          appType: 'spa',
        })
      )
      .then((vite) => {
        viteMiddlewares = vite.middlewares;
        closeVite = () => vite.close();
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
    app.get('*all', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Server] Server running on http://0.0.0.0:${PORT}`);
  });

  httpServer.on('error', (err) => {
    console.error('[Server] HTTP server error:', err);
    process.exit(1);
  });

  const shutdown = async () => {
    try {
      if (closeVite) await closeVite();
    } catch {
      // ignore close errors during shutdown
    }
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startServer().catch(err => {
  console.error('[Server] Failed to start server:', err);
  process.exit(1);
});
