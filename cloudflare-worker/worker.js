/**
 * Third Tail — Standalone Cloudflare Worker HLS Proxy
 *
 * Endpoint:
 *   GET /?url=<encoded_target_url>&referer=<optional_encoded_referer>
 *
 * Features:
 * - Strict SSRF protection (blocks localhost, loopback, link-local, RFC1918/ULA private IPs, and unsafe schemes)
 * - Redirect validation (max 3 hops, re-validates every hop against SSRF rules)
 * - Full CORS + OPTIONS preflight support
 * - M3U8 manifest rewriting for relative/absolute segment & variant lines AND URI="..." attributes (#EXT-X-KEY, #EXT-X-MEDIA, #EXT-X-MAP)
 * - Zero-buffering binary streaming for .ts, .m4s, .aac, .mp4, and .key segments
 */

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const MAX_REDIRECTS = 5;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
]);

const BASE_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Range, Origin, Accept, Content-Type',
  'Access-Control-Expose-Headers': '*',
};

function isPrivateOrReservedIp(ipRaw) {
  const ip = String(ipRaw || '')
    .trim()
    .replace(/^\[|\]$/g, '')
    .toLowerCase();
  if (!ip) return true;

  if (ip.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(ip.slice('::ffff:'.length));
  }

  const v4 = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const octets = v4.slice(1).map((n) => Number.parseInt(n, 10));
    if (octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) return true;
    const [a, b] = octets;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (ip.includes(':')) {
    if (ip === '::' || ip === '::1' || ip === '0:0:0:0:0:0:0:1') return true;
    if (/^f[cd][0-9a-f]{2}:/i.test(ip)) return true; // fc00::/7 ULA
    if (/^fe[89ab][0-9a-f]:/i.test(ip)) return true; // fe80::/10 link-local
    if (/^ff[0-9a-f]{2}:/i.test(ip)) return true; // ff00::/8 multicast
    return false;
  }

  return false;
}

function validateSafeTargetUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { ok: false, error: 'Missing required "url" query parameter.' };
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'Invalid target URL format.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// URLs are allowed.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Embedded URL credentials are not permitted.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    return { ok: false, error: 'Target URL must include a valid hostname.' };
  }

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return { ok: false, error: 'Local or internal hostnames are blocked.' };
  }

  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) {
    return { ok: false, error: 'Numeric IP encodings are blocked.' };
  }

  if (isPrivateOrReservedIp(host)) {
    return { ok: false, error: 'Private, loopback, or link-local IPs are blocked.' };
  }

  return { ok: true, url: parsed };
}

function isM3u8Response(url, contentType) {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('mpegurl') || ct.includes('vnd.apple.mpegurl')) {
    return true;
  }
  const pathname = url.pathname.toLowerCase();
  return pathname.endsWith('.m3u8') || pathname.endsWith('.m3u');
}

function buildProxyHref(workerOrigin, resolvedTargetUrl, optionalReferer, optionalUserAgent) {
  const params = new URLSearchParams();
  params.set('url', resolvedTargetUrl);
  if (optionalReferer) {
    params.set('referer', optionalReferer);
  }
  if (optionalUserAgent) {
    params.set('ua', optionalUserAgent);
  }
  return `${workerOrigin}/?${params.toString()}`;
}

/**
 * Rewrites an HLS manifest so every relative/absolute segment or sub-playlist URI
 * AND every URI="..." attribute inside #EXT-X-KEY / #EXT-X-MEDIA / #EXT-X-MAP tags
 * resolves cleanly against the upstream base URL and routes back through this worker.
 */
function rewriteM3u8Manifest(
  manifestText,
  baseUrl,
  workerOrigin,
  optionalReferer,
  optionalUserAgent,
) {
  const lines = manifestText.split(/\r?\n/);

  const rewritten = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;

    // Rewrite URI="..." attributes inside HLS tags (#EXT-X-KEY, #EXT-X-MEDIA, #EXT-X-MAP, etc.)
    if (trimmed.startsWith('#')) {
      if (!trimmed.includes('URI="')) return line;
      return line.replace(/URI="([^"]+)"/g, (fullMatch, rawAttrUri) => {
        try {
          const resolved = new URL(rawAttrUri, baseUrl).toString();
          const check = validateSafeTargetUrl(resolved);
          if (!check.ok) return fullMatch;
          const proxied = buildProxyHref(
            workerOrigin,
            check.url.toString(),
            optionalReferer,
            optionalUserAgent,
          );
          return `URI="${proxied}"`;
        } catch {
          return fullMatch;
        }
      });
    }

    // Rewrite media segment or nested playlist URI line
    try {
      const resolved = new URL(trimmed, baseUrl).toString();
      const check = validateSafeTargetUrl(resolved);
      if (!check.ok) return line;
      return buildProxyHref(
        workerOrigin,
        check.url.toString(),
        optionalReferer,
        optionalUserAgent,
      );
    } catch {
      return line;
    }
  });

  return rewritten.join('\n');
}

async function fetchWithSafeRedirects(initialUrl, headers, method) {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetch(currentUrl.toString(), {
      method,
      headers,
      redirect: 'manual',
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        return { response, finalUrl: currentUrl };
      }
      const nextRaw = new URL(location, currentUrl).toString();
      const check = validateSafeTargetUrl(nextRaw);
      if (!check.ok) {
        return { error: 'Upstream redirect targeted a restricted address.', status: 403 };
      }
      currentUrl = check.url;
      continue;
    }

    return { response, finalUrl: currentUrl };
  }

  return { error: 'Too many upstream redirects.', status: 502 };
}

function jsonError(message, status) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      ...BASE_CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

export default {
  async fetch(request) {
    const method = request.method.toUpperCase();

    if (method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...BASE_CORS_HEADERS,
          'Access-Control-Max-Age': '86400',
        },
      });
    }

    if (method !== 'GET' && method !== 'HEAD') {
      return jsonError('Method not allowed. Use GET, HEAD, or OPTIONS.', 405);
    }

    const requestUrl = new URL(request.url);

    // Lightweight active VPN / IP region lookup endpoint
    if (requestUrl.pathname === '/region') {
      const rawCountry =
        request.cf && typeof request.cf.country === 'string'
          ? request.cf.country.trim().toUpperCase()
          : null;
      const countryCode =
        rawCountry && /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : null;
      return new Response(
        method === 'HEAD' ? null : JSON.stringify({ countryCode }),
        {
          status: 200,
          headers: {
            ...BASE_CORS_HEADERS,
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        },
      );
    }

    const targetParam = requestUrl.searchParams.get('url');
    const refererParam = requestUrl.searchParams.get('referer');
    const uaParam = requestUrl.searchParams.get('ua') || '';
    const safeUserAgent = uaParam
      .replace(/[\r\n\0-\x1f\x7f]/g, '')
      .trim()
      .slice(0, 256);

    const targetValidation = validateSafeTargetUrl(targetParam);
    if (!targetValidation.ok) {
      return jsonError(targetValidation.error, 400);
    }

    let safeReferer = null;
    if (refererParam) {
      const refCheck = validateSafeTargetUrl(refererParam);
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

    const rangeHeader = request.headers.get('Range');
    if (rangeHeader) {
      upstreamHeaders.set('Range', rangeHeader);
    }

    let fetched;
    try {
      fetched = await fetchWithSafeRedirects(targetValidation.url, upstreamHeaders, method);
    } catch {
      return jsonError('Failed to reach upstream stream host.', 502);
    }

    if (fetched.error) {
      return jsonError(fetched.error, fetched.status || 502);
    }

    const { response: upstreamResponse, finalUrl } = fetched;
    const contentType = upstreamResponse.headers.get('content-type') || '';

    // Manifest rewriting path for .m3u8 playlists
    if (upstreamResponse.ok && method === 'GET' && isM3u8Response(finalUrl, contentType)) {
      const rawText = await upstreamResponse.text();
      const rewritten = rewriteM3u8Manifest(
        rawText,
        finalUrl,
        requestUrl.origin,
        safeReferer,
        safeUserAgent || null,
      );

      return new Response(rewritten, {
        status: upstreamResponse.status,
        headers: {
          ...BASE_CORS_HEADERS,
          'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    // Direct streaming path for binary video/audio/key segments (.ts, .m4s, .aac, .mp4, .key)
    const responseHeaders = new Headers(BASE_CORS_HEADERS);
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
      if (val) responseHeaders.set(headerName, val);
    }

    return new Response(upstreamResponse.body, {
      status: upstreamResponse.status,
      headers: responseHeaders,
    });
  },
};
