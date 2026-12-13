import { sanitizeMediaUrl } from './urlSecurity';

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
 * Validates and normalizes a Cloudflare Worker base URL (strips trailing slash).
 */
export function normalizeProxyBaseUrl(rawUrl: string | undefined | null): string | null {
  const safe = sanitizeMediaUrl(rawUrl);
  if (!safe) return null;
  return safe.replace(/\/+$/, '');
}

/**
 * Builds the proxied HLS manifest URL routed through the external Cloudflare Worker.
 */
export function buildProxiedHlsUrl(
  proxyBaseUrl: string,
  streamUrl: string,
  referer?: string,
): string {
  const normalizedBase = proxyBaseUrl.replace(/\/+$/, '');
  const params = new URLSearchParams();
  params.set('url', streamUrl);
  if (referer) {
    params.set('referer', referer);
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
