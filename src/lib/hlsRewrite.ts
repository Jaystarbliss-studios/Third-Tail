import { validatePublicHttpUrl } from './urlSecurity';

/**
 * Checks whether an upstream URL or Content-Type header represents an HLS M3U8 playlist manifest.
 */
export function isHlsManifestResponse(
  url: URL,
  contentType: string | null | undefined,
): boolean {
  const ct = (contentType || '').toLowerCase();
  if (
    ct.includes('mpegurl') ||
    ct.includes('vnd.apple.mpegurl') ||
    ct.includes('x-mpegurl')
  ) {
    return true;
  }
  const pathname = url.pathname.toLowerCase();
  return pathname.endsWith('.m3u8') || pathname.endsWith('.m3u');
}

/**
 * Checks whether response text looks like an HLS M3U8 manifest even when an upstream
 * host omits `.m3u8` from the URL or sends a generic `text/plain` Content-Type.
 */
export function looksLikeHlsManifestText(text: string): boolean {
  const trimmed = text.trimStart();
  return trimmed.startsWith('#EXTM3U');
}

/**
 * Builds a proxied URL for either a same-origin path (`/api/hls-proxy`)
 * or an external Cloudflare Worker base URL (`https://proxy.example.workers.dev`).
 */
export function buildRelayTargetUrl(
  relayBase: string,
  targetUrl: string,
  optionalReferer?: string | null,
  optionalUserAgent?: string | null,
): string {
  const cleanBase = relayBase.replace(/\/+$/, '');
  const params = new URLSearchParams();
  params.set('url', targetUrl);
  if (optionalReferer) {
    params.set('referer', optionalReferer);
  }
  if (optionalUserAgent) {
    params.set('ua', optionalUserAgent);
  }
  if (cleanBase.startsWith('/')) {
    return `${cleanBase}?${params.toString()}`;
  }
  return `${cleanBase}/?${params.toString()}`;
}

/**
 * Rewrites every media segment URI, nested playlist URI, and `URI="..."` attribute
 * inside `#EXT-X-KEY`, `#EXT-X-MEDIA`, `#EXT-X-MAP`, `#EXT-X-I-FRAME-STREAM-INF`, etc.
 * relative to the final resolved upstream URL so every subsequent request stays on the CORS relay.
 * Rejects unsafe/private targets so a malicious manifest cannot coerce internal SSRF fetches.
 */
export function rewriteHlsManifest(
  manifestText: string,
  finalUpstreamUrl: URL,
  relayBase: string,
  optionalReferer?: string | null,
  optionalUserAgent?: string | null,
): string {
  const lines = manifestText.split(/\r?\n/);

  const rewritten = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;

    if (trimmed.startsWith('#')) {
      if (!trimmed.includes('URI="')) return line;
      return line.replace(/URI="([^"]+)"/g, (fullMatch, rawAttrUri: string) => {
        try {
          const resolved = new URL(rawAttrUri, finalUpstreamUrl).toString();
          const safe = validatePublicHttpUrl(resolved);
          if (!safe.ok) return fullMatch;
          const proxied = buildRelayTargetUrl(
            relayBase,
            safe.url.toString(),
            optionalReferer,
            optionalUserAgent,
          );
          return `URI="${proxied}"`;
        } catch {
          return fullMatch;
        }
      });
    }

    try {
      const resolved = new URL(trimmed, finalUpstreamUrl).toString();
      const safe = validatePublicHttpUrl(resolved);
      if (!safe.ok) return line;
      return buildRelayTargetUrl(
        relayBase,
        safe.url.toString(),
        optionalReferer,
        optionalUserAgent,
      );
    } catch {
      return line;
    }
  });

  return rewritten.join('\n');
}
