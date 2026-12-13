import dns from 'node:dns/promises';
import path from 'node:path';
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
import { isPrivateOrReservedIp, validatePublicHttpUrl } from './src/lib/urlSecurity';
import type { Channel, EpgEntry, EpgProgramMap } from './src/types/channel';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MAX_PLAYLIST_BYTES = 5 * 1024 * 1024; // 5 MB text cap — never proxy video data
const FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;
const CATEGORY_CACHE_TTL_MS = 3600 * 1000; // 1 hour cache matching revalidate: 3600
const EPG_CACHE_TTL_MS = 14_400 * 1000; // 4 hour cache matching revalidate: 14400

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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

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
