import type { Channel, DirectoryCategory, SavedPlaylist } from '../types/channel';

export const DIRECTORY_CATEGORIES: DirectoryCategory[] = [
  'Featured',
  'Sports',
  'Documentary',
  'News',
  'Kids',
  'Animation',
  'Movies',
  'Custom',
];

export const MAX_RECENTLY_WATCHED = 8;

export const STORAGE_KEYS = {
  favorites: 'third_tail_favorites_v1',
  recentlyWatched: 'third_tail_recent_v1',
  customM3uChannels: 'third_tail_custom_channels_v1',
  savedM3uPlaylists: 'third_tail_playlists_v1',
} as const;

/**
 * Filters a list of channels by search query and optional favorites view.
 */
export function filterChannels(params: {
  channels: Channel[];
  view: 'discover' | 'favorites';
  category: DirectoryCategory;
  query: string;
  favoriteIds: Set<string>;
  /** When true, `channels` is already scoped to the active dynamic category feed */
  preScopedCategory?: boolean;
}): Channel[] {
  const {
    channels,
    view,
    category,
    query,
    favoriteIds,
    preScopedCategory = false,
  } = params;
  const normalizedQuery = query.trim().toLowerCase();

  return channels.filter((channel) => {
    if (view === 'favorites' && !favoriteIds.has(channel.id)) {
      return false;
    }

    if (view === 'discover' && !preScopedCategory) {
      if (category === 'Featured' && !channel.featured) {
        return false;
      } else if (category === 'Custom' && !channel.playlistId) {
        return false;
      } else if (
        category !== 'Featured' &&
        category !== 'Custom' &&
        channel.category !== category
      ) {
        return false;
      }
    }

    if (normalizedQuery) {
      const haystack = [
        channel.name,
        channel.category,
        channel.sourceType,
        channel.network ?? '',
        channel.groupTitle ?? '',
        channel.countryName ?? '',
        channel.description ?? '',
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(normalizedQuery)) {
        return false;
      }
    }

    return true;
  });
}

/**
 * Prepends a channel ID to the Recently Watched list, deduplicating and capping at MAX_RECENTLY_WATCHED (8).
 */
export function recordRecentlyWatched(
  currentIds: string[],
  channelId: string,
  maxItems: number = MAX_RECENTLY_WATCHED,
): string[] {
  if (!channelId) return currentIds;
  const next = [channelId, ...currentIds.filter((id) => id !== channelId)];
  return next.slice(0, maxItems);
}

/**
 * Strips any ephemeral Xtream entries before saving playlists or channels to localStorage.
 */
export function filterPersistableM3uChannels(channels: Channel[]): Channel[] {
  return channels.filter((ch) => ch.ephemeralSource !== 'xtream');
}

export function filterPersistableM3uPlaylists(playlists: SavedPlaylist[]): SavedPlaylist[] {
  return playlists.filter((pl) => pl.sourceType === 'm3u');
}

/**
 * Safely parses JSON from localStorage without throwing on corrupted data.
 */
export function safeReadStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function safeWriteStorage<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota exceeded or private-browsing storage errors
  }
}

/**
 * Merges newly imported M3U channels for a playlist ID, replacing any prior channels from that same playlist ID.
 */
export function mergeImportedPlaylist(params: {
  existingChannels: Channel[];
  existingPlaylists: SavedPlaylist[];
  newPlaylist: SavedPlaylist;
  newChannels: Channel[];
}): { channels: Channel[]; playlists: SavedPlaylist[] } {
  const { existingChannels, existingPlaylists, newPlaylist, newChannels } = params;
  const filteredChannels = existingChannels.filter(
    (c) => c.playlistId !== newPlaylist.id,
  );
  const filteredPlaylists = existingPlaylists.filter(
    (p) => p.id !== newPlaylist.id,
  );
  return {
    channels: [...newChannels, ...filteredChannels],
    playlists: [newPlaylist, ...filteredPlaylists],
  };
}
