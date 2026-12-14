import { useState } from 'react';
import { Globe, Loader2, Play, RefreshCw, Search, ShieldAlert, Star, X } from 'lucide-react';
import type {
  Channel,
  DirectoryCategory,
  EpgProgramMap,
  FallbackSource,
  PlayerSourceMode,
} from '../types/channel';
import { DIRECTORY_CATEGORIES } from '../lib/channelFilters';
import { lookupEpgForChannel } from '../lib/epgParser';
import { getPlayerModeDescription } from '../lib/playerDiagnostics';
import {
  IPTV_CATEGORY_FEEDS,
  type CountryFilterBucket,
  type DynamicFeedKey,
} from '../lib/iptvFeeds';

export interface DetectedVpnRegionState {
  code: string | null;
  name: string | null;
  loading: boolean;
  configured: boolean;
  error: string | null;
}

interface ChannelDirectoryProps {
  view: 'discover' | 'favorites';
  channels: Channel[];
  activeChannelId: string;
  activePlayerMode: PlayerSourceMode;
  activeChannelFallback?: FallbackSource;
  selectedCategory: DirectoryCategory;
  categoryCounts: Partial<Record<DirectoryCategory, number>>;
  vpnMode: boolean;
  vpnCategory: DynamicFeedKey;
  vpnTabCount: number | null;
  vpnCountryBuckets: CountryFilterBucket[];
  vpnTotalInCategory: number;
  selectedVpnCountry: string;
  detectedRegion: DetectedVpnRegionState;
  epgPrograms: EpgProgramMap;
  isLoadingCategory: boolean;
  categoryError: string | null;
  searchQuery: string;
  favoriteIds: Set<string>;
  onSelectCategory: (category: DirectoryCategory) => void;
  onEnterVpnMode: () => void;
  onSelectVpnCategory: (key: DynamicFeedKey) => void;
  onSelectVpnCountry: (countryName: string) => void;
  onRefreshRegion: () => void;
  onRetryCategory: () => void;
  onSearchChange: (query: string) => void;
  onSelectChannel: (channel: Channel) => void;
  onToggleFavorite: (channelId: string) => void;
  onOpenImporter: () => void;
  onSwitchToDiscover: () => void;
}

const VPN_FEED_KEYS: DynamicFeedKey[] = [
  'news',
  'sports',
  'documentary',
  'kids',
  'animation',
  'movies',
];

function ChannelAvatar({ channel }: { channel: Channel }) {
  const [imgFailed, setImgFailed] = useState(false);

  const initials = channel.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');

  if (channel.logoUrl && !imgFailed) {
    return (
      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-[2px] border border-purple-900/10 bg-white/80 p-1">
        <img
          src={channel.logoUrl}
          alt={`${channel.name} logo`}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-contain"
        />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="font-display flex h-10 w-10 shrink-0 items-center justify-center rounded-[2px] border border-purple-900/10 bg-white/65 text-xs font-semibold tracking-wider text-[#7C69EF]"
    >
      {initials || 'TV'}
    </div>
  );
}

export function ChannelDirectory({
  view,
  channels,
  activeChannelId,
  activePlayerMode,
  activeChannelFallback,
  selectedCategory,
  categoryCounts,
  vpnMode,
  vpnCategory,
  vpnTabCount,
  vpnCountryBuckets,
  vpnTotalInCategory,
  selectedVpnCountry,
  detectedRegion,
  epgPrograms,
  isLoadingCategory,
  categoryError,
  searchQuery,
  favoriteIds,
  onSelectCategory,
  onEnterVpnMode,
  onSelectVpnCategory,
  onSelectVpnCountry,
  onRefreshRegion,
  onRetryCategory,
  onSearchChange,
  onSelectChannel,
  onToggleFavorite,
  onOpenImporter,
  onSwitchToDiscover,
}: ChannelDirectoryProps) {
  const activeFeedLabel = vpnMode
    ? IPTV_CATEGORY_FEEDS[vpnCategory].label
    : selectedCategory;
  const activeConnectionText = getPlayerModeDescription(
    activePlayerMode,
    activeChannelFallback,
  );

  return (
    <section
      aria-labelledby="directory-heading"
      className="mx-auto w-full max-w-6xl px-4 pb-20 pt-10 sm:px-6 lg:px-8"
    >
      {/* Minimalist Top Utility Row: Section Eyebrow + Borderless Search */}
      <div className="flex flex-col justify-between gap-3 pb-4 sm:flex-row sm:items-center">
        <h2
          id="directory-heading"
          className="font-display text-xs font-semibold uppercase tracking-[0.18em] text-[#6E6B7B]"
        >
          {view === 'favorites'
            ? 'Saved Channels'
            : vpnMode
              ? 'Geo-Restricted Catalogue'
              : 'Channel Directory'}
        </h2>

        {/* Borderless minimalist search input */}
        <div className="relative flex w-full items-center border-b border-purple-900/10 pb-1 sm:w-64">
          <Search
            className="pointer-events-none h-3.5 w-3.5 shrink-0 text-[#6E6B7B]"
            aria-hidden="true"
          />
          <label htmlFor="channel-search" className="sr-only">
            Search channels
          </label>
          <input
            id="channel-search"
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={
              vpnMode ? 'Filter by channel or country...' : 'Filter channels...'
            }
            className="w-full border-0 bg-transparent px-2 py-0.5 text-sm text-[#1F1D2B] placeholder:text-[#6E6B7B]/70 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear channel search"
              className="flex h-6 w-6 items-center justify-center text-[#6E6B7B] transition-colors hover:text-[#1F1D2B]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Editorial Hairline Tab Bar: Clean Live Category Tabs + Dedicated VPN / Region-Locked Toggle */}
      {view === 'discover' && (
        <div className="border-b border-purple-900/10">
          <div
            role="tablist"
            aria-label="Channel categories"
            className="-mb-px flex items-center justify-between gap-5 overflow-x-auto"
          >
            <div className="flex shrink-0 items-center gap-5 sm:gap-6">
              {DIRECTORY_CATEGORIES.map((category) => {
                const isSelected = !vpnMode && selectedCategory === category;
                const count = categoryCounts[category];
                return (
                  <button
                    key={category}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => onSelectCategory(category)}
                    className={`group relative flex shrink-0 items-baseline gap-1.5 whitespace-nowrap pb-3.5 text-sm font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#7C69EF] ${
                      isSelected
                        ? 'text-[#1F1D2B]'
                        : 'text-[#6E6B7B] hover:text-[#1F1D2B]'
                    }`}
                  >
                    <span>{category}</span>
                    {typeof count === 'number' && (
                      <span className="font-mono text-[11px] tabular-nums text-[#6E6B7B]/75">
                        {count}
                      </span>
                    )}
                    <span
                      className={`absolute bottom-0 left-0 right-0 h-[2px] origin-left bg-[#7C69EF] transition-transform duration-300 ease-out ${
                        isSelected
                          ? 'scale-x-100'
                          : 'scale-x-0 group-hover:scale-x-50'
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            <div className="flex shrink-0 items-center gap-4">
              {/* Hairline divider separating globally playable tabs from VPN / Region-Locked */}
              <span
                aria-hidden="true"
                className="mb-3.5 h-3.5 w-px shrink-0 bg-purple-900/15"
              />

              <button
                type="button"
                role="tab"
                data-testid="vpn-tab-button"
                aria-selected={vpnMode}
                onClick={onEnterVpnMode}
                className={`group relative flex shrink-0 items-center gap-1.5 whitespace-nowrap pb-3.5 text-sm font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#7C69EF] ${
                  vpnMode
                    ? 'text-[#7C69EF]'
                    : 'text-[#6E6B7B] hover:text-[#1F1D2B]'
                }`}
              >
                <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Geo-Restricted</span>
                {vpnTabCount !== null && (
                  <span
                    data-testid="vpn-tab-count"
                    className="font-mono text-[11px] tabular-nums text-[#6E6B7B]/80"
                  >
                    {vpnTabCount}
                  </span>
                )}
                <span
                  className={`absolute bottom-0 left-0 right-0 h-[2px] origin-left bg-[#7C69EF] transition-transform duration-300 ease-out ${
                    vpnMode ? 'scale-x-100' : 'scale-x-0 group-hover:scale-x-50'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Geo-Restricted Warning Notice, Honest Cloudflare Browser-IP Diagnostic & Origin Country Filter Bar */}
      {view === 'discover' && vpnMode && (
        <div data-testid="vpn-section-header" className="border-b border-purple-900/10">
          {/* Honest Geo-Restriction Notice + Separate Browser-IP & Player Mode Diagnostics */}
          <div className="space-y-2.5 border-b border-purple-900/10 bg-white/40 px-3 py-3.5 backdrop-blur-sm sm:px-4">
            <div className="flex items-start gap-2.5 text-xs text-[#6E6B7B]">
              <ShieldAlert
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#7C69EF]"
                aria-hidden="true"
              />
              <p data-testid="vpn-notice-text" className="leading-relaxed">
                These streams carry an iptv-org{' '}
                <span className="font-mono text-[#1F1D2B]">[Geo-blocked]</span>{' '}
                warning from broadcaster distribution controls. Country labels
                reflect channel origin metadata only—not verified permitted
                viewing territories—and changing VPN location is not guaranteed
                to unlock playback.
              </p>
            </div>

            <div className="flex flex-col gap-2 border-t border-purple-900/10 pt-2.5 text-xs lg:flex-row lg:items-start lg:justify-between lg:gap-6">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span
                    data-testid="vpn-detected-region"
                    className="text-[#6E6B7B]"
                  >
                    Browser IP region detected by Cloudflare:{' '}
                    <span className="font-medium text-[#1F1D2B]">
                      {detectedRegion.loading
                        ? 'Checking...'
                        : detectedRegion.name
                          ? detectedRegion.name
                          : detectedRegion.configured
                            ? detectedRegion.error || 'Unavailable'
                            : 'Region detection unavailable (Cloudflare Worker proxy not configured)'}
                    </span>
                  </span>

                  {detectedRegion.configured && (
                    <button
                      type="button"
                      data-testid="vpn-refresh-region"
                      onClick={onRefreshRegion}
                      disabled={detectedRegion.loading}
                      className="inline-flex items-center gap-1 font-medium text-[#7C69EF] transition-colors duration-200 hover:text-[#6B8AFD] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7C69EF]"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${detectedRegion.loading ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>Refresh</span>
                    </button>
                  )}
                </div>
                <p
                  data-testid="vpn-region-scope-note"
                  className="text-[11px] text-[#6E6B7B]/85"
                >
                  Measures only the incoming browser-to-Worker request; it does
                  not determine which geographic region an upstream media
                  provider sees when Proxied HLS is active.
                </p>
              </div>

              <div
                data-testid="vpn-active-player-mode"
                className="shrink-0 font-mono text-[11px] text-[#1F1D2B]/80"
              >
                <span className="text-[#6E6B7B]">Active mode: </span>
                <span>{activeConnectionText}</span>
              </div>
            </div>
          </div>

          {/* Category Scope Row inside Geo-Restricted Catalogue */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-purple-900/10 px-1 py-2.5 text-xs">
            <div className="flex items-center gap-4 overflow-x-auto">
              <span className="font-mono shrink-0 text-[10px] uppercase tracking-widest text-[#6E6B7B]/75">
                Feed
              </span>
              {VPN_FEED_KEYS.map((key) => {
                const isSelected = vpnCategory === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onSelectVpnCategory(key)}
                    className={`shrink-0 whitespace-nowrap py-0.5 text-xs font-medium transition-colors duration-200 ${
                      isSelected
                        ? 'text-[#7C69EF]'
                        : 'text-[#6E6B7B] hover:text-[#1F1D2B]'
                    }`}
                  >
                    {IPTV_CATEGORY_FEEDS[key].label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scrollable Hairline Origin Country Filter Bar */}
          {!isLoadingCategory && !categoryError && vpnTotalInCategory > 0 && (
            <div
              role="region"
              aria-label="Filter geo-restricted channels by origin country metadata"
              data-testid="vpn-country-filter-bar"
              className="flex items-center gap-5 overflow-x-auto px-1 pt-2.5"
            >
              <button
                type="button"
                data-testid="vpn-country-all"
                onClick={() => onSelectVpnCountry('ALL')}
                className={`relative flex shrink-0 items-baseline gap-1.5 whitespace-nowrap pb-2.5 text-xs font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#7C69EF] ${
                  selectedVpnCountry === 'ALL'
                    ? 'text-[#1F1D2B]'
                    : 'text-[#6E6B7B] hover:text-[#1F1D2B]'
                }`}
              >
                <span>All Origin Countries</span>
                <span className="font-mono text-[10px] tabular-nums text-[#6E6B7B]/75">
                  {vpnTotalInCategory}
                </span>
                <span
                  className={`absolute bottom-0 left-0 right-0 h-[2px] bg-[#7C69EF] transition-transform duration-200 ${
                    selectedVpnCountry === 'ALL' ? 'scale-x-100' : 'scale-x-0'
                  }`}
                />
              </button>

              {vpnCountryBuckets.map((bucket) => {
                const isSelected = selectedVpnCountry === bucket.countryName;
                return (
                  <button
                    key={bucket.countryName}
                    type="button"
                    data-testid={`vpn-country-${bucket.countryCode || bucket.countryName}`}
                    onClick={() => onSelectVpnCountry(bucket.countryName)}
                    className={`relative flex shrink-0 items-baseline gap-1.5 whitespace-nowrap pb-2.5 text-xs font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#7C69EF] ${
                      isSelected
                        ? 'text-[#1F1D2B]'
                        : 'text-[#6E6B7B] hover:text-[#1F1D2B]'
                    }`}
                  >
                    <span>{bucket.countryName}</span>
                    <span className="font-mono text-[10px] tabular-nums text-[#6E6B7B]/75">
                      {bucket.count}
                    </span>
                    <span
                      className={`absolute bottom-0 left-0 right-0 h-[2px] bg-[#7C69EF] transition-transform duration-200 ${
                        isSelected ? 'scale-x-100' : 'scale-x-0'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Dynamic Category Loading State */}
      {isLoadingCategory ? (
        <div
          role="status"
          data-testid="category-loading"
          className="flex flex-col items-center justify-center border-b border-purple-900/10 py-16 text-center"
        >
          <Loader2
            className="h-5 w-5 animate-spin text-[#7C69EF]"
            aria-hidden="true"
          />
          <p className="font-display mt-3 text-sm font-medium text-[#1F1D2B]">
            Loading {activeFeedLabel} {vpnMode ? 'region-locked' : 'live'} directory
          </p>
          <p className="mt-1 text-xs text-[#6E6B7B]">
            Fetching daily-updated streams from iptv-org...
          </p>
        </div>
      ) : categoryError ? (
        <div
          role="alert"
          className="flex flex-col items-center justify-center border-b border-purple-900/10 py-16 text-center"
        >
          <p className="font-display text-base font-medium text-[#1F1D2B]">
            Could not load {activeFeedLabel} feed
          </p>
          <p className="mt-1.5 max-w-md text-xs text-[#6E6B7B]">
            {categoryError}
          </p>
          <button
            type="button"
            onClick={onRetryCategory}
            className="mt-5 inline-flex h-10 items-center gap-2 rounded-[2px] border border-purple-900/15 bg-white/60 px-4 text-xs font-medium text-[#1F1D2B] backdrop-blur-md transition-colors duration-200 hover:border-[#7C69EF] hover:text-[#7C69EF]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry Feed</span>
          </button>
        </div>
      ) : channels.length === 0 ? (
        <div className="flex flex-col items-center justify-center border-b border-purple-900/10 py-16 text-center">
          {view === 'favorites' ? (
            <>
              <p className="font-display text-base font-medium text-[#1F1D2B]">
                No favorite channels yet
              </p>
              <p className="mt-1.5 max-w-md text-sm text-[#6E6B7B]">
                Star any live channel from the directory or theater bar to keep it pinned here across visits.
              </p>
              <button
                type="button"
                onClick={onSwitchToDiscover}
                className="mt-5 inline-flex h-10 items-center rounded-[2px] border border-purple-900/15 bg-white/60 px-4 text-xs font-medium text-[#1F1D2B] backdrop-blur-md transition-colors duration-200 hover:border-[#7C69EF] hover:text-[#7C69EF]"
              >
                Explore Discover
              </button>
            </>
          ) : vpnMode ? (
            <>
              <p className="font-display text-base font-medium text-[#1F1D2B]">
                No region-locked channels in {activeFeedLabel}
              </p>
              <p className="mt-1.5 max-w-md text-sm text-[#6E6B7B]">
                {searchQuery || selectedVpnCountry !== 'ALL'
                  ? 'Try clearing your search or switching back to All Regions.'
                  : 'All currently listed streams in this feed are globally playable, or try another category feed above.'}
              </p>
            </>
          ) : selectedCategory === 'Custom' && !searchQuery ? (
            <>
              <p className="font-display text-base font-medium text-[#1F1D2B]">
                No imported playlists yet
              </p>
              <p className="mt-1.5 max-w-md text-sm text-[#6E6B7B]">
                Import any public M3U URL, try the one-click Demo Kids Playlist, or connect an Xtream Codes account.
              </p>
              <button
                type="button"
                onClick={onOpenImporter}
                className="mt-5 inline-flex h-10 items-center rounded-[2px] border border-purple-900/15 bg-white/60 px-4 text-xs font-medium text-[#1F1D2B] backdrop-blur-md transition-colors duration-200 hover:border-[#7C69EF] hover:text-[#7C69EF]"
              >
                Open Playlist Importer
              </button>
            </>
          ) : (
            <>
              <p className="font-display text-base font-medium text-[#1F1D2B]">
                No matching channels
              </p>
              <p className="mt-1.5 text-sm text-[#6E6B7B]">
                Try clearing your filter or switching to another live category.
              </p>
            </>
          )}
        </div>
      ) : (
        <ul
          data-testid="channel-directory-list"
          className="divide-y divide-purple-900/10 border-b border-purple-900/10"
        >
          {channels.map((channel, index) => {
            const isActive = channel.id === activeChannelId;
            const isFav = favoriteIds.has(channel.id);
            const isHttpOnly = Boolean(
              channel.streamUrl && channel.streamUrl.startsWith('http://'),
            );
            const epgNow = lookupEpgForChannel(epgPrograms, channel)?.now;
            const originLabel = channel.originCountryName || channel.countryName;

            return (
              <li
                key={channel.id}
                className={`group flex items-center justify-between gap-3 py-3.5 transition-colors duration-200 sm:gap-6 sm:px-2 ${
                  isActive ? 'bg-[#7C69EF]/[0.06]' : 'hover:bg-white/55'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectChannel(channel)}
                  className="flex min-w-0 flex-1 items-center gap-3.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7C69EF] sm:gap-4"
                >
                  <span className="font-mono hidden w-7 shrink-0 text-right text-xs tabular-nums text-[#6E6B7B]/65 sm:inline-block">
                    {String(index + 1).padStart(2, '0')}
                  </span>

                  <ChannelAvatar channel={channel} />

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <span
                        className={`font-display truncate text-sm font-semibold sm:text-[15px] ${
                          isActive
                            ? 'text-[#7C69EF]'
                            : 'text-[#1F1D2B] group-hover:text-[#7C69EF]'
                        } transition-colors duration-200`}
                      >
                        {channel.name}
                      </span>
                      {isActive && (
                        <span className="font-mono shrink-0 text-[10px] font-medium uppercase tracking-widest text-[#7C69EF]">
                          Playing
                        </span>
                      )}
                    </div>

                    {epgNow && (
                      <p
                        data-testid="directory-epg-title"
                        className="mt-0.5 truncate text-xs text-[#6E6B7B]"
                      >
                        {epgNow.title}
                      </p>
                    )}

                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#6E6B7B]/85">
                      {channel.isGeoRestricted ? (
                        <span
                          data-testid="vpn-region-label"
                          className="font-medium text-[#1F1D2B]/80"
                        >
                          Origin: {originLabel} · Geo-blocked Warning
                        </span>
                      ) : (
                        <span>{channel.category}</span>
                      )}
                      {channel.network && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="max-w-[220px] truncate sm:max-w-xs">
                            {channel.network}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[11px] text-[#6E6B7B]/85">
                        {channel.sourceType}
                      </span>
                      {isHttpOnly && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[10px] text-[#6E6B7B]/75">
                            HTTP
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <span className="hidden shrink-0 items-center gap-1.5 text-xs font-medium text-[#6E6B7B] opacity-0 transition-all duration-200 group-hover:text-[#7C69EF] group-hover:opacity-100 md:inline-flex">
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tune In</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleFavorite(channel.id)}
                  aria-pressed={isFav}
                  aria-label={
                    isFav
                      ? `Remove ${channel.name} from favorites`
                      : `Add ${channel.name} to favorites`
                  }
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[2px] transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7C69EF] ${
                    isFav
                      ? 'text-[#7C69EF] hover:text-[#6B8AFD]'
                      : 'text-[#6E6B7B]/60 hover:text-[#7C69EF]'
                  }`}
                >
                  <Star
                    className={`h-4 w-4 ${isFav ? 'fill-[#7C69EF]' : ''}`}
                    aria-hidden="true"
                  />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
