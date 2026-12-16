import { useCallback, useEffect, useMemo, useState } from 'react';
import { LogOut } from 'lucide-react';
import { MilkyBackdrop } from './components/MilkyBackdrop';
import { TopNav, type NavSection } from './components/TopNav';
import { FeaturedHero, FeaturedStrip } from './components/FeaturedStrip';
import { RecentlyWatchedStrip } from './components/RecentlyWatchedStrip';
import {
  ChannelDirectory,
  type DetectedVpnRegionState,
} from './components/ChannelDirectory';
import { PlaylistImporter } from './components/PlaylistImporter';
import { WatchPage } from './components/WatchPage';
import type { SidebarGuideScope } from './components/WatchSidebar';
import { OfflineIndicator } from './components/OfflineIndicator';
import { BUILTIN_CHANNELS } from './lib/channels';
import {
  STORAGE_KEYS,
  filterChannels,
  filterPersistableM3uChannels,
  filterPersistableM3uPlaylists,
  mergeImportedPlaylist,
  recordRecentlyWatched,
  safeReadStorage,
  safeWriteStorage,
} from './lib/channelFilters';
import {
  CHANNEL_NUMBER_RANGES,
  assignChannelNumbers,
  buildCountryBuckets,
  buildLanguageBuckets,
  buildWatchPath,
  findChannelByNumber,
  formatChannelNumber,
  getAdjacentChannel,
  parseAppRoute,
  resolveChannelFromRouteRef,
  type AppRoute,
} from './lib/channelGuide';
import {
  ALL_DYNAMIC_FEED_KEYS,
  buildCountryFilterBuckets,
  categoryToFeedKey,
  normalizeCountryCode,
  resolveCountryName,
  type DynamicFeedKey,
} from './lib/iptvFeeds';
import {
  buildRegionCounts,
  deserializeWorldCatalog,
  matchesWorldRegion,
  type CompactWorldCatalogPayload,
} from './lib/worldCatalog';
import { deserializeFastCatalog } from './lib/fastCatalog';
import { lookupEpgForChannel } from './lib/epgParser';
import {
  CUSTOM_PROXY_STORAGE_KEY,
  SAME_ORIGIN_HLS_RELAY_PATH,
  getConfiguredProxyUrl,
  normalizeProxyBaseUrl,
} from './lib/proxyConfig';
import type {
  Channel,
  ChannelSortOrder,
  DirectoryCategory,
  EpgEntry,
  EpgProgramMap,
  PlayerSourceMode,
  ProxyRelayKind,
  SavedPlaylist,
  WorldRegion,
  XtreamMemorySession,
} from './types/channel';

interface DynamicFeedBucket {
  channels: Channel[];
  geoRestrictedChannels: Channel[];
}

function inferFeedKeyFromChannelNumber(channelRef: string): DynamicFeedKey | null {
  const num = Number.parseInt(channelRef.replace(/\D/g, ''), 10);
  if (!Number.isFinite(num)) return null;
  if (num >= 201 && num < 300) return 'news';
  if (num >= 301 && num < 400) return 'sports';
  if (num >= 401 && num < 500) return 'entertainment';
  if (num >= 501 && num < 600) return 'movies';
  if (num >= 601 && num < 700) return 'documentary';
  if (num >= 701 && num < 750) return 'kids';
  if (num >= 751 && num < 800) return 'animation';
  if (num >= 801 && num < 850) return 'music';
  if (num >= 851 && num < 950) return 'news';
  return null;
}

const BUILTIN_STREAM_URL_SET = new Set(
  BUILTIN_CHANNELS.map((ch) => (ch.streamUrl ?? '').trim().toLowerCase()).filter(
    Boolean,
  ),
);

export default function App() {
  const envProxyUrl = useMemo(() => getConfiguredProxyUrl(), []);
  const [customProxyUrl, setCustomProxyUrl] = useState<string | null>(() => {
    const raw = safeReadStorage<string | null>(CUSTOM_PROXY_STORAGE_KEY, null);
    return normalizeProxyBaseUrl(raw);
  });
  // Optimistically enable same-origin /api/hls-proxy until /api/hls-proxy/status verifies availability
  const [serverRelayAvailable, setServerRelayAvailable] = useState<boolean>(true);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/hls-proxy/status', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled) {
          setServerRelayAvailable(Boolean(data?.available));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setServerRelayAvailable(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const externalWorkerUrl = customProxyUrl || envProxyUrl;
  const proxyBaseUrl: string | null = externalWorkerUrl
    ? externalWorkerUrl
    : serverRelayAvailable
      ? SAME_ORIGIN_HLS_RELAY_PATH
      : null;
  const relayKind: ProxyRelayKind = externalWorkerUrl
    ? 'cloudflare-worker'
    : serverRelayAvailable
      ? 'built-in-server'
      : 'none';

  const handleSaveCustomProxyUrl = useCallback((rawUrl: string) => {
    const trimmed = rawUrl.trim();
    if (!trimmed) {
      setCustomProxyUrl(null);
      safeWriteStorage(CUSTOM_PROXY_STORAGE_KEY, null);
      return { ok: true as const, normalized: null };
    }
    const normalized = normalizeProxyBaseUrl(trimmed);
    if (!normalized || normalized.startsWith('/')) {
      return {
        ok: false as const,
        error: 'Enter a valid https:// Cloudflare Worker URL (e.g. https://your-worker.workers.dev).',
      };
    }
    setCustomProxyUrl(normalized);
    safeWriteStorage(CUSTOM_PROXY_STORAGE_KEY, normalized);
    return { ok: true as const, normalized };
  }, []);

  // Multi-page route state synced with History API ('/' | '/favorites' | '/watch/:channelNumber')
  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined'
      ? parseAppRoute(window.location.pathname)
      : { page: 'browse', section: 'discover' },
  );

  const [navSection, setNavSection] = useState<NavSection>(() =>
    route.page === 'browse' ? route.section : 'discover',
  );
  const [selectedCategory, setSelectedCategory] =
    useState<DirectoryCategory>('All Channels');
  const [selectedRegion, setSelectedRegion] = useState<WorldRegion>('ALL');
  const [selectedLanguage, setSelectedLanguage] = useState<string>('ALL');
  const [selectedCountry, setSelectedCountry] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<ChannelSortOrder>('number');
  const [vpnMode, setVpnMode] = useState(false);
  const [vpnCategory, setVpnCategory] = useState<DynamicFeedKey>('news');
  const [selectedVpnCountry, setSelectedVpnCountry] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [importerOpen, setImporterOpen] = useState(false);

  // Watch Page collapsible sidebar guide state
  const [sidebarScope, setSidebarScope] =
    useState<SidebarGuideScope>('All Channels');
  const [sidebarRegion, setSidebarRegion] = useState<WorldRegion>('ALL');
  const [sidebarLanguage, setSidebarLanguage] = useState<string>('ALL');
  const [sidebarCountry, setSidebarCountry] = useState<string>('ALL');
  const [sidebarSearch, setSidebarSearch] = useState<string>('');

  // Active VPN / IP region detection via external Cloudflare Worker GET /region
  const [detectedRegion, setDetectedRegion] = useState<DetectedVpnRegionState>({
    code: null,
    name: null,
    loading: false,
    configured: Boolean(externalWorkerUrl),
    error: null,
  });

  // Persisted Favorites, Recently Watched, and M3U Playlists ONLY (never Xtream credentials)
  const [favoriteIdsList, setFavoriteIdsList] = useState<string[]>(() =>
    safeReadStorage<string[]>(STORAGE_KEYS.favorites, []),
  );
  const [recentChannelIds, setRecentChannelIds] = useState<string[]>(() =>
    safeReadStorage<string[]>(STORAGE_KEYS.recentlyWatched, []),
  );
  const [customM3uChannels, setCustomM3uChannels] = useState<Channel[]>(() =>
    filterPersistableM3uChannels(
      safeReadStorage<Channel[]>(STORAGE_KEYS.customM3uChannels, []),
    ),
  );
  const [savedM3uPlaylists, setSavedM3uPlaylists] = useState<SavedPlaylist[]>(
    () =>
      filterPersistableM3uPlaylists(
        safeReadStorage<SavedPlaylist[]>(STORAGE_KEYS.savedM3uPlaylists, []),
      ),
  );

  // Active Xtream Codes session lives strictly in React memory
  const [xtreamSession, setXtreamSession] =
    useState<XtreamMemorySession | null>(null);

  // Client-side cache of fetched iptv-org dynamic live category feeds (split into global & geo-restricted)
  const [dynamicFeeds, setDynamicFeeds] = useState<
    Partial<Record<DynamicFeedKey, DynamicFeedBucket>>
  >({});
  // Full global + African + Nigerian live TV catalog (thousands of channels)
  const [worldChannels, setWorldChannels] = useState<Channel[]>([]);
  const [worldLoading, setWorldLoading] = useState<boolean>(true);
  // Global 24/7 FAST & themed channel catalogs (Pluto TV, Samsung TV Plus, Roku, Tubi, Free-TV)
  const [fastChannels, setFastChannels] = useState<Channel[]>([]);
  const [fastLoading, setFastLoading] = useState<boolean>(true);
  const [allFeedsLoading, setAllFeedsLoading] = useState<boolean>(true);
  const [allFeedsLoaded, setAllFeedsLoaded] = useState<boolean>(false);
  const [allFeedsRetryToken, setAllFeedsRetryToken] = useState<number>(0);
  const [loadingFeedKey, setLoadingFeedKey] = useState<DynamicFeedKey | null>(
    null,
  );
  const [feedError, setFeedError] = useState<string | null>(null);
  const [feedRetryToken, setFeedRetryToken] = useState(0);

  const [activeChannelId, setActiveChannelId] = useState<string>(() => {
    if (route.page === 'watch') {
      const matched = resolveChannelFromRouteRef(BUILTIN_CHANNELS, route.channelRef);
      if (matched) return matched.id;
    }
    return BUILTIN_CHANNELS[0].id;
  });
  const [activePlayerMode, setActivePlayerMode] =
    useState<PlayerSourceMode>('direct');
  const [epgPrograms, setEpgPrograms] = useState<EpgProgramMap>({});
  const [xtreamEpgCache, setXtreamEpgCache] = useState<Record<string, EpgEntry>>(
    {},
  );
  const [isLoadingXtreamEpg, setIsLoadingXtreamEpg] = useState(false);

  const detectVpnRegion = useCallback(async () => {
    if (!externalWorkerUrl) {
      setDetectedRegion({
        code: null,
        name: null,
        loading: false,
        configured: false,
        error: null,
      });
      return;
    }

    setDetectedRegion((prev) => ({
      ...prev,
      loading: true,
      configured: true,
      error: null,
    }));

    try {
      const res = await fetch(`${externalWorkerUrl}/region`, {
        method: 'GET',
        cache: 'no-store',
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      const normalized = normalizeCountryCode(
        typeof data?.countryCode === 'string' ? data.countryCode : null,
      );
      setDetectedRegion({
        code: normalized ?? null,
        name: normalized ? resolveCountryName(normalized) : 'Unknown Region',
        loading: false,
        configured: true,
        error: null,
      });
    } catch {
      setDetectedRegion({
        code: null,
        name: null,
        loading: false,
        configured: true,
        error: 'Unable to detect region',
      });
    }
  }, [externalWorkerUrl]);

  // Auto-detect active VPN / IP region whenever entering VPN / Region-Locked mode
  useEffect(() => {
    if (route.page === 'browse' && navSection === 'discover' && vpnMode) {
      void detectVpnRegion();
    }
  }, [route.page, navSection, vpnMode, detectVpnRegion]);

  // Fetch optional lightweight XMLTV Now Playing & Up Next EPG data once on mount
  useEffect(() => {
    let cancelled = false;
    fetch('/api/epg')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (
          !cancelled &&
          data &&
          data.programs &&
          typeof data.programs === 'object'
        ) {
          setEpgPrograms(data.programs as EpgProgramMap);
        }
      })
      .catch(() => {
        // Optional EPG — degrade silently when not configured or unreachable
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Immediately load ALL live channel directories on first paint so 3-digit channel dialing,
  // global search, and multi-language browsing work instantaneously without visiting tabs first.
  useEffect(() => {
    let cancelled = false;
    setAllFeedsLoading(true);
    setFeedError(null);

    fetch('/api/all-channels')
      .then(async (res) => {
        const contentType = res.headers.get('content-type') || '';
        const data = contentType.includes('application/json')
          ? await res.json()
          : null;
        if (!res.ok || !data) {
          throw new Error(
            data?.error ||
              `Live channel directory service unavailable (HTTP ${res.status}).`,
          );
        }
        if (cancelled || !data?.feeds || typeof data.feeds !== 'object') {
          return;
        }

        const nextFeeds: Partial<Record<DynamicFeedKey, DynamicFeedBucket>> = {};
        const seenGlobalUrls = new Set<string>(BUILTIN_STREAM_URL_SET);
        const seenGeoUrls = new Set<string>();
        let nextGeoNumber = CHANNEL_NUMBER_RANGES.geo;

        for (const key of ALL_DYNAMIC_FEED_KEYS) {
          const entry = data.feeds[key];
          if (!entry || !Array.isArray(entry.channels)) continue;

          const dedupedGlobal = (entry.channels as Channel[]).filter((ch) => {
            const urlKey = (ch.streamUrl ?? '').trim().toLowerCase();
            if (!urlKey || seenGlobalUrls.has(urlKey)) return false;
            seenGlobalUrls.add(urlKey);
            return true;
          });

          const numberedGlobal = assignChannelNumbers(
            dedupedGlobal,
            CHANNEL_NUMBER_RANGES[key],
          );

          const rawGeo = Array.isArray(entry.geoRestrictedChannels)
            ? (entry.geoRestrictedChannels as Channel[])
            : [];
          const dedupedGeo = rawGeo.filter((ch) => {
            const urlKey = (ch.streamUrl ?? '').trim().toLowerCase();
            if (!urlKey || seenGeoUrls.has(urlKey)) return false;
            seenGeoUrls.add(urlKey);
            return true;
          });
          const numberedGeo = assignChannelNumbers(dedupedGeo, nextGeoNumber);
          nextGeoNumber += numberedGeo.length;

          nextFeeds[key] = {
            channels: numberedGlobal,
            geoRestrictedChannels: numberedGeo,
          };
        }

        setDynamicFeeds(nextFeeds);
      })
      .catch((err) => {
        if (!cancelled) {
          setFeedError(
            err instanceof Error
              ? err.message
              : 'Could not reach the live channel directory.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setAllFeedsLoading(false);
          setAllFeedsLoaded(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [allFeedsRetryToken]);

  // Load the full Nigerian, African & Worldwide catalog (thousands of live HLS channels) in parallel
  useEffect(() => {
    let cancelled = false;
    setWorldLoading(true);

    fetch('/api/world-channels')
      .then(async (res) => {
        const contentType = res.headers.get('content-type') || '';
        const data = contentType.includes('application/json')
          ? ((await res.json()) as CompactWorldCatalogPayload)
          : null;
        if (!res.ok || !data || !Array.isArray(data.rows)) {
          return;
        }
        if (!cancelled) {
          setWorldChannels(
            deserializeWorldCatalog(data, CHANNEL_NUMBER_RANGES.world),
          );
        }
      })
      .catch(() => {
        // Degrade gracefully to built-in + category feeds if global index is temporarily unreachable
      })
      .finally(() => {
        if (!cancelled) {
          setWorldLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [allFeedsRetryToken]);

  // Load 24/7 FAST & themed catalogs (Pluto TV Global, Samsung TV Plus Global, Roku, Tubi, Free-TV) in parallel
  useEffect(() => {
    let cancelled = false;
    setFastLoading(true);

    fetch('/api/fast-channels')
      .then(async (res) => {
        const contentType = res.headers.get('content-type') || '';
        const data = contentType.includes('application/json')
          ? ((await res.json()) as CompactWorldCatalogPayload)
          : null;
        if (!res.ok || !data || !Array.isArray(data.rows)) {
          return;
        }
        if (!cancelled) {
          setFastChannels(
            deserializeFastCatalog(data, CHANNEL_NUMBER_RANGES.fast),
          );
        }
      })
      .catch(() => {
        // Degrade gracefully if FAST catalog is temporarily unreachable
      })
      .finally(() => {
        if (!cancelled) {
          setFastLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [allFeedsRetryToken]);

  // Determine which dynamic feed key is active if a user explicitly retries a failed category
  const activeFeedKey: DynamicFeedKey | null = useMemo(() => {
    if (route.page === 'watch') {
      if (sidebarScope === 'Geo-Restricted') {
        return vpnCategory;
      }
      if (
        sidebarScope !== 'All Channels' &&
        sidebarScope !== 'Featured' &&
        sidebarScope !== 'Favorites' &&
        sidebarScope !== 'Custom'
      ) {
        const key = categoryToFeedKey(sidebarScope);
        if (key) return key;
      }
      return inferFeedKeyFromChannelNumber(route.channelRef);
    }

    if (navSection === 'discover') {
      return vpnMode ? vpnCategory : categoryToFeedKey(selectedCategory);
    }

    return null;
  }, [route, sidebarScope, vpnCategory, navSection, vpnMode, selectedCategory]);

  const isActiveFeedLoaded = Boolean(activeFeedKey && dynamicFeeds[activeFeedKey]);

  // Fallback per-category loader only if the initial bulk load finished without this specific feed (or on manual retry)
  useEffect(() => {
    if (!allFeedsLoaded || !activeFeedKey) {
      return;
    }
    if (isActiveFeedLoaded && feedRetryToken === 0) {
      setFeedError(null);
      return;
    }

    let cancelled = false;
    setLoadingFeedKey(activeFeedKey);
    setFeedError(null);

    fetch(`/api/category-feed?category=${encodeURIComponent(activeFeedKey)}`)
      .then(async (res) => {
        const contentType = res.headers.get('content-type') || '';
        const data = contentType.includes('application/json')
          ? await res.json()
          : null;
        if (!res.ok || !data) {
          throw new Error(
            data?.error ||
              `Category feed service unavailable (HTTP ${res.status}).`,
          );
        }
        if (!cancelled && Array.isArray(data.channels)) {
          const rangeStart = CHANNEL_NUMBER_RANGES[activeFeedKey];
          const dedupedGlobal = (data.channels as Channel[]).filter((ch) => {
            const urlKey = (ch.streamUrl ?? '').trim().toLowerCase();
            return Boolean(urlKey) && !BUILTIN_STREAM_URL_SET.has(urlKey);
          });
          const numberedGlobal = assignChannelNumbers(
            dedupedGlobal,
            rangeStart,
          );
          const numberedGeo = Array.isArray(data.geoRestrictedChannels)
            ? assignChannelNumbers(
                data.geoRestrictedChannels as Channel[],
                CHANNEL_NUMBER_RANGES.geo,
              )
            : [];
          setDynamicFeeds((prev) => ({
            ...prev,
            [activeFeedKey]: {
              channels: numberedGlobal,
              geoRestrictedChannels: numberedGeo,
            },
          }));
          if (feedRetryToken !== 0) {
            setFeedRetryToken(0);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setFeedError(
            err instanceof Error
              ? err.message
              : 'Could not reach the category directory.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingFeedKey((curr) => (curr === activeFeedKey ? null : curr));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [allFeedsLoaded, activeFeedKey, feedRetryToken, isActiveFeedLoaded]);

  // Persist non-sensitive client data to localStorage
  useEffect(() => {
    safeWriteStorage(STORAGE_KEYS.favorites, favoriteIdsList);
  }, [favoriteIdsList]);

  useEffect(() => {
    safeWriteStorage(STORAGE_KEYS.recentlyWatched, recentChannelIds);
  }, [recentChannelIds]);

  useEffect(() => {
    safeWriteStorage(
      STORAGE_KEYS.customM3uChannels,
      filterPersistableM3uChannels(customM3uChannels),
    );
  }, [customM3uChannels]);

  useEffect(() => {
    safeWriteStorage(
      STORAGE_KEYS.savedM3uPlaylists,
      filterPersistableM3uPlaylists(savedM3uPlaylists),
    );
  }, [savedM3uPlaylists]);

  const favoriteIds = useMemo(
    () => new Set(favoriteIdsList),
    [favoriteIdsList],
  );

  const customAllChannels = useMemo(
    () =>
      assignChannelNumbers(
        [...(xtreamSession?.channels ?? []), ...customM3uChannels],
        CHANNEL_NUMBER_RANGES.custom,
      ),
    [xtreamSession, customM3uChannels],
  );

  // Deduplicated world channels that aren't already in BUILTIN_CHANNELS or the 8 curated category feeds
  const dedupedWorldChannels = useMemo(() => {
    if (worldChannels.length === 0) return [];
    const seenUrls = new Set<string>(BUILTIN_STREAM_URL_SET);
    for (const key of ALL_DYNAMIC_FEED_KEYS) {
      const bucket = dynamicFeeds[key];
      if (!bucket) continue;
      for (const ch of bucket.channels) {
        const urlKey = (ch.streamUrl ?? '').trim().toLowerCase();
        if (urlKey) seenUrls.add(urlKey);
      }
    }
    return worldChannels.filter((ch) => {
      const urlKey = (ch.streamUrl ?? '').trim().toLowerCase();
      if (!urlKey || seenUrls.has(urlKey)) return false;
      seenUrls.add(urlKey);
      return true;
    });
  }, [worldChannels, dynamicFeeds]);

  // Deduplicated FAST 24/7 channels that aren't already in built-in, category, or world catalogs
  const dedupedFastChannels = useMemo(() => {
    if (fastChannels.length === 0) return [];
    const seenUrls = new Set<string>(BUILTIN_STREAM_URL_SET);
    for (const key of ALL_DYNAMIC_FEED_KEYS) {
      const bucket = dynamicFeeds[key];
      if (!bucket) continue;
      for (const ch of bucket.channels) {
        const urlKey = (ch.streamUrl ?? '').trim().toLowerCase();
        if (urlKey) seenUrls.add(urlKey);
      }
    }
    for (const ch of dedupedWorldChannels) {
      const urlKey = (ch.streamUrl ?? '').trim().toLowerCase();
      if (urlKey) seenUrls.add(urlKey);
    }
    return fastChannels.filter((ch) => {
      const urlKey = (ch.streamUrl ?? '').trim().toLowerCase();
      if (!urlKey || seenUrls.has(urlKey)) return false;
      seenUrls.add(urlKey);
      return true;
    });
  }, [fastChannels, dynamicFeeds, dedupedWorldChannels]);

  // All globally playable channels in canonical channel order (Featured + live categories + Full World + 24/7 FAST + Custom)
  const allGlobalChannels = useMemo(() => {
    const map = new Map<string, Channel>();
    for (const ch of BUILTIN_CHANNELS) map.set(ch.id, ch);
    for (const key of ALL_DYNAMIC_FEED_KEYS) {
      const bucket = dynamicFeeds[key];
      if (!bucket) continue;
      for (const ch of bucket.channels) map.set(ch.id, ch);
    }
    for (const ch of dedupedWorldChannels) map.set(ch.id, ch);
    for (const ch of dedupedFastChannels) map.set(ch.id, ch);
    for (const ch of customAllChannels) map.set(ch.id, ch);
    return Array.from(map.values());
  }, [dynamicFeeds, dedupedWorldChannels, dedupedFastChannels, customAllChannels]);

  const allGeoChannels = useMemo(() => {
    const map = new Map<string, Channel>();
    for (const key of ALL_DYNAMIC_FEED_KEYS) {
      const bucket = dynamicFeeds[key];
      if (!bucket) continue;
      for (const ch of bucket.geoRestrictedChannels) map.set(ch.id, ch);
    }
    return Array.from(map.values());
  }, [dynamicFeeds]);

  // Full channel index across Featured, all dynamic feeds, global catalog, geo-restricted, and custom/Xtream
  const numberedKnownChannels = useMemo(() => {
    const map = new Map<string, Channel>();
    for (const ch of allGlobalChannels) map.set(ch.id, ch);
    for (const ch of allGeoChannels) map.set(ch.id, ch);
    return Array.from(map.values());
  }, [allGlobalChannels, allGeoChannels]);

  // Sync browser Back / Forward buttons cleanly with route state
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const parsed = parseAppRoute(window.location.pathname);
      setRoute(parsed);
      if (parsed.page === 'browse') {
        setNavSection(parsed.section);
      } else {
        const found = resolveChannelFromRouteRef(
          numberedKnownChannels,
          parsed.channelRef,
        );
        if (found) {
          setActiveChannelId(found.id);
        }
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [numberedKnownChannels]);

  // Resolve direct deep-link Watch URLs once dynamic feeds finish loading
  useEffect(() => {
    if (route.page !== 'watch') return;
    const resolved = resolveChannelFromRouteRef(
      numberedKnownChannels,
      route.channelRef,
    );
    if (resolved && resolved.id !== activeChannelId) {
      setActiveChannelId(resolved.id);
    }
  }, [route, numberedKnownChannels, activeChannelId]);

  const activeChannel = useMemo(
    () =>
      numberedKnownChannels.find((ch) => ch.id === activeChannelId) ??
      BUILTIN_CHANNELS[0],
    [numberedKnownChannels, activeChannelId],
  );

  // Keep page document title synced to active view / channel
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (route.page === 'watch') {
      document.title = `CH ${formatChannelNumber(activeChannel.channelNumber)} · ${activeChannel.name} — Third Tail`;
    } else if (navSection === 'favorites') {
      document.title = 'Favorites — Third Tail';
    } else {
      document.title = 'Third Tail — Minimalist Hybrid IPTV & Live TV';
    }
  }, [route.page, activeChannel, navSection]);

  // Fetch short EPG via POST /api/xtream/epg when an active in-memory Xtream channel is tuned on Watch Page
  useEffect(() => {
    if (
      route.page !== 'watch' ||
      activeChannel.ephemeralSource !== 'xtream' ||
      !activeChannel.xtreamStreamId ||
      !xtreamSession
    ) {
      setIsLoadingXtreamEpg(false);
      return;
    }

    const cacheKey = `${xtreamSession.playlist.id}:${activeChannel.xtreamStreamId}`;
    if (xtreamEpgCache[cacheKey]) {
      setIsLoadingXtreamEpg(false);
      return;
    }

    let cancelled = false;
    setIsLoadingXtreamEpg(true);

    fetch('/api/xtream/epg', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        serverUrl: xtreamSession.serverUrl,
        username: xtreamSession.username,
        password: xtreamSession.password,
        streamId: activeChannel.xtreamStreamId,
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.entry && typeof data.entry === 'object') {
          setXtreamEpgCache((prev) => ({
            ...prev,
            [cacheKey]: data.entry as EpgEntry,
          }));
        }
      })
      .catch(() => {
        // Optional Xtream EPG — degrade cleanly to "Live Broadcast"
      })
      .finally(() => {
        if (!cancelled) setIsLoadingXtreamEpg(false);
      });

    return () => {
      cancelled = true;
    };
  }, [route.page, activeChannel, xtreamSession, xtreamEpgCache]);

  const activeEpgEntry = useMemo(() => {
    if (
      activeChannel.ephemeralSource === 'xtream' &&
      activeChannel.xtreamStreamId &&
      xtreamSession
    ) {
      const cacheKey = `${xtreamSession.playlist.id}:${activeChannel.xtreamStreamId}`;
      if (xtreamEpgCache[cacheKey]) {
        return xtreamEpgCache[cacheKey];
      }
    }
    return lookupEpgForChannel(epgPrograms, activeChannel);
  }, [activeChannel, xtreamSession, xtreamEpgCache, epgPrograms]);

  const featuredChannels = useMemo(
    () => BUILTIN_CHANNELS.filter((ch) => ch.featured),
    [],
  );

  const recentlyWatchedChannels = useMemo(() => {
    const byId = new Map(numberedKnownChannels.map((ch) => [ch.id, ch]));
    const resolved: Channel[] = [];
    for (const id of recentChannelIds) {
      const found = byId.get(id);
      if (found) resolved.push(found);
    }
    return resolved;
  }, [numberedKnownChannels, recentChannelIds]);

  const categoryCounts = useMemo(() => {
    const counts: Partial<Record<DirectoryCategory, number>> = {
      'All Channels': allGlobalChannels.length,
      Featured: BUILTIN_CHANNELS.length,
      General: 0,
      Custom: customAllChannels.length,
    };
    for (const key of ALL_DYNAMIC_FEED_KEYS) {
      const cap = (key.charAt(0).toUpperCase() + key.slice(1)) as DirectoryCategory;
      counts[cap] = 0;
    }
    for (const ch of allGlobalChannels) {
      if (ch.playlistId) continue;
      const cat = ch.category as DirectoryCategory;
      if (cat !== 'Featured' && cat !== 'Custom') {
        counts[cat] = (counts[cat] ?? 0) + 1;
      }
    }
    return counts;
  }, [allGlobalChannels, customAllChannels.length]);

  const sidebarScopeCounts = useMemo<
    Partial<Record<SidebarGuideScope, number>>
  >(
    () => ({
      ...categoryCounts,
      Favorites: favoriteIdsList.length,
      'Geo-Restricted': allGeoChannels.length,
    }),
    [categoryCounts, favoriteIdsList.length, allGeoChannels.length],
  );

  const activeVpnGeoList = useMemo(
    () => dynamicFeeds[vpnCategory]?.geoRestrictedChannels ?? [],
    [dynamicFeeds, vpnCategory],
  );

  const vpnCountryBuckets = useMemo(
    () => buildCountryFilterBuckets(activeVpnGeoList),
    [activeVpnGeoList],
  );

  const vpnTabCount = useMemo(() => {
    if (vpnMode) {
      const bucket = dynamicFeeds[vpnCategory];
      return bucket ? bucket.geoRestrictedChannels.length : null;
    }
    if (allGeoChannels.length > 0) {
      return allGeoChannels.length;
    }
    return allFeedsLoaded ? 0 : null;
  }, [vpnMode, vpnCategory, dynamicFeeds, allGeoChannels.length, allFeedsLoaded]);

  // Browse directory scope before region/language/country/search filtering
  const currentDirectoryScopeChannels = useMemo(() => {
    if (navSection === 'favorites') {
      return numberedKnownChannels.filter((ch) => favoriteIds.has(ch.id));
    }
    if (vpnMode) {
      return selectedVpnCountry === 'ALL'
        ? activeVpnGeoList
        : activeVpnGeoList.filter((ch) => ch.countryName === selectedVpnCountry);
    }
    if (selectedCategory === 'All Channels') {
      return allGlobalChannels;
    }
    if (selectedCategory === 'Featured') {
      return BUILTIN_CHANNELS;
    }
    if (selectedCategory === 'Custom') {
      return customAllChannels;
    }
    return allGlobalChannels.filter(
      (ch) => !ch.playlistId && ch.category === selectedCategory,
    );
  }, [
    navSection,
    numberedKnownChannels,
    favoriteIds,
    vpnMode,
    selectedVpnCountry,
    activeVpnGeoList,
    selectedCategory,
    allGlobalChannels,
    customAllChannels,
  ]);

  const directoryRegionCounts = useMemo(
    () => buildRegionCounts(currentDirectoryScopeChannels),
    [currentDirectoryScopeChannels],
  );

  const regionScopedDirectoryChannels = useMemo(
    () =>
      selectedRegion === 'ALL' || vpnMode
        ? currentDirectoryScopeChannels
        : currentDirectoryScopeChannels.filter((ch) =>
            matchesWorldRegion(ch, selectedRegion),
          ),
    [currentDirectoryScopeChannels, selectedRegion, vpnMode],
  );

  const languageBuckets = useMemo(
    () => buildLanguageBuckets(regionScopedDirectoryChannels),
    [regionScopedDirectoryChannels],
  );

  const countryBuckets = useMemo(
    () => buildCountryBuckets(regionScopedDirectoryChannels),
    [regionScopedDirectoryChannels],
  );

  const visibleChannels = useMemo(
    () =>
      filterChannels({
        channels: currentDirectoryScopeChannels,
        view: navSection,
        category: selectedCategory,
        query: searchQuery,
        favoriteIds,
        region: vpnMode ? 'ALL' : selectedRegion,
        language: selectedLanguage,
        country: vpnMode ? 'ALL' : selectedCountry,
        sortBy,
        preScopedCategory: true,
      }),
    [
      currentDirectoryScopeChannels,
      navSection,
      selectedCategory,
      searchQuery,
      favoriteIds,
      vpnMode,
      selectedRegion,
      selectedLanguage,
      selectedCountry,
      sortBy,
    ],
  );

  // Watch Page Sidebar channel scope (supports All Channels, Featured, Favorites, all categories, General, Custom, Geo-Restricted)
  const sidebarScopeChannels = useMemo(() => {
    if (sidebarScope === 'All Channels') {
      return allGlobalChannels;
    }
    if (sidebarScope === 'Favorites') {
      return numberedKnownChannels.filter((ch) => favoriteIds.has(ch.id));
    }
    if (sidebarScope === 'Featured') {
      return BUILTIN_CHANNELS;
    }
    if (sidebarScope === 'Custom') {
      return customAllChannels;
    }
    if (sidebarScope === 'Geo-Restricted') {
      return allGeoChannels;
    }
    return allGlobalChannels.filter(
      (ch) => !ch.playlistId && ch.category === sidebarScope,
    );
  }, [
    sidebarScope,
    allGlobalChannels,
    numberedKnownChannels,
    favoriteIds,
    customAllChannels,
    allGeoChannels,
  ]);

  const sidebarRegionCounts = useMemo(
    () => buildRegionCounts(sidebarScopeChannels),
    [sidebarScopeChannels],
  );

  const sidebarRegionScopedChannels = useMemo(
    () =>
      sidebarRegion === 'ALL'
        ? sidebarScopeChannels
        : sidebarScopeChannels.filter((ch) =>
            matchesWorldRegion(ch, sidebarRegion),
          ),
    [sidebarScopeChannels, sidebarRegion],
  );

  const sidebarLanguageBuckets = useMemo(
    () => buildLanguageBuckets(sidebarRegionScopedChannels),
    [sidebarRegionScopedChannels],
  );

  const sidebarCountryBuckets = useMemo(
    () => buildCountryBuckets(sidebarRegionScopedChannels),
    [sidebarRegionScopedChannels],
  );

  const sidebarVisibleChannels = useMemo(
    () =>
      filterChannels({
        channels: sidebarScopeChannels,
        view: sidebarScope === 'Favorites' ? 'favorites' : 'discover',
        category: 'All Channels',
        query: sidebarSearch,
        favoriteIds,
        region: sidebarRegion,
        language: sidebarLanguage,
        country: sidebarCountry,
        sortBy: 'number',
        preScopedCategory: true,
      }),
    [
      sidebarScopeChannels,
      sidebarScope,
      sidebarSearch,
      favoriteIds,
      sidebarRegion,
      sidebarLanguage,
      sidebarCountry,
    ],
  );

  const handleToggleFavorite = (channelId: string) => {
    setFavoriteIdsList((prev) =>
      prev.includes(channelId)
        ? prev.filter((id) => id !== channelId)
        : [...prev, channelId],
    );
  };

  /**
   * Opens a channel seamlessly on its dedicated TV-screen Watch Page (`/watch/:channelNumber`).
   */
  const handleSelectChannel = useCallback((channel: Channel) => {
    setActiveChannelId(channel.id);
    if (channel.ephemeralSource !== 'xtream') {
      setRecentChannelIds((prev) => recordRecentlyWatched(prev, channel.id));
    }

    const watchPath = buildWatchPath(channel);
    const channelRef = watchPath.replace(/^\/watch\//i, '');
    setRoute({ page: 'watch', channelRef });

    if (typeof window !== 'undefined') {
      if (window.location.pathname !== watchPath) {
        window.history.pushState(
          { page: 'watch', channelId: channel.id },
          '',
          watchPath,
        );
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  /**
   * Navigates cleanly to the Browse / Guide home page (`/` or `/favorites`).
   */
  const handleNavigateBrowse = useCallback((section: NavSection) => {
    setNavSection(section);
    setSearchQuery('');
    setRoute({ page: 'browse', section });
    const nextPath = section === 'favorites' ? '/favorites' : '/';
    if (typeof window !== 'undefined') {
      if (window.location.pathname !== nextPath) {
        window.history.pushState({ page: 'browse', section }, '', nextPath);
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const navigationPool = useMemo(() => {
    if (sidebarVisibleChannels.length > 0) return sidebarVisibleChannels;
    if (visibleChannels.length > 0) return visibleChannels;
    return BUILTIN_CHANNELS;
  }, [sidebarVisibleChannels, visibleChannels]);

  const handlePrevChannel = useCallback(() => {
    const prev = getAdjacentChannel(navigationPool, activeChannel.id, 'prev');
    if (prev) handleSelectChannel(prev);
  }, [navigationPool, activeChannel.id, handleSelectChannel]);

  const handleNextChannel = useCallback(() => {
    const next = getAdjacentChannel(navigationPool, activeChannel.id, 'next');
    if (next) handleSelectChannel(next);
  }, [navigationPool, activeChannel.id, handleSelectChannel]);

  const handleTuneChannelNumber = useCallback(
    (digits: string) => {
      const found = findChannelByNumber(numberedKnownChannels, digits);
      if (!found) {
        return {
          ok: false as const,
          error: `Channel ${formatChannelNumber(Number.parseInt(digits, 10))} not found`,
        };
      }
      handleSelectChannel(found);
      return { ok: true as const, channel: found };
    },
    [numberedKnownChannels, handleSelectChannel],
  );

  const handleM3uImportSuccess = (
    newPlaylist: SavedPlaylist,
    newChannels: Channel[],
  ) => {
    const merged = mergeImportedPlaylist({
      existingChannels: customM3uChannels,
      existingPlaylists: savedM3uPlaylists,
      newPlaylist,
      newChannels,
    });
    setCustomM3uChannels(merged.channels);
    setSavedM3uPlaylists(merged.playlists);
    setVpnMode(false);
    setSelectedCategory('Custom');
    setSidebarScope('Custom');
    if (route.page === 'browse') {
      setNavSection('discover');
    }
  };

  const handleXtreamConnected = (session: XtreamMemorySession) => {
    setXtreamSession(session);
    setVpnMode(false);
    setSelectedCategory('Custom');
    setSidebarScope('Custom');
    if (route.page === 'browse') {
      setNavSection('discover');
    }
  };

  const handleDisconnectXtream = () => {
    if (activeChannel.ephemeralSource === 'xtream') {
      setActiveChannelId(BUILTIN_CHANNELS[0].id);
    }
    setXtreamSession(null);
    setXtreamEpgCache({});
  };

  const handleRemoveM3uPlaylist = (playlistId: string) => {
    setSavedM3uPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
    setCustomM3uChannels((prev) => {
      const next = prev.filter((ch) => ch.playlistId !== playlistId);
      if (activeChannel.playlistId === playlistId) {
        setActiveChannelId(BUILTIN_CHANNELS[0].id);
      }
      return next;
    });
  };

  return (
    <div id="top" className="relative isolate min-h-screen bg-[#0B0B0F] text-[#F4F4F5]">
      <MilkyBackdrop />

      {route.page === 'watch' ? (
        <WatchPage
          channel={activeChannel}
          allChannels={numberedKnownChannels}
          sidebarChannels={sidebarVisibleChannels}
          sidebarScope={sidebarScope}
          sidebarScopeCounts={sidebarScopeCounts}
          sidebarRegion={sidebarRegion}
          sidebarRegionCounts={sidebarRegionCounts}
          sidebarLanguage={sidebarLanguage}
          sidebarCountry={sidebarCountry}
          sidebarSearch={sidebarSearch}
          sidebarLanguageBuckets={sidebarLanguageBuckets}
          sidebarCountryBuckets={sidebarCountryBuckets}
          sidebarLoading={Boolean(
            (allFeedsLoading &&
              sidebarScope !== 'All Channels' &&
              sidebarScope !== 'Featured' &&
              sidebarScope !== 'Favorites' &&
              sidebarScope !== 'Custom') ||
              (activeFeedKey && loadingFeedKey === activeFeedKey),
          )}
          sidebarSyncingAll={allFeedsLoading || worldLoading || fastLoading}
          sidebarError={activeFeedKey ? feedError : null}
          proxyBaseUrl={proxyBaseUrl}
          relayKind={relayKind}
          isFavorite={favoriteIds.has(activeChannel.id)}
          favoriteIds={favoriteIds}
          epgEntry={activeEpgEntry}
          epgPrograms={epgPrograms}
          isLoadingXtreamEpg={isLoadingXtreamEpg}
          xtreamSession={xtreamSession}
          hasPrevChannel={navigationPool.length > 1 || BUILTIN_CHANNELS.length > 1}
          hasNextChannel={navigationPool.length > 1 || BUILTIN_CHANNELS.length > 1}
          shortcutsDisabled={importerOpen}
          onBackToGuide={() => handleNavigateBrowse(navSection)}
          onSelectChannel={handleSelectChannel}
          onPrevChannel={handlePrevChannel}
          onNextChannel={handleNextChannel}
          onTuneChannelNumber={handleTuneChannelNumber}
          onToggleFavorite={handleToggleFavorite}
          onSourceModeChange={setActivePlayerMode}
          onSelectSidebarScope={(scope) => {
            setSidebarScope(scope);
            setSidebarRegion('ALL');
            setSidebarLanguage('ALL');
            setSidebarCountry('ALL');
            setSidebarSearch('');
            setFeedRetryToken(0);
          }}
          onSelectSidebarRegion={(region) => {
            setSidebarRegion(region);
            setSidebarCountry('ALL');
            setSidebarLanguage('ALL');
          }}
          onSelectSidebarLanguage={setSidebarLanguage}
          onSelectSidebarCountry={setSidebarCountry}
          onSidebarSearchChange={setSidebarSearch}
          onRetrySidebarFeed={() => {
            if (!allFeedsLoaded || Object.keys(dynamicFeeds).length === 0) {
              setAllFeedsRetryToken((n) => n + 1);
            } else {
              setFeedRetryToken((n) => n + 1);
            }
          }}
          onOpenImporter={() => setImporterOpen(true)}
          onDisconnectXtream={handleDisconnectXtream}
        />
      ) : (
        <>
          <TopNav
            activeSection={navSection}
            favoriteCount={favoriteIdsList.length}
            allChannels={numberedKnownChannels}
            onSelectSection={handleNavigateBrowse}
            onSelectChannel={handleSelectChannel}
            onOpenImporter={() => setImporterOpen(true)}
          />

          <main data-testid="browse-page" className="relative z-10">
            {navSection === 'discover' && (
              <FeaturedHero
                channels={featuredChannels}
                activeChannelId=""
                favoriteIds={favoriteIds}
                onSelectChannel={handleSelectChannel}
                onToggleFavorite={handleToggleFavorite}
              />
            )}

            {/* Active in-memory Xtream session inline disconnect bar when connected */}
            {xtreamSession && (
              <div className="mx-auto mt-6 max-w-7xl px-4 sm:px-6 lg:px-10">
                <div className="flex items-center justify-between gap-3 rounded-md border border-[#D51D45]/35 bg-[#17171E] px-4 py-2.5 text-xs">
                  <span className="truncate text-[#F4F4F5]">
                    In-memory Xtream session active ·{' '}
                    <span className="font-mono text-[#A1A1AA]">
                      {xtreamSession.playlist.sourceLabel}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={handleDisconnectXtream}
                    className="inline-flex shrink-0 items-center gap-1.5 font-medium text-[#D51D45] transition-colors hover:text-[#F02D58]"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Disconnect Xtream Session</span>
                  </button>
                </div>
              </div>
            )}

            <RecentlyWatchedStrip
              channels={recentlyWatchedChannels}
              activeChannelId=""
              onSelectChannel={handleSelectChannel}
              onClearRecent={() => setRecentChannelIds([])}
            />

            {navSection === 'discover' && (
              <FeaturedStrip
                channels={featuredChannels}
                activeChannelId=""
                onSelectChannel={handleSelectChannel}
              />
            )}

            <ChannelDirectory
              view={navSection}
              channels={visibleChannels}
              activeChannelId=""
              activePlayerMode={activePlayerMode}
              activeRelayKind={relayKind}
              activeChannelFallback={activeChannel.fallback}
              selectedCategory={selectedCategory}
              categoryCounts={categoryCounts}
              selectedRegion={selectedRegion}
              regionCounts={directoryRegionCounts}
              languageBuckets={languageBuckets}
              selectedLanguage={selectedLanguage}
              countryBuckets={countryBuckets}
              selectedCountry={selectedCountry}
              sortBy={sortBy}
              vpnMode={vpnMode}
              vpnCategory={vpnCategory}
              vpnTabCount={vpnTabCount}
              vpnCountryBuckets={vpnCountryBuckets}
              vpnTotalInCategory={activeVpnGeoList.length}
              selectedVpnCountry={selectedVpnCountry}
              detectedRegion={detectedRegion}
              epgPrograms={epgPrograms}
              isLoadingCategory={Boolean(
                (allFeedsLoading &&
                  (vpnMode ||
                    (selectedCategory !== 'All Channels' &&
                      selectedCategory !== 'Featured' &&
                      selectedCategory !== 'Custom'))) ||
                  (activeFeedKey && loadingFeedKey === activeFeedKey),
              )}
              isSyncingAllFeeds={allFeedsLoading || worldLoading || fastLoading}
              categoryError={activeFeedKey ? feedError : null}
              searchQuery={searchQuery}
              favoriteIds={favoriteIds}
              onSelectCategory={(cat) => {
                setVpnMode(false);
                setSelectedCategory(cat);
                setSelectedLanguage('ALL');
                setSelectedCountry('ALL');
                const maybeKey = categoryToFeedKey(cat);
                if (maybeKey) {
                  setVpnCategory(maybeKey);
                  setSelectedVpnCountry('ALL');
                }
                setFeedRetryToken(0);
              }}
              onSelectRegion={(region) => {
                setVpnMode(false);
                setSelectedRegion(region);
                setSelectedCountry('ALL');
                setSelectedLanguage('ALL');
              }}
              onSelectLanguage={setSelectedLanguage}
              onSelectCountry={setSelectedCountry}
              onSortChange={setSortBy}
              onEnterVpnMode={() => {
                const currentKey = categoryToFeedKey(selectedCategory);
                if (currentKey) {
                  setVpnCategory(currentKey);
                }
                setSelectedRegion('ALL');
                setSelectedVpnCountry('ALL');
                setSelectedLanguage('ALL');
                setSelectedCountry('ALL');
                setVpnMode(true);
                setFeedRetryToken(0);
              }}
              onSelectVpnCategory={(key) => {
                setVpnCategory(key);
                setSelectedVpnCountry('ALL');
                setSelectedLanguage('ALL');
                setFeedRetryToken(0);
              }}
              onSelectVpnCountry={setSelectedVpnCountry}
              onRefreshRegion={() => void detectVpnRegion()}
              onRetryCategory={() => {
                if (!allFeedsLoaded || Object.keys(dynamicFeeds).length === 0) {
                  setAllFeedsRetryToken((n) => n + 1);
                } else {
                  setFeedRetryToken((n) => n + 1);
                }
              }}
              onSearchChange={setSearchQuery}
              onSelectChannel={handleSelectChannel}
              onToggleFavorite={handleToggleFavorite}
              onOpenImporter={() => setImporterOpen(true)}
              onSwitchToDiscover={() => handleNavigateBrowse('discover')}
            />
          </main>

          <footer className="relative z-10 border-t border-[#292930] bg-[#0B0B0F] py-8">
            <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-2 px-4 text-xs text-[#71717A] sm:flex-row sm:items-center sm:px-6 lg:px-10">
              <span className="inline-flex items-center gap-2 font-display font-bold tracking-[0.2em] text-[#F4F4F5]/85">
                <img
                  src="/logo-mark.png"
                  alt=""
                  referrerPolicy="no-referrer"
                  className="h-5 w-5 rounded border border-[#292930] object-cover"
                />
                THIRD TAIL
              </span>
              <span>
                {relayKind === 'cloudflare-worker'
                  ? '3-stage HLS engine · Cloudflare Worker CORS relay active'
                  : relayKind === 'built-in-server'
                    ? '3-stage HLS engine · Built-in CORS relay active · Cloudflare Worker ready'
                    : '3-stage HLS engine · External Cloudflare relay ready'}
              </span>
            </div>
          </footer>
        </>
      )}

      <PlaylistImporter
        isOpen={importerOpen}
        proxyBaseUrl={proxyBaseUrl}
        relayKind={relayKind}
        customProxyUrl={customProxyUrl}
        savedM3uPlaylists={savedM3uPlaylists}
        xtreamSession={xtreamSession}
        onClose={() => setImporterOpen(false)}
        onSaveCustomProxyUrl={handleSaveCustomProxyUrl}
        onM3uImportSuccess={handleM3uImportSuccess}
        onXtreamConnected={handleXtreamConnected}
        onDisconnectXtream={handleDisconnectXtream}
        onRemoveM3uPlaylist={handleRemoveM3uPlaylist}
      />
      <OfflineIndicator />
    </div>
  );
}
