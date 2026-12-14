import { useState } from 'react';
import {
  ArrowUpDown,
  Globe,
  Languages,
  Loader2,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  Star,
  X,
} from 'lucide-react';
import type {
  Channel,
  ChannelSortOrder,
  DirectoryCategory,
  EpgProgramMap,
  FallbackSource,
  PlayerSourceMode,
  ProxyRelayKind,
} from '../types/channel';
import { DIRECTORY_CATEGORIES } from '../lib/channelFilters';
import {
  formatChannelNumber,
  resolveChannelLanguage,
  type LanguageFilterBucket,
} from '../lib/channelGuide';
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
  activePlayerMode?: PlayerSourceMode;
  activeRelayKind?: ProxyRelayKind;
  activeChannelFallback?: FallbackSource;
  selectedCategory: DirectoryCategory;
  categoryCounts: Partial<Record<DirectoryCategory, number>>;
  languageBuckets: LanguageFilterBucket[];
  selectedLanguage: string;
  sortBy: ChannelSortOrder;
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
  onSelectLanguage: (language: string) => void;
  onSortChange: (sortBy: ChannelSortOrder) => void;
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
      <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md border border-[#292930] bg-[#101014] p-1.5">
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
      className="font-display flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-[#292930] bg-[#1B1B23] text-xs font-bold tracking-wider text-[#F4F4F5]"
    >
      {initials || 'TV'}
    </div>
  );
}

export function ChannelDirectory({
  view,
  channels,
  activeChannelId,
  activePlayerMode = 'direct',
  activeRelayKind = 'none',
  activeChannelFallback,
  selectedCategory,
  categoryCounts,
  languageBuckets,
  selectedLanguage,
  sortBy,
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
  onSelectLanguage,
  onSortChange,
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
    activeRelayKind,
    activeChannelFallback,
  );

  return (
    <section
      aria-labelledby="directory-heading"
      className="mx-auto w-full max-w-7xl px-4 pb-20 pt-10 sm:px-6 lg:px-10"
    >
      {/* Top Utility Row: Bold Section Title + Sort Selector + Dark Cinematic Search Input */}
      <div className="flex flex-col justify-between gap-4 pb-5 md:flex-row md:items-center">
        <div>
          <h2
            id="directory-heading"
            className="font-display text-lg font-bold tracking-tight text-[#F4F4F5] sm:text-xl"
          >
            {view === 'favorites'
              ? 'Saved Channels'
              : vpnMode
                ? 'Geo-Restricted Catalogue'
                : 'Channel Directory'}
          </h2>
          <p className="mt-0.5 text-xs text-[#71717A]">
            {view === 'favorites'
              ? 'Pinned channels saved locally in your browser'
              : vpnMode
                ? 'Regional feeds marked with broadcaster geo-restrictions'
                : 'Filter by language, sort the guide, or tune by 3-digit channel number'}
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          {/* Sort Selector */}
          <div className="flex items-center gap-2 rounded-md border border-[#292930] bg-[#17171E] px-2.5 py-1.5">
            <ArrowUpDown
              className="h-3.5 w-3.5 shrink-0 text-[#71717A]"
              aria-hidden="true"
            />
            <label htmlFor="channel-sort-select" className="sr-only">
              Sort channels
            </label>
            <select
              id="channel-sort-select"
              data-testid="channel-sort-select"
              value={sortBy}
              onChange={(e) => onSortChange(e.target.value as ChannelSortOrder)}
              className="bg-[#17171E] text-xs font-medium text-[#F4F4F5] focus:outline-none"
            >
              <option value="number">Sort: Channel #</option>
              <option value="name-asc">Sort: Name (A–Z)</option>
              <option value="name-desc">Sort: Name (Z–A)</option>
              <option value="language">Sort: Language</option>
            </select>
          </div>

          {/* Minimalist Dark Search Input */}
          <div className="relative flex w-full items-center rounded-md border border-[#292930] bg-[#17171E] px-3 py-1.5 transition-colors duration-200 focus-within:border-[#D51D45]/75 sm:w-72">
            <Search
              className="pointer-events-none h-3.5 w-3.5 shrink-0 text-[#71717A]"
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
                vpnMode
                  ? 'Search channel, language, or #801'
                  : 'Search name, language, or #101'
              }
              className="w-full border-0 bg-transparent px-2 py-0.5 text-sm text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear channel search"
                className="flex h-6 w-6 items-center justify-center rounded text-[#A1A1AA] transition-colors hover:bg-[#1B1B23] hover:text-[#F4F4F5]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Cinematic Hairline Category Tab Bar + Dedicated Geo-Restricted Toggle */}
      {view === 'discover' && (
        <div className="border-b border-[#292930]">
          <div
            role="tablist"
            aria-label="Channel categories"
            className="no-scrollbar -mb-px flex items-center justify-between gap-5 overflow-x-auto"
          >
            <div className="flex shrink-0 items-center gap-5 sm:gap-7">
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
                    className={`group relative flex shrink-0 items-baseline gap-1.5 whitespace-nowrap pb-3.5 text-sm font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D51D45] ${
                      isSelected
                        ? 'text-[#F4F4F5]'
                        : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                    }`}
                  >
                    <span>{category}</span>
                    {typeof count === 'number' && (
                      <span className="font-mono text-[11px] tabular-nums text-[#71717A]">
                        {count}
                      </span>
                    )}
                    <span
                      className={`absolute bottom-0 left-0 right-0 h-[2px] origin-left bg-[#D51D45] transition-transform duration-300 ease-out ${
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
              {/* Hairline divider separating globally playable tabs from Geo-Restricted */}
              <span
                aria-hidden="true"
                className="mb-3.5 h-3.5 w-px shrink-0 bg-[#292930]"
              />

              <button
                type="button"
                role="tab"
                data-testid="vpn-tab-button"
                aria-selected={vpnMode}
                onClick={onEnterVpnMode}
                className={`group relative flex shrink-0 items-center gap-1.5 whitespace-nowrap pb-3.5 text-sm font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D51D45] ${
                  vpnMode
                    ? 'text-[#F4F4F5]'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                }`}
              >
                <Globe
                  className={`h-3.5 w-3.5 shrink-0 ${vpnMode ? 'text-[#D51D45]' : 'text-[#71717A] group-hover:text-[#A1A1AA]'}`}
                  aria-hidden="true"
                />
                <span>Geo-Restricted</span>
                {vpnTabCount !== null && (
                  <span
                    data-testid="vpn-tab-count"
                    className="font-mono text-[11px] tabular-nums text-[#71717A]"
                  >
                    {vpnTabCount}
                  </span>
                )}
                <span
                  className={`absolute bottom-0 left-0 right-0 h-[2px] origin-left bg-[#D51D45] transition-transform duration-300 ease-out ${
                    vpnMode ? 'scale-x-100' : 'scale-x-0 group-hover:scale-x-50'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Language Filter Bar (English, German, French, Arabic, Spanish, etc.) */}
      {!isLoadingCategory && !categoryError && languageBuckets.length > 0 && (
        <div
          role="region"
          aria-label="Filter channels by broadcast language"
          data-testid="language-filter-bar"
          className="no-scrollbar flex items-center gap-2 overflow-x-auto border-b border-[#292930]/80 py-3"
        >
          <span className="mr-1 inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-[#71717A]">
            <Languages className="h-3.5 w-3.5 text-[#D51D45]" aria-hidden="true" />
            <span>Language</span>
          </span>

          <button
            type="button"
            data-testid="language-filter-ALL"
            aria-pressed={selectedLanguage === 'ALL'}
            onClick={() => onSelectLanguage('ALL')}
            className={`shrink-0 whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45] ${
              selectedLanguage === 'ALL'
                ? 'border-[#D51D45] bg-[#D51D45] text-white'
                : 'border-[#292930] bg-[#17171E] text-[#A1A1AA] hover:border-[#3F3F4A] hover:text-[#F4F4F5]'
            }`}
          >
            All Languages
          </button>

          {languageBuckets.map((bucket) => {
            const isSelected = selectedLanguage === bucket.language;
            return (
              <button
                key={bucket.language}
                type="button"
                data-testid={`language-filter-${bucket.language}`}
                aria-pressed={isSelected}
                onClick={() => onSelectLanguage(bucket.language)}
                className={`inline-flex shrink-0 items-baseline gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45] ${
                  isSelected
                    ? 'border-[#D51D45] bg-[#D51D45] text-white'
                    : 'border-[#292930] bg-[#17171E] text-[#A1A1AA] hover:border-[#3F3F4A] hover:text-[#F4F4F5]'
                }`}
              >
                <span>{bucket.language}</span>
                <span
                  className={`font-mono text-[10px] tabular-nums ${
                    isSelected ? 'text-white/80' : 'text-[#71717A]'
                  }`}
                >
                  {bucket.count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Geo-Restricted Warning Notice, Honest Cloudflare Browser-IP Diagnostic & Origin Country Filter Bar */}
      {view === 'discover' && vpnMode && (
        <div data-testid="vpn-section-header" className="border-b border-[#292930]">
          {/* Honest Geo-Restriction Notice + Separate Browser-IP & Player Mode Diagnostics */}
          <div className="mt-4 space-y-3 rounded-lg border border-[#292930] bg-[#17171E]/90 p-4">
            <div className="flex items-start gap-2.5 text-xs text-[#A1A1AA]">
              <ShieldAlert
                className="mt-0.5 h-4 w-4 shrink-0 text-[#D51D45]"
                aria-hidden="true"
              />
              <p data-testid="vpn-notice-text" className="leading-relaxed">
                These streams carry an iptv-org{' '}
                <span className="font-mono text-[#F4F4F5]">[Geo-blocked]</span>{' '}
                warning from broadcaster distribution controls. Country labels
                reflect channel origin metadata only—not verified permitted
                viewing territories—and changing VPN location is not guaranteed
                to unlock playback.
              </p>
            </div>

            <div className="flex flex-col gap-2.5 border-t border-[#292930] pt-3 text-xs lg:flex-row lg:items-start lg:justify-between lg:gap-6">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span
                    data-testid="vpn-detected-region"
                    className="text-[#A1A1AA]"
                  >
                    Browser IP region detected by Cloudflare:{' '}
                    <span className="font-medium text-[#F4F4F5]">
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
                      className="inline-flex items-center gap-1 font-medium text-[#D51D45] transition-colors duration-200 hover:text-[#F02D58] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45]"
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
                  className="text-[11px] text-[#71717A]"
                >
                  Measures only the incoming browser-to-Worker request; it does
                  not determine which geographic region an upstream media
                  provider sees when Proxied HLS is active.
                </p>
              </div>

              <div
                data-testid="vpn-active-player-mode"
                className="shrink-0 font-mono text-[11px] text-[#F4F4F5]/90"
              >
                <span className="text-[#71717A]">Active mode: </span>
                <span>{activeConnectionText}</span>
              </div>
            </div>
          </div>

          {/* Category Scope Row inside Geo-Restricted Catalogue */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#292930]/80 px-1 py-2.5 text-xs">
            <div className="no-scrollbar flex items-center gap-4 overflow-x-auto">
              <span className="font-mono shrink-0 text-[10px] uppercase tracking-widest text-[#71717A]">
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
                        ? 'text-[#D51D45]'
                        : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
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
              className="no-scrollbar flex items-center gap-5 overflow-x-auto px-1 pt-3"
            >
              <button
                type="button"
                data-testid="vpn-country-all"
                onClick={() => onSelectVpnCountry('ALL')}
                className={`relative flex shrink-0 items-baseline gap-1.5 whitespace-nowrap pb-2.5 text-xs font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D51D45] ${
                  selectedVpnCountry === 'ALL'
                    ? 'text-[#F4F4F5]'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                }`}
              >
                <span>All Origin Countries</span>
                <span className="font-mono text-[10px] tabular-nums text-[#71717A]">
                  {vpnTotalInCategory}
                </span>
                <span
                  className={`absolute bottom-0 left-0 right-0 h-[2px] bg-[#D51D45] transition-transform duration-200 ${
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
                    className={`relative flex shrink-0 items-baseline gap-1.5 whitespace-nowrap pb-2.5 text-xs font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D51D45] ${
                      isSelected
                        ? 'text-[#F4F4F5]'
                        : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                    }`}
                  >
                    <span>{bucket.countryName}</span>
                    <span className="font-mono text-[10px] tabular-nums text-[#71717A]">
                      {bucket.count}
                    </span>
                    <span
                      className={`absolute bottom-0 left-0 right-0 h-[2px] bg-[#D51D45] transition-transform duration-200 ${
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
          className="mt-4 flex flex-col items-center justify-center rounded-lg border border-[#292930] bg-[#17171E]/50 py-16 text-center"
        >
          <Loader2
            className="h-5 w-5 animate-spin text-[#D51D45]"
            aria-hidden="true"
          />
          <p className="font-display mt-3 text-sm font-semibold text-[#F4F4F5]">
            Loading {activeFeedLabel} {vpnMode ? 'region-locked' : 'live'} directory
          </p>
          <p className="mt-1 text-xs text-[#71717A]">
            Fetching daily-updated streams from iptv-org...
          </p>
        </div>
      ) : categoryError ? (
        <div
          role="alert"
          className="mt-4 flex flex-col items-center justify-center rounded-lg border border-[#292930] bg-[#17171E]/60 px-6 py-16 text-center"
        >
          <p className="font-display text-base font-semibold text-[#F4F4F5]">
            Could not load {activeFeedLabel} feed
          </p>
          <p className="mt-1.5 max-w-md text-xs text-[#A1A1AA]">
            {categoryError}
          </p>
          <button
            type="button"
            onClick={onRetryCategory}
            className="mt-5 inline-flex h-10 items-center gap-2 rounded-md border border-[#292930] bg-[#1B1B23] px-4 text-xs font-medium text-[#F4F4F5] transition-colors duration-200 hover:border-[#D51D45] hover:bg-[#D51D45]/10"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry Feed</span>
          </button>
        </div>
      ) : channels.length === 0 ? (
        <div className="mt-4 flex flex-col items-center justify-center rounded-lg border border-[#292930] bg-[#17171E]/45 px-6 py-16 text-center">
          {view === 'favorites' ? (
            <>
              <p className="font-display text-base font-semibold text-[#F4F4F5]">
                No favorite channels yet
              </p>
              <p className="mt-1.5 max-w-md text-sm text-[#A1A1AA]">
                Star any live channel from the directory or theater bar to keep it pinned here across visits.
              </p>
              <button
                type="button"
                onClick={onSwitchToDiscover}
                className="mt-5 inline-flex h-10 items-center rounded-md bg-[#D51D45] px-5 text-xs font-semibold text-white transition-colors duration-200 hover:bg-[#F02D58]"
              >
                Explore Discover
              </button>
            </>
          ) : vpnMode ? (
            <>
              <p className="font-display text-base font-semibold text-[#F4F4F5]">
                No region-locked channels in {activeFeedLabel}
              </p>
              <p className="mt-1.5 max-w-md text-sm text-[#A1A1AA]">
                {searchQuery || selectedVpnCountry !== 'ALL'
                  ? 'Try clearing your search or switching back to All Regions.'
                  : 'All currently listed streams in this feed are globally playable, or try another category feed above.'}
              </p>
            </>
          ) : selectedCategory === 'Custom' && !searchQuery ? (
            <>
              <p className="font-display text-base font-semibold text-[#F4F4F5]">
                No imported playlists yet
              </p>
              <p className="mt-1.5 max-w-md text-sm text-[#A1A1AA]">
                Import any public M3U URL, try the one-click Demo Kids Playlist, or connect an Xtream Codes account.
              </p>
              <button
                type="button"
                onClick={onOpenImporter}
                className="mt-5 inline-flex h-10 items-center rounded-md bg-[#D51D45] px-5 text-xs font-semibold text-white transition-colors duration-200 hover:bg-[#F02D58]"
              >
                Open Playlist Importer
              </button>
            </>
          ) : (
            <>
              <p className="font-display text-base font-semibold text-[#F4F4F5]">
                No matching channels
              </p>
              <p className="mt-1.5 text-sm text-[#A1A1AA]">
                Try clearing your filter or switching to another live category.
              </p>
            </>
          )}
        </div>
      ) : (
        <ul
          data-testid="channel-directory-list"
          className="mt-2 divide-y divide-[#292930]/80 border-b border-[#292930]"
        >
          {channels.map((channel) => {
            const isActive = channel.id === activeChannelId;
            const isFav = favoriteIds.has(channel.id);
            const isHttpOnly = Boolean(
              channel.streamUrl && channel.streamUrl.startsWith('http://'),
            );
            const epgNow = lookupEpgForChannel(epgPrograms, channel)?.now;
            const originLabel = channel.originCountryName || channel.countryName;
            const chNum = formatChannelNumber(channel.channelNumber);
            const chLang = resolveChannelLanguage(channel);

            return (
              <li
                key={channel.id}
                className={`group flex items-center justify-between gap-3 py-3.5 transition-colors duration-200 sm:gap-6 sm:px-3 ${
                  isActive
                    ? 'bg-[#D51D45]/[0.08]'
                    : 'hover:bg-[#17171E]/90'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectChannel(channel)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45] sm:gap-4"
                >
                  <span
                    data-testid={`channel-num-${chNum}`}
                    className={`font-mono w-9 shrink-0 text-right text-xs font-semibold tabular-nums ${
                      isActive
                        ? 'text-[#D51D45]'
                        : 'text-[#A1A1AA] group-hover:text-[#F4F4F5]'
                    }`}
                  >
                    {chNum}
                  </span>

                  <ChannelAvatar channel={channel} />

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <span
                        className={`font-display truncate text-sm font-semibold sm:text-[15px] ${
                          isActive
                            ? 'text-white'
                            : 'text-[#F4F4F5] group-hover:text-white'
                        } transition-colors duration-200`}
                      >
                        {channel.name}
                      </span>
                      {isActive && (
                        <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-widest text-[#D51D45]">
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 rounded-full bg-[#D51D45]"
                          />
                          Playing
                        </span>
                      )}
                    </div>

                    {epgNow && (
                      <p
                        data-testid="directory-epg-title"
                        className="mt-0.5 truncate text-xs text-[#A1A1AA]"
                      >
                        {epgNow.title}
                      </p>
                    )}

                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#71717A]">
                      {channel.isGeoRestricted ? (
                        <span
                          data-testid="vpn-region-label"
                          className="font-medium text-[#A1A1AA]"
                        >
                          Origin: {originLabel} · Geo-blocked Warning
                        </span>
                      ) : (
                        <span>{channel.category}</span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="text-[#A1A1AA]">{chLang}</span>
                      {channel.network && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="max-w-[220px] truncate sm:max-w-xs">
                            {channel.network}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[11px] text-[#A1A1AA]">
                        {channel.sourceType}
                      </span>
                      {isHttpOnly && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[10px] text-[#71717A]">
                            HTTP
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <span className="hidden shrink-0 items-center gap-1.5 text-xs font-medium text-[#A1A1AA] opacity-0 transition-all duration-200 group-hover:text-[#D51D45] group-hover:opacity-100 md:inline-flex">
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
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
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45] ${
                    isFav
                      ? 'text-[#D51D45] hover:bg-[#D51D45]/10 hover:text-[#F02D58]'
                      : 'text-[#71717A] hover:bg-[#1B1B23] hover:text-[#F4F4F5]'
                  }`}
                >
                  <Star
                    className={`h-4 w-4 ${isFav ? 'fill-[#D51D45]' : ''}`}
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
