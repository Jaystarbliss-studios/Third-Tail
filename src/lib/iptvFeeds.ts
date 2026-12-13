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

const UNRELIABLE_CHANNEL_PATTERN = /\[geo-blocked\]|\[not 24\/7\]/i;

/**
 * Checks whether an iptv-org channel name is flagged as geo-blocked or intermittent.
 */
export function isGeoBlockedOrIntermittentChannel(name: string): boolean {
  return UNRELIABLE_CHANNEL_PATTERN.test(name);
}

/**
 * Filters out geo-blocked / non-24/7 / obviously broken entries, deduplicates by stream URL,
 * preserves `tvgId` for EPG matching, prioritizes HTTPS streams ahead of HTTP streams
 * (keeping HTTP streams so the Cloudflare Worker proxy can upgrade them), and caps at `limit` (default 100).
 */
export function curateCategoryFeedChannels(
  channels: Channel[],
  targetCategory: ChannelCategory,
  limit: number = 100,
): Channel[] {
  const seenUrls = new Set<string>();
  const httpsChannels: Channel[] = [];
  const httpChannels: Channel[] = [];

  for (const ch of channels) {
    const url = ch.streamUrl?.trim();
    const name = ch.name?.trim();
    if (!url || !name) continue;

    // Auto-skip geo-blocked or non-24/7 channels so users don't hit region locks
    if (isGeoBlockedOrIntermittentChannel(name)) {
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

    const normalized: Channel = {
      ...ch,
      category: targetCategory,
      sourceType: 'Live HLS',
      network: ch.groupTitle || `IPTV-Org · ${targetCategory}`,
      tvgId: ch.tvgId,
    };

    if (lowerUrl.startsWith('https://')) {
      httpsChannels.push(normalized);
    } else if (lowerUrl.startsWith('http://')) {
      httpChannels.push(normalized);
    }
  }

  return [...httpsChannels, ...httpChannels].slice(0, limit);
}
