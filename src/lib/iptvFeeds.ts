import type { Channel, ChannelCategory } from '../types/channel';

export type DynamicFeedKey =
  | 'sports'
  | 'documentary'
  | 'news'
  | 'kids'
  | 'animation'
  | 'movies';

export interface IptvFeedDefinition {
  key: DynamicFeedKey;
  label: ChannelCategory;
  url: string;
}

export const IPTV_CATEGORY_FEEDS: Record<DynamicFeedKey, IptvFeedDefinition> = {
  sports: {
    key: 'sports',
    label: 'Sports',
    url: 'https://iptv-org.github.io/iptv/categories/sports.m3u',
  },
  documentary: {
    key: 'documentary',
    label: 'Documentary',
    url: 'https://iptv-org.github.io/iptv/categories/documentary.m3u',
  },
  news: {
    key: 'news',
    label: 'News',
    url: 'https://iptv-org.github.io/iptv/categories/news.m3u',
  },
  kids: {
    key: 'kids',
    label: 'Kids',
    url: 'https://iptv-org.github.io/iptv/categories/kids.m3u',
  },
  animation: {
    key: 'animation',
    label: 'Animation',
    url: 'https://iptv-org.github.io/iptv/categories/animation.m3u',
  },
  movies: {
    key: 'movies',
    label: 'Movies',
    url: 'https://iptv-org.github.io/iptv/categories/movies.m3u',
  },
};

export function isDynamicFeedKey(value: string): value is DynamicFeedKey {
  return value in IPTV_CATEGORY_FEEDS;
}

export function categoryToFeedKey(category: string): DynamicFeedKey | null {
  const lower = category.toLowerCase();
  return isDynamicFeedKey(lower) ? lower : null;
}

const GEO_BLOCKED_PATTERN = /\[geo-blocked\]/i;
const NOT_24_7_PATTERN = /\[not 24\/7\]/i;

export function isGeoBlockedChannel(name: string): boolean {
  return GEO_BLOCKED_PATTERN.test(name);
}

export function isNot247Channel(name: string): boolean {
  return NOT_24_7_PATTERN.test(name);
}

/**
 * Checks whether an iptv-org channel name is flagged as geo-blocked or intermittent.
 */
export function isGeoBlockedOrIntermittentChannel(name: string): boolean {
  return isGeoBlockedChannel(name) || isNot247Channel(name);
}

/**
 * Removes `[Geo-blocked]` markers from a channel name cleanly without mangling spacing.
 */
export function stripGeoBlockedLabel(name: string): string {
  return name
    .replace(/\s*\[geo-blocked\]\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const REGION_DISPLAY_NAMES =
  typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
    ? new Intl.DisplayNames(['en'], { type: 'region' })
    : null;

/**
 * Normalizes a 2-letter ISO region code (mapping common IPTV alias `UK` -> `GB`).
 */
export function normalizeCountryCode(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(cleaned)) return undefined;
  return cleaned === 'UK' ? 'GB' : cleaned;
}

/**
 * Extracts a 2-letter ISO country code from `tvg-country` or `tvg-id`
 * (matching `/\.([a-z]{2})(?:@|$)/i`, e.g. `.us`, `.uk`, `.ca`, `.de`, `.fr`, `.au`, `.jp`).
 */
export function extractCountryCode(
  tvgId?: string | null,
  tvgCountry?: string | null,
): string | undefined {
  if (tvgCountry) {
    const firstPart = tvgCountry.split(/[;,\s/]+/)[0];
    const fromAttr = normalizeCountryCode(firstPart);
    if (fromAttr) return fromAttr;
  }

  if (tvgId) {
    const match = tvgId.trim().match(/\.([a-z]{2})(?:@|$)/i);
    if (match?.[1]) {
      return normalizeCountryCode(match[1]);
    }
  }

  return undefined;
}

/**
 * Converts a 2-letter ISO country code into an English display name via Intl.DisplayNames,
 * falling back to `'Unknown Region'` if missing or invalid.
 */
export function resolveCountryName(countryCode?: string | null): string {
  const code = normalizeCountryCode(countryCode);
  if (!code) return 'Unknown Region';

  if (REGION_DISPLAY_NAMES) {
    try {
      const display = REGION_DISPLAY_NAMES.of(code);
      if (display && display.toUpperCase() !== code) {
        return display;
      }
    } catch {
      // Fall back below
    }
  }

  return 'Unknown Region';
}

export interface SplitCategoryFeedResult {
  channels: Channel[];
  geoRestrictedChannels: Channel[];
}

/**
 * Splits parsed iptv-org category channels into globally playable `channels`
 * and `geoRestrictedChannels`:
 * - Skips `[Not 24/7]` and broken/local entries.
 * - Tags `[Geo-blocked]` streams with `isGeoRestricted: true` and cleans `[Geo-blocked]` from the display name.
 * - Extracts `countryCode` and `countryName` from `tvgId` / existing metadata.
 * - Deduplicates by stream URL, prioritizes HTTPS ahead of HTTP, and caps each bucket at `limit`.
 */
export function curateCategoryFeedChannelsSplit(
  channels: Channel[],
  targetCategory: ChannelCategory,
  limit: number = 100,
): SplitCategoryFeedResult {
  const seenUrls = new Set<string>();
  const globalHttps: Channel[] = [];
  const globalHttp: Channel[] = [];
  const geoHttps: Channel[] = [];
  const geoHttp: Channel[] = [];

  for (const ch of channels) {
    const url = ch.streamUrl?.trim();
    const rawName = ch.name?.trim();
    if (!url || !rawName) continue;

    // Always skip intermittent [Not 24/7] channels
    if (isNot247Channel(rawName)) {
      continue;
    }

    // Exclude obvious non-HLS broken entries or placeholder local hosts
    const lowerUrl = url.toLowerCase();
    if (
      lowerUrl.includes('localhost') ||
      lowerUrl.includes('127.0.0.1') ||
      lowerUrl.endsWith('.jpg') ||
      lowerUrl.endsWith('.png')
    ) {
      continue;
    }

    if (seenUrls.has(url)) continue;
    seenUrls.add(url);

    const isGeoRestricted = Boolean(ch.isGeoRestricted || isGeoBlockedChannel(rawName));
    const cleanName = stripGeoBlockedLabel(rawName) || rawName;
    const countryCode = ch.countryCode || extractCountryCode(ch.tvgId);
    const countryName =
      ch.countryName && ch.countryName !== 'Unknown Region'
        ? ch.countryName
        : resolveCountryName(countryCode);

    const normalized: Channel = {
      ...ch,
      name: cleanName,
      category: targetCategory,
      sourceType: 'Live HLS',
      network: ch.groupTitle || `IPTV-Org · ${targetCategory}`,
      tvgId: ch.tvgId,
      isGeoRestricted,
      countryCode,
      countryName,
    };

    const isHttps = lowerUrl.startsWith('https://');
    const isHttp = lowerUrl.startsWith('http://');
    if (!isHttps && !isHttp) continue;

    if (isGeoRestricted) {
      if (isHttps) geoHttps.push(normalized);
      else geoHttp.push(normalized);
    } else {
      if (isHttps) globalHttps.push(normalized);
      else globalHttp.push(normalized);
    }
  }

  return {
    channels: [...globalHttps, ...globalHttp].slice(0, limit),
    geoRestrictedChannels: [...geoHttps, ...geoHttp].slice(0, limit),
  };
}

/**
 * Convenience wrapper returning only globally playable channels for a category.
 */
export function curateCategoryFeedChannels(
  channels: Channel[],
  targetCategory: ChannelCategory,
  limit: number = 100,
): Channel[] {
  return curateCategoryFeedChannelsSplit(channels, targetCategory, limit).channels;
}

export interface CountryFilterBucket {
  countryName: string;
  countryCode?: string;
  count: number;
}

/**
 * Aggregates unique countries in `geoRestrictedChannels`, sorted by descending channel count
 * (with `'Unknown Region'` placed last).
 */
export function buildCountryFilterBuckets(
  channels: Channel[],
): CountryFilterBucket[] {
  const map = new Map<string, CountryFilterBucket>();

  for (const ch of channels) {
    const name = ch.countryName || 'Unknown Region';
    const existing = map.get(name);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(name, {
        countryName: name,
        countryCode: ch.countryCode,
        count: 1,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.countryName === 'Unknown Region') return 1;
    if (b.countryName === 'Unknown Region') return -1;
    if (b.count !== a.count) return b.count - a.count;
    return a.countryName.localeCompare(b.countryName);
  });
}
