import { useCallback, useEffect, useMemo, useState } from 'react';
import { LogOut } from 'lucide-react';
import { MilkyBackdrop } from './components/MilkyBackdrop';
import { TopNav, type NavSection } from './components/TopNav';
import { HybridPlayer } from './components/HybridPlayer';
import { NowPlayingBar } from './components/NowPlayingBar';
import { FeaturedStrip } from './components/FeaturedStrip';
import { RecentlyWatchedStrip } from './components/RecentlyWatchedStrip';
import {
  ChannelDirectory,
  type DetectedVpnRegionState,
} from './components/ChannelDirectory';
import { PlaylistImporter } from './components/PlaylistImporter';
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
  buildCountryFilterBuckets,
  categoryToFeedKey,
  normalizeCountryCode,
  resolveCountryName,
  type DynamicFeedKey,
} from './lib/iptvFeeds';
import { lookupEpgForChannel } from './lib/epgParser';
import {
  CUSTOM_PROXY_STORAGE_KEY,
  SAME_ORIGIN_HLS_RELAY_PATH,
  getConfiguredProxyUrl,
  normalizeProxyBaseUrl,
} from './lib/proxyConfig';
import type {
  Channel,
  DirectoryCategory,
  EpgEntry,
  EpgProgramMap,
  ProxyRelayKind,
  SavedPlaylist,
  XtreamMemorySession,
} from './types/channel';

interface DynamicFeedBucket {
  channels: Channel[];
  geoRestrictedChannels: Channel[];
}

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

  const [navSection, setNavSection] = useState<NavSection>('discover');
  const [selectedCategory, setSelectedCategory] =
    useState<DirectoryCategory>('Featured');
  const [vpnMode, setVpnMode] = useState(false);
  const [vpnCategory, setVpnCategory] = useState<DynamicFeedKey>('news');
  const [selectedVpnCountry, setSelectedVpnCountry] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [importerOpen, setImporterOpen] = useState(false);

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
  const [loadingFeedKey, setLoadingFeedKey] = useState<DynamicFeedKey | null>(
    null,
  );
  const [feedError, setFeedError] = useState<string | null>(null);
  const [feedRetryToken, setFeedRetryToken] = useState(0);

  const [activeChannelId, setActiveChannelId] = useState<string>(
    BUILTIN_CHANNELS[0].id,
  );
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
    if (navSection === 'discover' && vpnMode) {
      void detectVpnRegion();
    }
  }, [navSection, vpnMode, detectVpnRegion]);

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

  // Determine which dynamic feed key is active (either main category tab or VPN / Region-Locked feed)
  const activeFeedKey: DynamicFeedKey | null =
    navSection === 'discover'
      ? vpnMode
        ? vpnCategory
        : categoryToFeedKey(selectedCategory)
      : null;

  const isActiveFeedLoaded = Boolean(activeFeedKey && dynamicFeeds[activeFeedKey]);

  useEffect(() => {
    if (!activeFeedKey) {
      setFeedError(null);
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
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Failed to load live category feed.');
        }
        if (!cancelled && Array.isArray(data.channels)) {
          setDynamicFeeds((prev) => ({
            ...prev,
            [activeFeedKey]: {
              channels: data.channels as Channel[],
              geoRestrictedChannels: Array.isArray(data.geoRestrictedChannels)
                ? (data.geoRestrictedChannels as Channel[])
                : [],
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
  }, [activeFeedKey, feedRetryToken, isActiveFeedLoaded]);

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

  // Full channel index across Featured, fetched dynamic global + geo-restricted feeds, M3U, and active in-memory Xtream
  const allKnownChannels = useMemo(() => {
    const map = new Map<string, Channel>();
    for (const ch of BUILTIN_CHANNELS) map.set(ch.id, ch);
    for (const bucket of Object.values(dynamicFeeds)) {
      if (!bucket) continue;
      for (const ch of bucket.channels) map.set(ch.id, ch);
      for (const ch of bucket.geoRestrictedChannels) map.set(ch.id, ch);
    }
    for (const ch of customM3uChannels) map.set(ch.id, ch);
    for (const ch of xtreamSession?.channels ?? []) map.set(ch.id, ch);
    return Array.from(map.values());
  }, [dynamicFeeds, customM3uChannels, xtreamSession]);

  const activeChannel = useMemo(
    () =>
      allKnownChannels.find((ch) => ch.id === activeChannelId) ??
      BUILTIN_CHANNELS[0],
    [allKnownChannels, activeChannelId],
  );

  // Fetch short EPG via POST /api/xtream/epg when an active in-memory Xtream channel is tuned
  useEffect(() => {
    if (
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
  }, [activeChannel, xtreamSession, xtreamEpgCache]);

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

  const customAllChannels = useMemo(
    () => [...(xtreamSession?.channels ?? []), ...customM3uChannels],
    [xtreamSession, customM3uChannels],
  );

  const recentlyWatchedChannels = useMemo(() => {
    const byId = new Map(allKnownChannels.map((ch) => [ch.id, ch]));
    const resolved: Channel[] = [];
    for (const id of recentChannelIds) {
      const found = byId.get(id);
      if (found) resolved.push(found);
    }
    return resolved;
  }, [allKnownChannels, recentChannelIds]);

  const categoryCounts = useMemo(() => {
    const counts: Partial<Record<DirectoryCategory, number>> = {
      Featured: BUILTIN_CHANNELS.length,
      Custom: customAllChannels.length,
    };
    for (const [key, bucket] of Object.entries(dynamicFeeds)) {
      if (!bucket) continue;
      const cap = (key.charAt(0).toUpperCase() + key.slice(1)) as DirectoryCategory;
      counts[cap] = bucket.channels.length;
    }
    return counts;
  }, [customAllChannels.length, dynamicFeeds]);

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
    const currentKey = categoryToFeedKey(selectedCategory);
    if (currentKey && dynamicFeeds[currentKey]) {
      return dynamicFeeds[currentKey]!.geoRestrictedChannels.length;
    }
    const loadedBuckets = Object.values(dynamicFeeds).filter(
      (b): b is DynamicFeedBucket => Boolean(b),
    );
    if (loadedBuckets.length === 0) return null;
    return loadedBuckets.reduce(
      (sum, bucket) => sum + bucket.geoRestrictedChannels.length,
      0,
    );
  }, [vpnMode, vpnCategory, selectedCategory, dynamicFeeds]);

  const visibleChannels = useMemo(() => {
    if (navSection === 'favorites') {
      return filterChannels({
        channels: allKnownChannels,
        view: 'favorites',
        category: selectedCategory,
        query: searchQuery,
        favoriteIds,
      });
    }

    if (vpnMode) {
      const countryFiltered =
        selectedVpnCountry === 'ALL'
          ? activeVpnGeoList
          : activeVpnGeoList.filter(
              (ch) => ch.countryName === selectedVpnCountry,
            );
      return filterChannels({
        channels: countryFiltered,
        view: 'discover',
        category: selectedCategory,
        query: searchQuery,
        favoriteIds,
        preScopedCategory: true,
      });
    }

    if (selectedCategory === 'Featured') {
      return filterChannels({
        channels: BUILTIN_CHANNELS,
        view: 'discover',
        category: 'Featured',
        query: searchQuery,
        favoriteIds,
        preScopedCategory: true,
      });
    }

    if (selectedCategory === 'Custom') {
      return filterChannels({
        channels: customAllChannels,
        view: 'discover',
        category: 'Custom',
        query: searchQuery,
        favoriteIds,
        preScopedCategory: true,
      });
    }

    const feedKey = categoryToFeedKey(selectedCategory);
    const liveFeed = feedKey ? dynamicFeeds[feedKey]?.channels ?? [] : [];
    return filterChannels({
      channels: liveFeed,
      view: 'discover',
      category: selectedCategory,
      query: searchQuery,
      favoriteIds,
      preScopedCategory: true,
    });
  }, [
    navSection,
    vpnMode,
    activeVpnGeoList,
    selectedVpnCountry,
    selectedCategory,
    allKnownChannels,
    customAllChannels,
    dynamicFeeds,
    searchQuery,
    favoriteIds,
  ]);

  const handleToggleFavorite = (channelId: string) => {
    setFavoriteIdsList((prev) =>
      prev.includes(channelId)
        ? prev.filter((id) => id !== channelId)
        : [...prev, channelId],
    );
  };

  const handleSelectChannel = useCallback((channel: Channel) => {
    setActiveChannelId(channel.id);
    if (channel.ephemeralSource !== 'xtream') {
      setRecentChannelIds((prev) => recordRecentlyWatched(prev, channel.id));
    }
    if (typeof window !== 'undefined' && window.scrollY > 240) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const handleNextChannel = useCallback(() => {
    const pool = visibleChannels.length > 0 ? visibleChannels : BUILTIN_CHANNELS;
    if (pool.length === 0) return;
    const idx = pool.findIndex((c) => c.id === activeChannel.id);
    const next = pool[(idx + 1) % pool.length];
    if (next) handleSelectChannel(next);
  }, [visibleChannels, activeChannel.id, handleSelectChannel]);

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
    setNavSection('discover');
    setVpnMode(false);
    setSelectedCategory('Custom');
  };

  const handleXtreamConnected = (session: XtreamMemorySession) => {
    setXtreamSession(session);
    setNavSection('discover');
    setVpnMode(false);
    setSelectedCategory('Custom');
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
    <div id="top" className="relative isolate min-h-screen text-[#1F1D2B]">
      <MilkyBackdrop />

      <TopNav
        activeSection={navSection}
        favoriteCount={favoriteIdsList.length}
        onSelectSection={(section) => {
          setNavSection(section);
          setSearchQuery('');
        }}
        onOpenImporter={() => setImporterOpen(true)}
      />

      <main className="relative z-10">
        <HybridPlayer
          channel={activeChannel}
          proxyBaseUrl={proxyBaseUrl}
          relayKind={relayKind}
          isFavorite={favoriteIds.has(activeChannel.id)}
          hasNextChannel={visibleChannels.length > 1 || BUILTIN_CHANNELS.length > 1}
          shortcutsDisabled={importerOpen}
          onToggleFavorite={handleToggleFavorite}
          onNextChannel={handleNextChannel}
        />

        <NowPlayingBar
          epgEntry={activeEpgEntry}
          isLoading={isLoadingXtreamEpg}
        />

        {/* Active in-memory Xtream session inline disconnect bar when connected */}
        {xtreamSession && (
          <div className="mx-auto mt-4 max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto flex max-w-[900px] items-center justify-between gap-3 border border-[#7C69EF]/25 bg-white/65 px-4 py-2.5 text-xs backdrop-blur-md">
              <span className="truncate text-[#1F1D2B]">
                In-memory Xtream session active ·{' '}
                <span className="font-mono text-[#6E6B7B]">
                  {xtreamSession.playlist.sourceLabel}
                </span>
              </span>
              <button
                type="button"
                onClick={handleDisconnectXtream}
                className="inline-flex shrink-0 items-center gap-1.5 font-medium text-[#7C69EF] transition-colors hover:text-rose-600"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Disconnect Xtream Session</span>
              </button>
            </div>
          </div>
        )}

        <RecentlyWatchedStrip
          channels={recentlyWatchedChannels}
          activeChannelId={activeChannel.id}
          onSelectChannel={handleSelectChannel}
          onClearRecent={() => setRecentChannelIds([])}
        />

        {navSection === 'discover' && (
          <FeaturedStrip
            channels={featuredChannels}
            activeChannelId={activeChannel.id}
            onSelectChannel={handleSelectChannel}
          />
        )}

        <ChannelDirectory
          view={navSection}
          channels={visibleChannels}
          activeChannelId={activeChannel.id}
          selectedCategory={selectedCategory}
          categoryCounts={categoryCounts}
          vpnMode={vpnMode}
          vpnCategory={vpnCategory}
          vpnTabCount={vpnTabCount}
          vpnCountryBuckets={vpnCountryBuckets}
          vpnTotalInCategory={activeVpnGeoList.length}
          selectedVpnCountry={selectedVpnCountry}
          detectedRegion={detectedRegion}
          epgPrograms={epgPrograms}
          isLoadingCategory={Boolean(activeFeedKey && loadingFeedKey === activeFeedKey)}
          categoryError={activeFeedKey ? feedError : null}
          searchQuery={searchQuery}
          favoriteIds={favoriteIds}
          onSelectCategory={(cat) => {
            setVpnMode(false);
            setSelectedCategory(cat);
            const maybeKey = categoryToFeedKey(cat);
            if (maybeKey) {
              setVpnCategory(maybeKey);
              setSelectedVpnCountry('ALL');
            }
            setFeedRetryToken(0);
          }}
          onEnterVpnMode={() => {
            const currentKey = categoryToFeedKey(selectedCategory);
            if (currentKey) {
              setVpnCategory(currentKey);
            }
            setSelectedVpnCountry('ALL');
            setVpnMode(true);
            setFeedRetryToken(0);
          }}
          onSelectVpnCategory={(key) => {
            setVpnCategory(key);
            setSelectedVpnCountry('ALL');
            setFeedRetryToken(0);
          }}
          onSelectVpnCountry={setSelectedVpnCountry}
          onRefreshRegion={() => void detectVpnRegion()}
          onRetryCategory={() => setFeedRetryToken((n) => n + 1)}
          onSearchChange={setSearchQuery}
          onSelectChannel={handleSelectChannel}
          onToggleFavorite={handleToggleFavorite}
          onOpenImporter={() => setImporterOpen(true)}
          onSwitchToDiscover={() => setNavSection('discover')}
        />
      </main>

      <footer className="relative z-10 border-t border-purple-900/10 py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-2 px-4 text-xs text-[#6E6B7B] sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <span className="font-display tracking-[0.22em] text-[#1F1D2B]/70">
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
    </div>
  );
}
