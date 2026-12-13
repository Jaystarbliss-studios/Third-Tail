/**
 * Shared URL validation and SSRF protection utilities.
 * Allows only public http: and https: URLs (preferring https: by default) and blocks
 * localhost, loopback, link-local, metadata, and RFC1918/ULA private network ranges.
 */

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
]);

/**
 * Checks whether an IPv4 or IPv6 literal falls in loopback, private, link-local, or reserved space.
 */
export function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = ipRaw.trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (ip.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(ip.slice('::ffff:'.length));
  }

  // IPv4 literal check
  const v4Match = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4Match) {
    const octets = v4Match.slice(1).map((n) => Number.parseInt(n, 10));
    if (octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) {
      return true;
    }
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

  // IPv6 literal check
  if (ip.includes(':')) {
    if (ip === '::' || ip === '::1' || ip === '0:0:0:0:0:0:0:1') return true;
    // Unique local fc00::/7 (fc.. or fd..)
    if (/^f[cd][0-9a-f]{2}:/i.test(ip)) return true;
    // Link-local fe80::/10 (fe80..febf)
    if (/^fe[89ab][0-9a-f]:/i.test(ip)) return true;
    // Multicast ff00::/8
    if (/^ff[0-9a-f]{2}:/i.test(ip)) return true;
    return false;
  }

  return false;
}

/**
 * Validates that a string is a safe public http(s) URL suitable for server-side fetching.
 * If a scheme is omitted and `preferHttps` is enabled, prefixes `https://` cleanly.
 */
export function validatePublicHttpUrl(
  rawUrl: string,
  options: { preferHttps?: boolean } = {},
): { ok: true; url: URL } | { ok: false; reason: string } {
  let trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, reason: 'Please enter a valid URL.' };
  }

  if (options.preferHttps && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'URL format is invalid. Use an https:// or http:// address.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'Only https:// and http:// URLs are permitted.' };
  }

  // Block embedded URL credentials in playlist URLs (user:pass@host)
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'URLs must not embed credentials in the hostname.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    return { ok: false, reason: 'URL must include a hostname.' };
  }

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return { ok: false, reason: 'Local or private network addresses are blocked for security.' };
  }

  // Block numeric/hex IP obfuscation (e.g. http://2130706433 or 0x7f000001)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) {
    return { ok: false, reason: 'Numeric IP shortcuts are not permitted.' };
  }

  if (isPrivateOrReservedIp(host)) {
    return { ok: false, reason: 'Private, loopback, or link-local IP addresses are blocked.' };
  }

  return { ok: true, url: parsed };
}

/**
 * Sanitizes an external URL (e.g. logo, channel link, or stream URL) for safe browser usage.
 * Strictly blocks javascript:, data:, vbscript:, and other non-HTTP(S) schemes.
 */
export function sanitizeMediaUrl(rawUrl: string | undefined | null): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}
