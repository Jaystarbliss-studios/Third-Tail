import { sanitizeMediaUrl } from './urlSecurity';

export const SAME_ORIGIN_HLS_RELAY_PATH = '/api/hls-proxy';
export const CUSTOM_PROXY_STORAGE_KEY = 'third_tail_custom_proxy_url_v1';

/**
 * Known public IPTV redirector & FAST hosts that omit Access-Control-Allow-Origin
 * (or restrict ACAO to their own origin, e.g. `http://pluto.tv`).
 * Routing these directly through the active CORS relay avoids guaranteed browser CORS errors.
 */
const KNOWN_CORS_RESTRICTED_HOSTS = [
  'jmp2.uk',
  'pluto.tv',
  'plutotv.net',
  'i.mjh.nz',
];

/**
 * Reads the optional external Cloudflare Worker HLS proxy URL from client env vars.
 * Supports both NEXT_PUBLIC_HLS_PROXY_URL and VITE_HLS_PROXY_URL cleanly.
 */
export function getConfiguredProxyUrl(): string | null {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const raw = env?.NEXT_PUBLIC_HLS_PROXY_URL || env?.VITE_HLS_PROXY_URL || '';
  return normalizeProxyBaseUrl(raw);
}

/**
 * Validates and normalizes an external Cloudflare Worker base URL (strips trailing slash).
 * Also accepts the built-in same-origin `/api/hls-proxy` path.
 */
export function normalizeProxyBaseUrl(
  rawUrl: string | undefined | null,
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (trimmed === SAME_ORIGIN_HLS_RELAY_PATH) {
    return SAME_ORIGIN_HLS_RELAY_PATH;
  }
  const safe = sanitizeMediaUrl(trimmed);
  if (!safe) return null;
  return safe.replace(/\/+$/, '');
}

/**
 * Returns true when the active proxy base is the built-in same-origin server relay.
 */
export function isSameOriginProxyBase(
  proxyBaseUrl: string | null | undefined,
): boolean {
  return proxyBaseUrl === SAME_ORIGIN_HLS_RELAY_PATH;
}

/**
 * Builds the proxied HLS manifest URL routed through either the built-in `/api/hls-proxy`
 * endpoint or an external Cloudflare Worker base URL.
 */
export function buildProxiedHlsUrl(
  proxyBaseUrl: string,
  streamUrl: string,
  referer?: string,
  userAgent?: string,
): string {
  const normalizedBase = proxyBaseUrl.replace(/\/+$/, '');
  const params = new URLSearchParams();
  params.set('url', streamUrl);
  if (referer) {
    params.set('referer', referer);
  }
  if (userAgent) {
    params.set('ua', userAgent);
  }
  if (normalizedBase.startsWith('/')) {
    return `${normalizedBase}?${params.toString()}`;
  }
  return `${normalizedBase}/?${params.toString()}`;
}

/**
 * Detects whether an http:// stream would trigger browser mixed-content blocking on an https:// page.
 */
export function isMixedContentStream(
  streamUrl: string,
  pageProtocol?: string,
): boolean {
  const proto =
    pageProtocol ??
    (typeof window !== 'undefined' ? window.location.protocol : 'http:');
  if (proto !== 'https:') return false;
  try {
    return new URL(streamUrl).protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Detects whether a stream host is a known CORS-blocking FAST/redirector domain
 * (such as jmp2.uk -> pluto.tv or i.mjh.nz) that should route via the CORS relay immediately.
 */
export function isKnownCorsBlockedHost(streamUrl: string): boolean {
  try {
    const host = new URL(streamUrl).hostname.toLowerCase();
    return KNOWN_CORS_RESTRICTED_HOSTS.some(
      (domain) => host === domain || host.endsWith(`.${domain}`),
    );
  } catch {
    return false;
  }
}

/**
 * Returns true when a stream should skip Direct HLS and start immediately in Proxied HLS
 * (whenever an active CORS relay is available) to eliminate guaranteed CORS/mixed-content
 * or custom-header (Referer/User-Agent) failures.
 *
 * For geo-restricted HTTPS streams without custom headers and not on known CORS-blocking
 * redirector hosts, returns false so Direct HLS runs first using the viewer's own VPN IP.
 */
export function shouldPreferProxyFirst(
  streamUrl: string,
  pageProtocol?: string,
  hasCustomHeaders?: boolean,
  isGeoRestricted?: boolean,
): boolean {
  if (Boolean(hasCustomHeaders)) return true;
  if (isMixedContentStream(streamUrl, pageProtocol)) return true;
  if (isKnownCorsBlockedHost(streamUrl)) return true;
  if (isGeoRestricted) return false;
  return false;
}
