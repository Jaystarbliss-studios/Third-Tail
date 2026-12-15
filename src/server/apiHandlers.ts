import dns from 'node:dns/promises';
import {
  parseM3U,
  transformXtreamStreams,
  type XtreamRawCategory,
  type XtreamRawStream,
} from '../lib/m3uParser';
import {
  ALL_DYNAMIC_FEED_KEYS,
  IPTV_CATEGORY_FEEDS,
  curateCategoryFeedChannelsSplit,
  isDynamicFeedKey,
  type DynamicFeedKey,
} from '../lib/iptvFeeds';
import { parseXmltvNowAndNext, parseXtreamShortEpg } from '../lib/epgParser';
import { isHlsManifestResponse, rewriteHlsManifest } from '../lib/hlsRewrite';
import { isPrivateOrReservedIp, validatePublicHttpUrl } from '../lib/urlSecurity';
import type { Channel, EpgEntry, EpgProgramMap } from '../types/channel';

const MAX_PLAYLIST_BYTES = 5 * 1024 * 1024; // 5 MB M3U/XMLTV text cap
const MAX_JSON_BODY_BYTES = 64 * 1024; // 64 KB JSON POST cap
const MAX_HLS_MANIFEST_BYTES = 2 * 1024 * 1024; // 2 MB HLS .m3u8 manifest cap
const MAX_HLS_URL_LENGTH = 8192; // Supports JWT-signed FAST TV variant URLs (e.g. Pluto TV)
const DEFAULT_FETCH_TIMEOUT_MS = 8_500;
const BULK_FEED_FETCH_TIMEOUT_MS = 6_500; // Keeps /api/all-channels safely inside Netlify's 10s limit
const MAX_REDIRECTS = 3;
const MAX_HLS_REDIRECTS = 5;
const CATEGORY_CACHE_TTL_MS = 3600 * 1000; // 1 hour cache
const EPG_CACHE_TTL_MS = 14_400 * 1000; // 4 hour cache
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HLS_RATE_LIMIT_MAX = 1200;
const HLS_RATE_LIMIT_WINDOW_MS = 60_000;
const VERIFIED_DNS_TTL_MS = 60_000;

const hlsRateLimitMap = new Map<string, { count: number; resetAt: number }>();
const verifiedPublicHostCache = new Map<string, number>();

export interface CachedCategoryFeed {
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
const inFlightFeedLoads = new Map<DynamicFeedKey, Promise<CachedCategoryFeed>>();
let epgXmlCache: CachedEpgFeed | null = null;

function getHlsProxyTimeoutMs(): number {
  return process.env.NETLIFY ? 8_500 : 22_000;
}

function jsonResponse(
  payload: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

function getCorsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Range, Origin, Accept, Content-Type',
    'Access-Control-Expose-Headers': '*',
  };
}

/**
 * Verifies a URL is public HTTP(S) AND that every DNS-resolved IP is public (mitigates DNS rebinding / SSRF).
 */
export async function assertSafeOutboundUrl(rawUrl: string): Promise<URL> {
  const check = validatePublicHttpUrl(rawUrl, { preferHttps: true });
  if (!check.ok) {
    throw new Error(check.reason);
  }
  const url = check.url;
  const hostKey = url.hostname.toLowerCase();
  const now = Date.now();
  const cachedExpiry = verifiedPublicHostCache.get(hostKey);
  if (cachedExpiry && now < cachedExpiry) {
    return url;
  }

  try {
    const records = await dns.lookup(url.hostname, { all: true });
    if (!records.length) {
      throw new Error('Could not resolve playlist host.');
    }
    for (const record of records) {
      if (isPrivateOrReservedIp(record.address)) {
        verifiedPublicHostCache.delete(hostKey);
        throw new Error('Target host resolves to a restricted network address.');
      }
    }
    if (verifiedPublicHostCache.size > 1000) {
      for (const [k, exp] of verifiedPublicHostCache.entries()) {
        if (now >= exp) verifiedPublicHostCache.delete(k);
      }
    }
    verifiedPublicHostCache.set(hostKey, now + VERIFIED_DNS_TTL_MS);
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
 * bounded AbortController timeout, and 5 MB size cap. Never logs URLs or credentials.
 */
async function safeFetchText(
  rawUrl: string,
  timeoutMs: number = DEFAULT_FETCH_TIMEOUT_MS,
): Promise<{ text: string; finalUrl: string }> {
  let currentUrl = await assertSafeOutboundUrl(rawUrl);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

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
        throw new Error('Upstream server timed out.');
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

function collectAllowedHosts(req: Request): Set<string> {
  const allowed = new Set<string>();
  const addHost = (raw: string | null | undefined) => {
    if (!raw) return;
    const first = raw.split(',')[0]?.trim().toLowerCase();
    if (first) allowed.add(first);
  };
  const addUrlHost = (raw: string | null | undefined) => {
    if (!raw) return;
    try {
      allowed.add(new URL(raw).host.toLowerCase());
    } catch {
      // Ignore invalid env URL
    }
  };

  addHost(req.headers.get('x-forwarded-host'));
  addHost(req.headers.get('host'));
  addUrlHost(req.url);
  addUrlHost(req.headers.get('x-nf-site-url'));
  addUrlHost(process.env.URL);
  addUrlHost(process.env.DEPLOY_PRIME_URL);
  addUrlHost(process.env.DEPLOY_URL);
  addUrlHost(process.env.APP_URL);

  return allowed;
}

export function isSameOriginOrLocalWebRequest(req: Request): boolean {
  const allowedHosts = collectAllowedHosts(req);
  const originHeader = (req.headers.get('origin') || '').trim();
  const refererHeader = (req.headers.get('referer') || '').trim();

  const checkHeaderUrl = (raw: string): boolean => {
    try {
      const parsed = new URL(raw);
      const headerHost = parsed.host.toLowerCase();
      if (allowedHosts.has(headerHost)) return true;
      if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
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

function checkHlsRateLimitWeb(
  req: Request,
  fallbackClientIp?: string,
): { allowed: boolean; retryAfterSec: number } {
  const nfIp = (req.headers.get('x-nf-client-connection-ip') || '').trim();
  const forwarded = (req.headers.get('x-forwarded-for') || '')
    .split(',')[0]
    ?.trim();
  const clientIp = nfIp || forwarded || fallbackClientIp || 'unknown';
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
  const timeoutMs = getHlsProxyTimeoutMs();

  for (let hop = 0; hop <= MAX_HLS_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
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

async function readJsonBody(
  req: Request,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; response: Response }> {
  const declaredLen = Number(req.headers.get('content-length') || 0);
  if (declaredLen > MAX_JSON_BODY_BYTES) {
    return {
      ok: false,
      response: jsonResponse({ error: 'Request payload is too large.' }, 413),
    };
  }

  let rawText: string;
  try {
    rawText = await req.text();
  } catch {
    return {
      ok: false,
      response: jsonResponse({ error: 'Unable to read request body.' }, 400),
    };
  }

  if (rawText.length > MAX_JSON_BODY_BYTES) {
    return {
      ok: false,
      response: jsonResponse({ error: 'Request payload is too large.' }, 413),
    };
  }

  if (!rawText.trim()) {
    return { ok: true, data: {} };
  }

  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        ok: false,
        response: jsonResponse({ error: 'Invalid JSON request payload.' }, 400),
      };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return {
      ok: false,
      response: jsonResponse({ error: 'Invalid JSON request payload.' }, 400),
    };
  }
}

export async function loadCategoryFeed(
  key: DynamicFeedKey,
  options: { timeoutMs?: number } = {},
): Promise<{ feed: CachedCategoryFeed; cached: boolean }> {
  const feedDef = IPTV_CATEGORY_FEEDS[key];
  const now = Date.now();
  const cached = categoryFeedCache.get(key);

  if (cached && now - cached.fetchedAt < CATEGORY_CACHE_TTL_MS) {
    return { feed: cached, cached: true };
  }

  const existingPromise = inFlightFeedLoads.get(key);
  if (existingPromise) {
    const feed = await existingPromise;
    return { feed, cached: false };
  }

  const loadPromise = (async (): Promise<CachedCategoryFeed> => {
    try {
      const { text } = await safeFetchText(
        feedDef.url,
        options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS,
      );
      const parsed = parseM3U(text, {
        playlistId: `iptv-${key}`,
        maxChannels: 900,
      });
      const { channels: curated, geoRestrictedChannels } =
        curateCategoryFeedChannelsSplit(parsed, feedDef.label, feedDef.limit);

      const fresh: CachedCategoryFeed = {
        channels: curated,
        geoRestrictedChannels,
        fetchedAt: Date.now(),
      };
      categoryFeedCache.set(key, fresh);
      return fresh;
    } catch (err) {
      if (cached) {
        return cached;
      }
      throw err;
    } finally {
      inFlightFeedLoads.delete(key);
    }
  })();

  inFlightFeedLoads.set(key, loadPromise);
  const feed = await loadPromise;
  return { feed, cached: false };
}

/**
 * GET /api/hls-proxy/status
 */
export async function handleHlsProxyStatus(): Promise<Response> {
  return jsonResponse(
    {
      available: true,
      mode: process.env.NETLIFY ? 'netlify-function' : 'same-origin-server',
    },
    200,
    { 'Cache-Control': 'no-store' },
  );
}

/**
 * GET | HEAD | OPTIONS /api/hls-proxy
 */
export async function handleHlsProxy(
  req: Request,
  options: { clientIp?: string; abortSignal?: AbortSignal } = {},
): Promise<Response> {
  const method = req.method.toUpperCase();
  const corsHeaders = getCorsHeaders();

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...corsHeaders,
        'Access-Control-Max-Age': '86400',
      },
    });
  }

  if (method !== 'GET' && method !== 'HEAD') {
    return jsonResponse({ error: 'Method not allowed.' }, 405, corsHeaders);
  }

  if (!isSameOriginOrLocalWebRequest(req)) {
    return jsonResponse(
      {
        error: 'Cross-origin relay requests from external sites are not permitted.',
      },
      403,
      corsHeaders,
    );
  }

  const rate = checkHlsRateLimitWeb(req, options.clientIp);
  if (!rate.allowed) {
    return jsonResponse(
      { error: 'Rate limit exceeded. Please wait briefly before retrying.' },
      429,
      {
        ...corsHeaders,
        'Retry-After': String(rate.retryAfterSec),
      },
    );
  }

  const reqUrl = new URL(req.url);
  const rawUrl = (reqUrl.searchParams.get('url') || '').trim();
  const rawReferer = (reqUrl.searchParams.get('referer') || '').trim();
  const rawUa = reqUrl.searchParams.get('ua') || '';
  const safeUserAgent = rawUa
    .replace(/[\r\n\0-\x1f\x7f]/g, '')
    .trim()
    .slice(0, 256);

  if (!rawUrl || rawUrl.length > MAX_HLS_URL_LENGTH) {
    return jsonResponse(
      { error: 'Invalid or missing stream URL parameter.' },
      400,
      corsHeaders,
    );
  }

  let targetUrl: URL;
  try {
    targetUrl = await assertSafeOutboundUrl(rawUrl);
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Blocked unsafe stream target.';
    return jsonResponse({ error: msg }, 400, corsHeaders);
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
  const rangeHeader = req.headers.get('range');
  if (rangeHeader && rangeHeader.trim()) {
    upstreamHeaders.set('Range', rangeHeader.trim());
  }

  let fetched: { response: Response; finalUrl: URL };
  try {
    fetched = await fetchHlsWithSafeRedirects(
      targetUrl,
      upstreamHeaders,
      method,
      options.abortSignal ?? req.signal,
    );
  } catch (err) {
    if (options.abortSignal?.aborted || req.signal?.aborted) {
      return new Response(null, { status: 499, headers: corsHeaders });
    }
    const isTimeout =
      err instanceof Error &&
      (err.name === 'AbortError' || err.message.includes('timeout'));
    return jsonResponse(
      {
        error: isTimeout
          ? 'Upstream stream server timed out.'
          : 'Could not reach upstream stream server.',
      },
      isTimeout ? 504 : 502,
      corsHeaders,
    );
  }

  const { response: upstreamResponse, finalUrl } = fetched;
  const contentType = upstreamResponse.headers.get('content-type') || '';

  if (!upstreamResponse.ok) {
    return jsonResponse(
      {
        error: `Upstream stream host responded with HTTP ${upstreamResponse.status}.`,
        upstreamStatus: upstreamResponse.status,
      },
      upstreamResponse.status,
      {
        ...corsHeaders,
        'Cache-Control': 'no-store',
      },
    );
  }

  // Rewrite .m3u8 HLS manifests relative to finalUrl so all sub-playlists, keys, and segments stay CORS-safe
  if (method === 'GET' && isHlsManifestResponse(finalUrl, contentType)) {
    const declaredLen = Number(upstreamResponse.headers.get('content-length') || 0);
    if (declaredLen > MAX_HLS_MANIFEST_BYTES) {
      return jsonResponse(
        { error: 'Upstream HLS manifest exceeds size limit.' },
        502,
        corsHeaders,
      );
    }

    try {
      const rawText = await upstreamResponse.text();
      if (rawText.length > MAX_HLS_MANIFEST_BYTES) {
        return jsonResponse(
          { error: 'Upstream HLS manifest exceeds size limit.' },
          502,
          corsHeaders,
        );
      }

      const rewritten = rewriteHlsManifest(
        rawText,
        finalUrl,
        '/api/hls-proxy',
        safeReferer,
        safeUserAgent || null,
      );
      return new Response(rewritten, {
        status: upstreamResponse.status,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    } catch {
      return jsonResponse(
        { error: 'Failed to read upstream HLS manifest.' },
        502,
        corsHeaders,
      );
    }
  }

  const responseHeaders = new Headers(corsHeaders);
  const hasUpstreamCompression = Boolean(
    upstreamResponse.headers.get('content-encoding'),
  );
  for (const headerName of [
    'content-type',
    'content-length',
    'content-range',
    'accept-ranges',
    'cache-control',
    'etag',
    'last-modified',
  ]) {
    if (headerName === 'content-length' && hasUpstreamCompression) {
      continue;
    }
    const val = upstreamResponse.headers.get(headerName);
    if (val) responseHeaders.set(headerName, val);
  }

  if (method === 'HEAD' || !upstreamResponse.body) {
    return new Response(null, {
      status: upstreamResponse.status,
      headers: responseHeaders,
    });
  }

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    headers: responseHeaders,
  });
}

/**
 * GET /api/all-channels
 */
export async function handleAllChannels(): Promise<Response> {
  const settled = await Promise.allSettled(
    ALL_DYNAMIC_FEED_KEYS.map(async (key) => {
      const { feed, cached } = await loadCategoryFeed(key, {
        timeoutMs: BULK_FEED_FETCH_TIMEOUT_MS,
      });
      return { key, feed, cached };
    }),
  );

  const feeds: Partial<
    Record<
      DynamicFeedKey,
      {
        category: string;
        channels: Channel[];
        geoRestrictedChannels: Channel[];
        count: number;
        geoRestrictedCount: number;
        cached: boolean;
      }
    >
  > = {};
  const failedKeys: DynamicFeedKey[] = [];
  let totalGlobal = 0;
  let totalGeo = 0;

  for (let i = 0; i < settled.length; i++) {
    const key = ALL_DYNAMIC_FEED_KEYS[i];
    const result = settled[i];
    if (result.status === 'fulfilled') {
      const { feed, cached } = result.value;
      feeds[key] = {
        category: IPTV_CATEGORY_FEEDS[key].label,
        channels: feed.channels,
        geoRestrictedChannels: feed.geoRestrictedChannels,
        count: feed.channels.length,
        geoRestrictedCount: feed.geoRestrictedChannels.length,
        cached,
      };
      totalGlobal += feed.channels.length;
      totalGeo += feed.geoRestrictedChannels.length;
    } else {
      failedKeys.push(key);
    }
  }

  if (totalGlobal === 0 && failedKeys.length === ALL_DYNAMIC_FEED_KEYS.length) {
    return jsonResponse(
      { error: 'Unable to load live channel directories from upstream feeds.' },
      502,
      { 'Cache-Control': 'no-store' },
    );
  }

  const cacheHeader = 'public, max-age=3600, stale-while-revalidate=600';
  return jsonResponse(
    {
      feeds,
      failedKeys,
      totalGlobal,
      totalGeo,
      fetchedAt: new Date().toISOString(),
    },
    200,
    {
      'Cache-Control': cacheHeader,
      'CDN-Cache-Control': cacheHeader,
    },
  );
}

/**
 * GET /api/category-feed?category=<key>
 */
export async function handleCategoryFeed(req: Request): Promise<Response> {
  const reqUrl = new URL(req.url);
  const rawCat = (reqUrl.searchParams.get('category') || '').trim().toLowerCase();

  if (!isDynamicFeedKey(rawCat)) {
    return jsonResponse(
      {
        error: `Invalid category. Supported categories: ${ALL_DYNAMIC_FEED_KEYS.join(', ')}.`,
      },
      400,
    );
  }

  const feedDef = IPTV_CATEGORY_FEEDS[rawCat];

  try {
    const { feed, cached } = await loadCategoryFeed(rawCat);
    const cacheHeader = 'public, max-age=3600, stale-while-revalidate=600';
    return jsonResponse(
      {
        category: feedDef.label,
        key: rawCat,
        channels: feed.channels,
        geoRestrictedChannels: feed.geoRestrictedChannels,
        count: feed.channels.length,
        geoRestrictedCount: feed.geoRestrictedChannels.length,
        cached,
        fetchedAt: new Date(feed.fetchedAt).toISOString(),
      },
      200,
      {
        'Cache-Control': cacheHeader,
        'CDN-Cache-Control': cacheHeader,
      },
    );
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Unable to fetch live category directory.';
    return jsonResponse({ error: message }, 502);
  }
}

/**
 * GET /api/epg
 */
export async function handleEpg(): Promise<Response> {
  const epgUrl = (process.env.EPG_XML_URL || '').trim();
  if (!epgUrl) {
    return jsonResponse(
      { programs: {} as EpgProgramMap, configured: false },
      200,
      {
        'Cache-Control': 'public, max-age=300',
        'CDN-Cache-Control': 'public, max-age=300',
      },
    );
  }

  const now = Date.now();
  const cacheHeader = 'public, max-age=14400, stale-while-revalidate=600';

  if (
    epgXmlCache &&
    epgXmlCache.sourceUrl === epgUrl &&
    now - epgXmlCache.fetchedAt < EPG_CACHE_TTL_MS
  ) {
    const programs = parseXmltvNowAndNext(epgXmlCache.xmlText, now);
    return jsonResponse(
      {
        programs,
        configured: true,
        cached: true,
        fetchedAt: new Date(epgXmlCache.fetchedAt).toISOString(),
      },
      200,
      {
        'Cache-Control': cacheHeader,
        'CDN-Cache-Control': cacheHeader,
      },
    );
  }

  try {
    const { text } = await safeFetchText(epgUrl);
    epgXmlCache = { xmlText: text, sourceUrl: epgUrl, fetchedAt: now };
    const programs = parseXmltvNowAndNext(text, now);
    return jsonResponse(
      {
        programs,
        configured: true,
        cached: false,
        fetchedAt: new Date(now).toISOString(),
      },
      200,
      {
        'Cache-Control': cacheHeader,
        'CDN-Cache-Control': cacheHeader,
      },
    );
  } catch {
    if (epgXmlCache && epgXmlCache.sourceUrl === epgUrl) {
      const programs = parseXmltvNowAndNext(epgXmlCache.xmlText, now);
      return jsonResponse({
        programs,
        configured: true,
        cached: true,
        fetchedAt: new Date(epgXmlCache.fetchedAt).toISOString(),
      });
    }
    return jsonResponse({ programs: {} as EpgProgramMap, configured: true });
  }
}

/**
 * POST /api/parse-m3u
 */
export async function handleParseM3u(req: Request): Promise<Response> {
  if (req.method.toUpperCase() !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  const parsedBody = await readJsonBody(req);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.data;

  const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
  const playlistName =
    typeof body.name === 'string' && body.name.trim()
      ? body.name.trim().slice(0, 80)
      : '';

  if (!rawUrl) {
    return jsonResponse({ error: 'Please provide an M3U playlist URL.' }, 400);
  }

  try {
    const { text, finalUrl } = await safeFetchText(rawUrl);

    if (!text.includes('#EXTM3U') && !text.includes('#EXTINF')) {
      if (text.includes('#EXT-X-TARGETDURATION')) {
        return jsonResponse(
          {
            error:
              'That URL is a single HLS video manifest, not a channel list. Paste an .m3u playlist containing #EXTINF entries.',
          },
          400,
        );
      }
      return jsonResponse(
        { error: 'The file does not appear to be a valid M3U playlist.' },
        400,
      );
    }

    const playlistId = `m3u-${Date.now()}`;
    const channels = parseM3U(text, { playlistId, maxChannels: 250 });

    if (channels.length === 0) {
      return jsonResponse(
        { error: 'No playable channel streams were found inside this playlist.' },
        422,
      );
    }

    const parsedUrl = new URL(finalUrl);
    const fallbackName =
      parsedUrl.pathname
        .split('/')
        .filter(Boolean)
        .pop()
        ?.replace(/\.(m3u8?)$/i, '') || parsedUrl.hostname;

    return jsonResponse({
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
      err instanceof Error
        ? err.message
        : 'Failed to fetch or parse the M3U playlist.';
    return jsonResponse({ error: message }, 400);
  }
}

/**
 * POST /api/xtream
 */
export async function handleXtream(req: Request): Promise<Response> {
  if (req.method.toUpperCase() !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  const parsedBody = await readJsonBody(req);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.data;

  const serverUrl =
    typeof body.serverUrl === 'string' ? body.serverUrl.trim() : '';
  const username =
    typeof body.username === 'string' ? body.username.trim() : '';
  const password =
    typeof body.password === 'string' ? body.password.trim() : '';

  if (!serverUrl || !username || !password) {
    return jsonResponse(
      { error: 'Server URL, username, and password are all required.' },
      400,
    );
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
      return jsonResponse(
        {
          error:
            'Xtream server did not return valid JSON. Check your credentials and server URL.',
        },
        400,
      );
    }

    try {
      rawCategories = JSON.parse(categoriesRes.text);
    } catch {
      rawCategories = [];
    }

    if (!Array.isArray(rawStreams)) {
      return jsonResponse(
        {
          error:
            'Authentication failed or no live streams available on this Xtream account.',
        },
        401,
      );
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
      return jsonResponse(
        { error: 'Connected to server, but no live channels were returned.' },
        422,
      );
    }

    const host = new URL(normalizedBase).hostname;
    return jsonResponse(
      {
        playlist: {
          id: playlistId,
          name: `Xtream · ${host}`,
          sourceType: 'xtream',
          sourceLabel: host,
          importedAt: new Date().toISOString(),
          channelCount: channels.length,
        },
        channels,
      },
      200,
      { 'Cache-Control': 'no-store' },
    );
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Could not connect to the Xtream Codes server.';
    return jsonResponse({ error: message }, 400);
  }
}

/**
 * POST /api/xtream/epg
 */
export async function handleXtreamEpg(req: Request): Promise<Response> {
  if (req.method.toUpperCase() !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  const parsedBody = await readJsonBody(req);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.data;

  const serverUrl =
    typeof body.serverUrl === 'string' ? body.serverUrl.trim() : '';
  const username =
    typeof body.username === 'string' ? body.username.trim() : '';
  const password =
    typeof body.password === 'string' ? body.password.trim() : '';
  const streamId =
    body.streamId !== undefined && body.streamId !== null
      ? String(body.streamId).trim()
      : '';

  if (!serverUrl || !username || !password || !streamId) {
    return jsonResponse(
      { error: 'Server URL, username, password, and streamId are required.' },
      400,
    );
  }

  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(streamId)) {
    return jsonResponse({ error: 'Invalid Xtream streamId format.' }, 400);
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
      return jsonResponse({ entry: {} as EpgEntry }, 200, {
        'Cache-Control': 'no-store',
      });
    }

    const entry = parseXtreamShortEpg(parsedJson, Date.now());
    return jsonResponse({ entry }, 200, { 'Cache-Control': 'no-store' });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to fetch Xtream short EPG.';
    return jsonResponse({ error: message }, 400);
  }
}

export function resetApiHandlerCachesForTests(): void {
  hlsRateLimitMap.clear();
  verifiedPublicHostCache.clear();
  categoryFeedCache.clear();
  inFlightFeedLoads.clear();
  epgXmlCache = null;
}
