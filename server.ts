import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { ALL_DYNAMIC_FEED_KEYS } from './src/lib/iptvFeeds';
import {
  handleAllChannels,
  handleCategoryFeed,
  handleEpg,
  handleFastChannels,
  handleHlsProxy,
  handleHlsProxyStatus,
  handleParseM3u,
  handleWorldChannels,
  handleXtream,
  handleXtreamEpg,
  loadCategoryFeed,
  loadFastCatalog,
  loadWorldCatalog,
} from './src/server/apiHandlers';
import { VITE_NO_HMR_CLIENT_MODULE } from './src/server/viteClientShim';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

function expressToWebRequest(
  req: express.Request,
  signal?: AbortSignal,
): Request {
  const protocol = req.protocol || 'http';
  const host = req.get('host') || `localhost:${PORT}`;
  const url = `${protocol}://${host}${req.originalUrl}`;

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === 'string') {
      headers.set(key, value);
    } else if (Array.isArray(value)) {
      headers.set(key, value.join(', '));
    }
  }

  const method = req.method.toUpperCase();
  const hasBody = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
  const body =
    hasBody && req.body !== undefined
      ? typeof req.body === 'string'
        ? req.body
        : JSON.stringify(req.body)
      : undefined;

  return new Request(url, {
    method,
    headers,
    ...(body !== undefined ? { body } : {}),
    ...(signal ? { signal } : {}),
  });
}

async function sendWebResponse(
  webRes: Response,
  res: express.Response,
): Promise<void> {
  if (res.writableEnded || res.headersSent) return;

  webRes.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });
  res.status(webRes.status);

  if (!webRes.body || webRes.status === 204 || webRes.status === 304) {
    res.end();
    return;
  }

  const nodeStream = Readable.fromWeb(
    webRes.body as unknown as import('node:stream/web').ReadableStream,
  );
  nodeStream.on('error', () => {
    if (!res.writableEnded) {
      res.end();
    }
  });
  res.on('close', () => {
    if (!res.writableEnded) {
      nodeStream.destroy();
    }
  });
  nodeStream.pipe(res);
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/hls-proxy/status', async (_req, res) => {
    await sendWebResponse(await handleHlsProxyStatus(), res);
  });

  app.all('/api/hls-proxy', async (req, res) => {
    // Use res.on('close') instead of req.on('close'): in Node.js 16+, req emits 'close'
    // immediately after GET headers are consumed, which would prematurely abort upstream fetches.
    const clientAbort = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        clientAbort.abort();
      }
    });

    const webReq = expressToWebRequest(req, clientAbort.signal);
    const webRes = await handleHlsProxy(webReq, {
      clientIp: req.socket.remoteAddress || undefined,
      abortSignal: clientAbort.signal,
    });
    if (!clientAbort.signal.aborted) {
      await sendWebResponse(webRes, res);
    }
  });

  app.get('/api/all-channels', async (_req, res) => {
    await sendWebResponse(await handleAllChannels(), res);
  });

  app.get('/api/world-channels', async (_req, res) => {
    await sendWebResponse(await handleWorldChannels(), res);
  });

  app.get('/api/fast-channels', async (_req, res) => {
    await sendWebResponse(await handleFastChannels(), res);
  });

  app.get('/api/category-feed', async (req, res) => {
    await sendWebResponse(
      await handleCategoryFeed(expressToWebRequest(req)),
      res,
    );
  });

  app.get('/api/epg', async (_req, res) => {
    await sendWebResponse(await handleEpg(), res);
  });

  app.post('/api/parse-m3u', async (req, res) => {
    await sendWebResponse(await handleParseM3u(expressToWebRequest(req)), res);
  });

  app.post('/api/xtream', async (req, res) => {
    await sendWebResponse(await handleXtream(expressToWebRequest(req)), res);
  });

  app.post('/api/xtream/epg', async (req, res) => {
    await sendWebResponse(await handleXtreamEpg(expressToWebRequest(req)), res);
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    app.get('/@vite/client', (_req, res) => {
      res.status(200);
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(VITE_NO_HMR_CLIENT_MODULE);
    });

    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Third Tail server running on http://localhost:${PORT}`);
    // Pre-warm category feeds, global world catalog, and FAST 24/7 catalogs in the background
    void Promise.allSettled([
      ...ALL_DYNAMIC_FEED_KEYS.map((key) => loadCategoryFeed(key)),
      loadWorldCatalog(),
      loadFastCatalog(),
    ]);
  });
}

startServer();
