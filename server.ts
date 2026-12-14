import dns from 'node:dns/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import {
  parseM3U,
  transformXtreamStreams,
  type XtreamRawCategory,
  type XtreamRawStream,
} from './src/lib/m3uParser';
import {
  IPTV_CATEGORY_FEEDS,
  curateCategoryFeedChannelsSplit,
  isDynamicFeedKey,
  type DynamicFeedKey,
} from './src/lib/iptvFeeds';
import { parseXmltvNowAndNext, parseXtreamShortEpg } from './src/lib/epgParser';
import { isHlsManifestResponse, rewriteHlsManifest } from './src/lib/hlsRewrite';
import { isPrivateOrReservedIp, validatePublicHttpUrl } from './src/lib/urlSecurity';
import type { Channel, EpgEntry, EpgProgramMap } from './src/types/channel';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MAX_PLAYLIST_BYTES = 5 * 1024 * 1024; // 5 MB M3U/XMLTV text cap
const MAX_HLS_MANIFEST_BYTES = 2 * 1024 * 1024; // 2 MB HLS .m3u8 manifest cap
const MAX_HLS_URL_LENGTH = 8192; // Supports JWT-signed FAST TV variant URLs (e.g. Pluto TV)
const FETCH_TIMEOUT_MS = 10_000;
const HLS_PROXY_TIMEOUT_MS = 12_000;
const MAX_REDIRECTS = 3;
const MAX_HLS_REDIRECTS = 5;
const CATEGORY_CACHE_TTL_MS = 3600 * 1000; // 1 hour cache matching revalidate: 3600
const EPG_CACHE_TTL_MS = 14_400 * 1000; // 4 hour cache matching revalidate: 14400
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HLS_RATE_LIMIT_MAX = 600;
const HLS_RATE_LIMIT_WINDOW_MS = 60_000;
const hlsRateLimitMap = new Map<string, { count: number; resetAt: number }>();

interface CachedCategoryFeed {
  channels: Channel[];
  geoRestrictedChannels: Channel[];
  fetchedAt: number;
}

interface CachedEpgFeed {
  xmlText: string;
  sourceUrl: string;
  fetchedAt: number;
}

const categoryFeedCache = new Map<DynamicFeedKey, CachedCategoryFeed>();
let epgXmlCache: CachedEpgFeed | null = null;

/**
 * Verifies a URL is public HTTP(S) AND that every DNS-resolved IP is public (mitigates DNS rebinding / SSRF).
 */
async function assertSafeOutboundUrl(rawUrl: string): Promise<URL> {
  const check = validatePublicHttpUrl(rawUrl, { preferHttps: true });
  if (!check.ok) {
    throw new Error(check.reason);
  }
  const url = check.url;

  try {
    const records = await dns.lookup(url.hostname, { all: true });
    if (!records.length) {
      throw new Error('Could not resolve playlist host.');
    }
    for (const record of records) {
      if (isPrivateOrReservedIp(record.address)) {
        throw new Error('Target host resolves to a restricted network address.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('restricted')) {
      throw err;
    }
    throw new Error('Unable to reach the specified host.');
  }

  return url;
}

/**
 * Performs a safe outbound text fetch with redirect re-validation (max 3 hops),
 * 10s AbortController timeout, and 5 MB size cap. Never logs URLs or credentials.
 */
async function safeFetchText(rawUrl: string): Promise<{ text: string; finalUrl: string }> {
  let currentUrl = await assertSafeOutboundUrl(rawUrl);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    let response: Response;
    try {
      response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'ThirdTail-PlaylistParser/1.0',
          Accept:
            'audio/x-mpegurl, application/vnd.apple.mpegurl, application/xml, text/xml, application/json, text/plain, */*;q=0.5',
        },
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('Upstream server timed out after 10 seconds.');
      }
      throw new Error('Could not connect to the upstream server.');
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new Error('Upstream server returned an incomplete redirect.');
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = await assertSafeOutboundUrl(nextUrl);
      continue;
    }

    if (!response.ok) {
      throw new Error(`Upstream server responded with status ${response.status}.`);
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (
      contentType.startsWith('video/') ||
      contentType.includes('mp2t') ||
      contentType.includes('octet-stream')
    ) {
      throw new Error(
        'This URL points to a media stream rather than a text playlist. Paste an .m3u channel playlist URL instead.',
      );
    }

    const contentLength = Number(response.headers.get('content-length') || 0);
    if (contentLength > MAX_PLAYLIST_BYTES) {
      throw new Error('Playlist file exceeds the 5 MB limit.');
    }

    const reader = response.body?.getReader();
    if (!reader) {
      const text = await response.text();
      return { text, finalUrl: currentUrl.toString() };
    }

    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > MAX_PLAYLIST_BYTES) {
          await reader.cancel();
          throw new Error('Playlist file exceeds the 5 MB limit.');
        }
        chunks.push(value);
      }
    }

    const merged = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }

    const text = new TextDecoder('utf-8').decode(merged);
    return { text, finalUrl: currentUrl.toString() };
  }

  throw new Error('Too many redirects while fetching playlist.');
}

function isSameOriginOrLocalRequest(req: express.Request): boolean {
  const hostHeader = String(
    req.headers['x-forwarded-host'] || req.headers.host || '',
  )
    .split(',')[0]
    .trim()
    .toLowerCase();
  const originHeader =
    typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const refererHeader =
    typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';

  const checkHeaderUrl = (raw: string): boolean => {
    try {
      const parsed = new URL(raw);
      const headerHost = parsed.host.toLowerCase();
      if (hostHeader && headerHost === hostHeader) return true;
      if (
        parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1'
      ) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  if (originHeader) {
    return checkHeaderUrl(originHeader);
  }
  if (refererHeader) {
    return checkHeaderUrl(refererHeader);
  }
  return true;
}

function checkHlsRateLimit(req: express.Request): {
  allowed: boolean;
  retryAfterSec: number;
} {
  const forwarded = req.headers['x-forwarded-for'];
  const clientIp =
    (typeof forwarded === 'string' ? forwarded.split(',')[0]?.trim() : '') ||
    req.socket.remoteAddress ||
    'unknown';
  const now = Date.now();

  if (hlsRateLimitMap.size > 2000) {
    for (const [key, bucket] of hlsRateLimitMap.entries()) {
      if (now >= bucket.resetAt) hlsRateLimitMap.delete(key);
    }
  }

  const existing = hlsRateLimitMap.get(clientIp);
  if (!existing || now >= existing.resetAt) {
    hlsRateLimitMap.set(clientIp, {
      count: 1,
      resetAt: now + HLS_RATE_LIMIT_WINDOW_MS,
    });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (existing.count >= HLS_RATE_LIMIT_MAX) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

async function fetchHlsWithSafeRedirects(
  initialUrl: URL,
  headers: Headers,
  method: string,
  externalSignal?: AbortSignal,
): Promise<{ response: Response; finalUrl: URL }> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_HLS_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HLS_PROXY_TIMEOUT_MS);
    const onAbort = () => controller.abort();
    externalSignal?.addEventListener('abort', onAbort, { once: true });

    let response: Response;
    try {
      response = await fetch(currentUrl.toString(), {
        method,
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onAbort);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        return { response, finalUrl: currentUrl };
      }
      const nextRaw = new URL(location, currentUrl).toString();
      currentUrl = await assertSafeOutboundUrl(nextRaw);
      continue;
    }

    return { response, finalUrl: currentUrl };
  }

  throw new Error('Too many redirects from upstream stream server.');
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '64kb' }));

  // Built-in same-origin HLS CORS relay status probe (used automatically when no external Cloudflare Worker is configured)
  app.get('/api/hls-proxy/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ available: true, mode: 'same-origin-server' });
  });

  // CORS preflight for built-in HLS relay
  app.options('/api/hls-proxy', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Range, Origin, Accept, Content-Type',
    );
    res.setHeader('Access-Control-Expose-Headers', '*');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.status(204).end();
  });

  // Built-in SSRF-hardened HLS CORS relay (rewrites .m3u8 manifests & streams media segments with full CORS headers)
  app.all('/api/hls-proxy', async (req, res) => {
    const method = req.method.toUpperCase();
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Range, Origin, Accept, Content-Type',
    );
    res.setHeader('Access-Control-Expose-Headers', '*');

    if (method !== 'GET' && method !== 'HEAD') {
      res.status(405).json({ error: 'Method not allowed.' });
      return;
    }

    if (!isSameOriginOrLocalRequest(req)) {
      res.status(403).json({
        error: 'Cross-origin relay requests from external sites are not permitted.',
      });
      return;
    }

    const rate = checkHlsRateLimit(req);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({
        error: 'Rate limit exceeded. Please wait briefly before retrying.',
      });
      return;
    }

    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const rawReferer =
      typeof req.query.referer === 'string' ? req.query.referer.trim() : '';
    const rawUa = typeof req.query.ua === 'string' ? req.query.ua : '';
    const safeUserAgent = rawUa
      .replace(/[\r\n\0-\x1f\x7f]/g, '')
      .trim()
      .slice(0, 256);

    if (!rawUrl || rawUrl.length > MAX_HLS_URL_LENGTH) {
      res.status(400).json({ error: 'Invalid or missing stream URL parameter.' });
      return;
    }

    let targetUrl: URL;
    try {
      targetUrl = await assertSafeOutboundUrl(rawUrl);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Blocked unsafe stream target.';
      res.status(400).json({ error: msg });
      return;
    }

    let safeReferer: string | null = null;
    if (rawReferer && rawReferer.length <= MAX_HLS_URL_LENGTH) {
      const refCheck = validatePublicHttpUrl(rawReferer);
      if (refCheck.ok) {
        safeReferer = refCheck.url.toString();
      }
    }

    const upstreamHeaders = new Headers({
      'User-Agent': safeUserAgent || BROWSER_USER_AGENT,
      Accept: '*/*',
    });
    if (safeReferer) {
      upstreamHeaders.set('Referer', safeReferer);
      try {
        upstreamHeaders.set('Origin', new URL(safeReferer).origin);
      } catch {
        // Ignore invalid origin
      }
    }
    const rangeHeader = req.headers.range;
    if (typeof rangeHeader === 'string' && rangeHeader.trim()) {
      upstreamHeaders.set('Range', rangeHeader.trim());
    }

    const clientAbort = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) {
        clientAbort.abort();
      }
    });

    let fetched: { response: Response; finalUrl: URL };
    try {
      fetched = await fetchHlsWithSafeRedirects(
        targetUrl,
        upstreamHeaders,
        method,
        clientAbort.signal,
      );
    } catch (err) {
      if (clientAbort.signal.aborted) {
        return;
      }
      const isTimeout =
        err instanceof Error &&
        (err.name === 'AbortError' || err.message.includes('timeout'));
      res.status(isTimeout ? 504 : 502).json({
        error: isTimeout
          ? 'Upstream stream server timed out.'
          : 'Could not reach upstream stream server.',
      });
      return;
    }

    const { response: upstreamResponse, finalUrl } = fetched;
    const contentType = upstreamResponse.headers.get('content-type') || '';

    if (!upstreamResponse.ok) {
      // Forward the actual upstream HTTP status (403, 404, 504, etc.) as clean JSON with CORS headers
      res.setHeader('Cache-Control', 'no-store');
      res.status(upstreamResponse.status).json({
        error: `Upstream stream host responded with HTTP ${upstreamResponse.status}.`,
        upstreamStatus: upstreamResponse.status,
      });
      return;
    }

    // Rewrite .m3u8 HLS manifests relative to finalUrl so all sub-playlists, keys, and segments stay CORS-safe
    if (method === 'GET' && isHlsManifestResponse(finalUrl, contentType)) {
      const declaredLen = Number(upstreamResponse.headers.get('content-length') || 0);
      if (declaredLen > MAX_HLS_MANIFEST_BYTES) {
        res.status(502).json({ error: 'Upstream HLS manifest exceeds size limit.' });
        return;
      }

      try {
        const rawText = await upstreamResponse.text();
        if (rawText.length > MAX_HLS_MANIFEST_BYTES) {
          res.status(502).json({ error: 'Upstream HLS manifest exceeds size limit.' });
          return;
        }

        const rewritten = rewriteHlsManifest(
          rawText,
          finalUrl,
          '/api/hls-proxy',
          safeReferer,
          safeUserAgent || null,
        );
        res.setHeader(
          'Content-Type',
          'application/vnd.apple.mpegurl; charset=utf-8',
        );
        res.setHeader('Cache-Control', 'no-store');
        res.status(upstreamResponse.status).send(rewritten);
        return;
      } catch {
        if (!res.headersSent) {
          res.status(502).json({ error: 'Failed to read upstream HLS manifest.' });
        }
        return;
      }
    }

    // Stream binary video/audio/key segments directly without buffering in RAM
    for (const headerName of [
      'content-type',
      'content-length',
      'content-range',
      'accept-ranges',
      'cache-control',
      'etag',
      'last-modified',
    ]) {
      const val = upstreamResponse.headers.get(headerName);
      if (val) res.setHeader(headerName, val);
    }

    res.status(upstreamResponse.status);

    if (method === 'HEAD' || !upstreamResponse.body) {
      res.end();
      return;
    }

    const nodeStream = Readable.fromWeb(
      upstreamResponse.body as unknown as import('node:stream/web').ReadableStream,
    );
    nodeStream.on('error', () => {
      if (!res.writableEnded) {
        res.end();
      }
    });
    res.on('close', () => {
      nodeStream.destroy();
    });
    nodeStream.pipe(res);
  });

  // Dynamic iptv-org category feed (small .m3u text only, 1-hour server cache, never proxies video)
  app.get('/api/category-feed', async (req, res) => {
    const rawCat =
      typeof req.query.category === 'string'
        ? req.query.category.trim().toLowerCase()
        : '';

    if (!isDynamicFeedKey(rawCat)) {
      res.status(400).json({
        error:
          'Invalid category. Supported categories: sports, documentary, news, kids, animation, movies.',
      });
      return;
    }

    const feedDef = IPTV_CATEGORY_FEEDS[rawCat];
    const now = Date.now();
    const cached = categoryFeedCache.get(rawCat);

    if (cached && now - cached.fetchedAt < CATEGORY_CACHE_TTL_MS) {
      res.setHeader(
        'Cache-Control',
        'public, max-age=3600, stale-while-revalidate=600',
      );
      res.json({
        category: feedDef.label,
        key: rawCat,
        channels: cached.channels,
        geoRestrictedChannels: cached.geoRestrictedChannels,
        count: cached.channels.length,
        geoRestrictedCount: cached.geoRestrictedChannels.length,
        cached: true,
        fetchedAt: new Date(cached.fetchedAt).toISOString(),
      });
      return;
    }

    try {
      const { text } = await safeFetchText(feedDef.url);
      const parsed = parseM3U(text, {
        playlistId: `iptv-${rawCat}`,
        maxChannels: 800,
      });
      const { channels: curated, geoRestrictedChannels } =
        curateCategoryFeedChannelsSplit(parsed, feedDef.label, 100);

      categoryFeedCache.set(rawCat, {
        channels: curated,
        geoRestrictedChannels,
        fetchedAt: now,
      });
      res.setHeader(
        'Cache-Control',
        'public, max-age=3600, stale-while-revalidate=600',
      );
      res.json({
        category: feedDef.label,
        key: rawCat,
        channels: curated,
        geoRestrictedChannels,
        count: curated.length,
        geoRestrictedCount: geoRestrictedChannels.length,
        cached: false,
        fetchedAt: new Date(now).toISOString(),
      });
    } catch (err) {
      // Serve stale cache gracefully if upstream iptv-org is transiently slow
      if (cached) {
        res.json({
          category: feedDef.label,
          key: rawCat,
          channels: cached.channels,
          geoRestrictedChannels: cached.geoRestrictedChannels,
          count: cached.channels.length,
          geoRestrictedCount: cached.geoRestrictedChannels.length,
          cached: true,
          fetchedAt: new Date(cached.fetchedAt).toISOString(),
        });
        return;
      }
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to fetch live category directory.';
      res.status(502).json({ error: message });
    }
  });

  // Lightweight XMLTV EPG endpoint (returns ONLY now & next per tvg-id, 4h cache, 5 MB limit, SSRF protected)
  app.get('/api/epg', async (_req, res) => {
    const epgUrl = (process.env.EPG_XML_URL || '').trim();
    if (!epgUrl) {
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json({ programs: {} as EpgProgramMap, configured: false });
      return;
    }

    const now = Date.now();
    if (
      epgXmlCache &&
      epgXmlCache.sourceUrl === epgUrl &&
      now - epgXmlCache.fetchedAt < EPG_CACHE_TTL_MS
    ) {
      const programs = parseXmltvNowAndNext(epgXmlCache.xmlText, now);
      res.setHeader(
        'Cache-Control',
        'public, max-age=14400, stale-while-revalidate=600',
      );
      res.json({
        programs,
        configured: true,
        cached: true,
        fetchedAt: new Date(epgXmlCache.fetchedAt).toISOString(),
      });
      return;
    }

    try {
      const { text } = await safeFetchText(epgUrl);
      epgXmlCache = { xmlText: text, sourceUrl: epgUrl, fetchedAt: now };
      const programs = parseXmltvNowAndNext(text, now);
      res.setHeader(
        'Cache-Control',
        'public, max-age=14400, stale-while-revalidate=600',
      );
      res.json({
        programs,
        configured: true,
        cached: false,
        fetchedAt: new Date(now).toISOString(),
      });
    } catch {
      // Serve stale cached XMLTV gracefully if upstream is transiently unavailable
      if (epgXmlCache && epgXmlCache.sourceUrl === epgUrl) {
        const programs = parseXmltvNowAndNext(epgXmlCache.xmlText, now);
        res.json({
          programs,
          configured: true,
          cached: true,
          fetchedAt: new Date(epgXmlCache.fetchedAt).toISOString(),
        });
        return;
      }
      res.json({ programs: {} as EpgProgramMap, configured: true });
    }
  });

  // Lightweight M3U / M3U8 text playlist parser (NEVER proxies video segments)
  app.post('/api/parse-m3u', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const playlistName =
      typeof req.body?.name === 'string' && req.body.name.trim()
        ? req.body.name.trim().slice(0, 80)
        : '';

    if (!rawUrl) {
      res.status(400).json({ error: 'Please provide an M3U playlist URL.' });
      return;
    }

    try {
      const { text, finalUrl } = await safeFetchText(rawUrl);

      if (!text.includes('#EXTM3U') && !text.includes('#EXTINF')) {
        // Guard against accidentally pasting a media playlist of .ts chunks
        if (text.includes('#EXT-X-TARGETDURATION')) {
          res.status(400).json({
            error:
              'That URL is a single HLS video manifest, not a channel list. Paste an .m3u playlist containing #EXTINF entries.',
          });
          return;
        }
        res.status(400).json({
          error: 'The file does not appear to be a valid M3U playlist.',
        });
        return;
      }

      const playlistId = `m3u-${Date.now()}`;
      const channels = parseM3U(text, { playlistId, maxChannels: 250 });

      if (channels.length === 0) {
        res.status(422).json({
          error: 'No playable channel streams were found inside this playlist.',
        });
        return;
      }

      const parsedUrl = new URL(finalUrl);
      const fallbackName =
        parsedUrl.pathname.split('/').filter(Boolean).pop()?.replace(/\.(m3u8?)$/i, '') ||
        parsedUrl.hostname;

      res.json({
        playlist: {
          id: playlistId,
          name: playlistName || fallbackName,
          sourceType: 'm3u',
          sourceLabel: parsedUrl.hostname,
          importedAt: new Date().toISOString(),
          channelCount: channels.length,
        },
        channels,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to fetch or parse the M3U playlist.';
      res.status(400).json({ error: message });
    }
  });

  // Lightweight Xtream Codes metadata endpoint (credentials sent via POST body, never logged)
  app.post('/api/xtream', async (req, res) => {
    const serverUrl =
      typeof req.body?.serverUrl === 'string' ? req.body.serverUrl.trim() : '';
    const username =
      typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password =
      typeof req.body?.password === 'string' ? req.body.password.trim() : '';

    if (!serverUrl || !username || !password) {
      res.status(400).json({
        error: 'Server URL, username, and password are all required.',
      });
      return;
    }

    try {
      const normalizedBase = serverUrl.replace(/\/+$/, '');
      await assertSafeOutboundUrl(normalizedBase);

      const makeApiUrl = (action: string) => {
        const apiUrl = new URL(`${normalizedBase}/player_api.php`);
        apiUrl.searchParams.set('username', username);
        apiUrl.searchParams.set('password', password);
        apiUrl.searchParams.set('action', action);
        return apiUrl.toString();
      };

      const [streamsRes, categoriesRes] = await Promise.all([
        safeFetchText(makeApiUrl('get_live_streams')),
        safeFetchText(makeApiUrl('get_live_categories')).catch(() => ({
          text: '[]',
          finalUrl: '',
        })),
      ]);

      let rawStreams: unknown;
      let rawCategories: unknown = [];
      try {
        rawStreams = JSON.parse(streamsRes.text);
      } catch {
        res.status(400).json({
          error: 'Xtream server did not return valid JSON. Check your credentials and server URL.',
        });
        return;
      }

      try {
        rawCategories = JSON.parse(categoriesRes.text);
      } catch {
        rawCategories = [];
      }

      if (!Array.isArray(rawStreams)) {
        res.status(401).json({
          error: 'Authentication failed or no live streams available on this Xtream account.',
        });
        return;
      }

      const playlistId = `xtream-${Date.now()}`;
      const channels = transformXtreamStreams({
        serverUrl: normalizedBase,
        username,
        password,
        streams: rawStreams as XtreamRawStream[],
        categories: Array.isArray(rawCategories)
          ? (rawCategories as XtreamRawCategory[])
          : [],
        playlistId,
        maxChannels: 250,
      });

      if (channels.length === 0) {
        res.status(422).json({
          error: 'Connected to server, but no live channels were returned.',
        });
        return;
      }

      const host = new URL(normalizedBase).hostname;
      res.json({
        playlist: {
          id: playlistId,
          name: `Xtream · ${host}`,
          sourceType: 'xtream',
          sourceLabel: host,
          importedAt: new Date().toISOString(),
          channelCount: channels.length,
        },
        channels,
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Could not connect to the Xtream Codes server.';
      res.status(400).json({ error: message });
    }
  });

  // Xtream Codes Short EPG API (in-memory credentials via POST body only; never logged; SSRF-protected)
  app.post('/api/xtream/epg', async (req, res) => {
    const serverUrl =
      typeof req.body?.serverUrl === 'string' ? req.body.serverUrl.trim() : '';
    const username =
      typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password =
      typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    const streamId =
      req.body?.streamId !== undefined && req.body?.streamId !== null
        ? String(req.body.streamId).trim()
        : '';

    if (!serverUrl || !username || !password || !streamId) {
      res.status(400).json({
        error: 'Server URL, username, password, and streamId are required.',
      });
      return;
    }

    if (!/^[a-zA-Z0-9_-]{1,32}$/.test(streamId)) {
      res.status(400).json({ error: 'Invalid Xtream streamId format.' });
      return;
    }

    try {
      const normalizedBase = serverUrl.replace(/\/+$/, '');
      await assertSafeOutboundUrl(normalizedBase);

      const apiUrl = new URL(`${normalizedBase}/player_api.php`);
      apiUrl.searchParams.set('username', username);
      apiUrl.searchParams.set('password', password);
      apiUrl.searchParams.set('action', 'get_short_epg');
      apiUrl.searchParams.set('stream_id', streamId);
      apiUrl.searchParams.set('limit', '2');

      const { text } = await safeFetchText(apiUrl.toString());
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(text);
      } catch {
        res.json({ entry: {} as EpgEntry });
        return;
      }

      const entry = parseXtreamShortEpg(parsedJson, Date.now());
      res.setHeader('Cache-Control', 'no-store');
      res.json({ entry });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to fetch Xtream short EPG.';
      res.status(400).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Third Tail server running on http://localhost:${PORT}`);
  });
}

startServer();
