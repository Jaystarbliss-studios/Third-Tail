import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  Compass,
  Globe2,
  Languages,
  LayoutGrid,
  Loader2,
  Play,
  RotateCcw,
  Search,
  Star,
  X,
} from 'lucide-react';
import type {
  Channel,
  DirectoryCategory,
  EpgProgramMap,
  WorldRegion,
} from '../types/channel';
import {
  formatChannelNumber,
  resolveChannelCountry,
  resolveChannelLanguage,
  type CountryGuideBucket,
  type LanguageFilterBucket,
} from '../lib/channelGuide';
import { lookupEpgForChannel } from '../lib/epgParser';
import { WORLD_REGIONS, WORLD_REGION_LABELS } from '../lib/worldCatalog';

export type SidebarGuideScope = DirectoryCategory | 'Favorites' | 'Geo-Restricted';

const SIDEBAR_PAGE_SIZE = 50;

const SIDEBAR_SCOPES: SidebarGuideScope[] = [
  'All Channels',
  'Featured',
  'Favorites',
  'Sports',
  'News',
  'Entertainment',
  'Movies',
  'Documentary',
  'Kids',
  'Animation',
  'Music',
  'General',
  'Custom',
  'Geo-Restricted',
];

interface WatchSidebarProps {
  isOpen: boolean;
  activeChannelId: string;
  channels: Channel[];
  scope: SidebarGuideScope;
  scopeCounts?: Partial<Record<SidebarGuideScope, number>>;
  selectedRegion: WorldRegion;
  regionCounts?: Record<WorldRegion, number>;
  selectedLanguage: string;
  selectedCountry: string;
  searchQuery: string;
  languageBuckets: LanguageFilterBucket[];
  countryBuckets: CountryGuideBucket[];
  favoriteIds: Set<string>;
  epgPrograms: EpgProgramMap;
  isLoading: boolean;
  isSyncingAll?: boolean;
  error: string | null;
  onClose: () => void;
  onSelectScope: (scope: SidebarGuideScope) => void;
  onSelectRegion: (region: WorldRegion) => void;
  onSelectLanguage: (lang: string) => void;
  onSelectCountry: (country: string) => void;
  onSearchChange: (q: string) => void;
  onSelectChannel: (channel: Channel) => void;
  onToggleFavorite: (channelId: string) => void;
  onRetry?: () => void;
}

/**
 * Collapsible TV Channel Guide Sidebar for the dedicated Watch Page.
 * Provides clean Category, Language, and Country dropdown filters plus instant
 * search so viewers can switch categories or languages effortlessly without
 * leaving live TV playback.
 */
export function WatchSidebar({
  isOpen,
  activeChannelId,
  channels,
  scope,
  scopeCounts = {},
  selectedRegion,
  regionCounts,
  selectedLanguage,
  selectedCountry,
  searchQuery,
  languageBuckets,
  countryBuckets,
  favoriteIds,
  epgPrograms,
  isLoading,
  isSyncingAll = false,
  error,
  onClose,
  onSelectScope,
  onSelectRegion,
  onSelectLanguage,
  onSelectCountry,
  onSearchChange,
  onSelectChannel,
  onToggleFavorite,
  onRetry,
}: WatchSidebarProps) {
  const [visibleCount, setVisibleCount] = useState<number>(SIDEBAR_PAGE_SIZE);

  useEffect(() => {
    setVisibleCount(SIDEBAR_PAGE_SIZE);
  }, [scope, selectedRegion, selectedLanguage, selectedCountry, searchQuery]);

  const hasActiveFilters =
    scope !== 'All Channels' ||
    selectedRegion !== 'ALL' ||
    selectedLanguage !== 'ALL' ||
    selectedCountry !== 'ALL' ||
    searchQuery.trim().length > 0;

  const languageOptions = useMemo(() => languageBuckets, [languageBuckets]);
  const countryOptions = useMemo(() => countryBuckets, [countryBuckets]);

  if (!isOpen) return null;

  const paginatedChannels = channels.slice(0, visibleCount);
  const remainingCount = Math.max(0, channels.length - paginatedChannels.length);

  const sidebarBody = (
    <aside
      aria-label="Live TV Channel Guide Sidebar"
      data-testid="watch-sidebar"
      className="flex h-full w-full flex-col border-l border-[#292930] bg-[#0D0D12]"
    >
      {/* Sidebar Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[#292930] px-4 py-3">
        <div className="flex items-center gap-2">
          <h2 className="font-display text-sm font-bold tracking-tight text-[#F4F4F5]">
            Channel Guide
          </h2>
          <span className="font-mono text-[11px] tabular-nums text-[#71717A]">
            {channels.length.toLocaleString()}
          </span>
          {isSyncingAll && (
            <Loader2
              className="h-3 w-3 animate-spin text-[#D51D45]"
              aria-label="Loading full channel lineup"
            />
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close channel guide sidebar"
          className="flex h-8 w-8 items-center justify-center rounded-md border border-[#292930] bg-[#17171E] text-[#A1A1AA] transition-colors hover:border-[#3F3F4A] hover:text-[#F4F4F5] focus-visible:outline-2 focus-visible:outline-[#D51D45]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Sidebar Filter Controls: Quick Filter + Category Dropdown + Language & Country Dropdowns */}
      <div className="space-y-2 border-b border-[#292930] bg-[#101016] px-3 py-3">
        {/* Quick Filter Input */}
        <div className="flex h-9 items-center rounded-md border border-[#292930] bg-[#17171E] px-2.5 transition-colors focus-within:border-[#D51D45]">
          <Search
            className="pointer-events-none h-3.5 w-3.5 shrink-0 text-[#71717A]"
            aria-hidden="true"
          />
          <label htmlFor="sidebar-channel-filter" className="sr-only">
            Filter channels in sidebar
          </label>
          <input
            id="sidebar-channel-filter"
            data-testid="sidebar-channel-filter"
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filter by name, language, or #301..."
            className="h-full w-full min-w-0 bg-transparent px-2 text-xs text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear sidebar filter"
              className="text-[#71717A] hover:text-[#F4F4F5]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Category & Region Dropdown Pickers */}
        <div className="grid grid-cols-2 gap-2">
          <div className="relative flex h-9 items-center rounded-md border border-[#292930] bg-[#17171E] px-2 transition-colors focus-within:border-[#D51D45]">
            <LayoutGrid
              className="pointer-events-none mr-1.5 h-3.5 w-3.5 shrink-0 text-[#D51D45]"
              aria-hidden="true"
            />
            <label htmlFor="sidebar-category-select" className="sr-only">
              Filter by category
            </label>
            <select
              id="sidebar-category-select"
              data-testid="sidebar-category-select"
              value={scope}
              onChange={(e) => onSelectScope(e.target.value as SidebarGuideScope)}
              className="h-full w-full min-w-0 cursor-pointer bg-transparent text-[11px] font-medium text-[#F4F4F5] focus:outline-none"
            >
              {SIDEBAR_SCOPES.map((item) => {
                const count = scopeCounts[item];
                return (
                  <option
                    key={item}
                    value={item}
                    className="bg-[#101014] text-[#F4F4F5]"
                  >
                    {typeof count === 'number'
                      ? `${item} (${count.toLocaleString()})`
                      : item}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="relative flex h-9 items-center rounded-md border border-[#292930] bg-[#17171E] px-2 transition-colors focus-within:border-[#D51D45]">
            <Compass
              className="pointer-events-none mr-1.5 h-3.5 w-3.5 shrink-0 text-[#D51D45]"
              aria-hidden="true"
            />
            <label htmlFor="sidebar-region-select" className="sr-only">
              Filter by world region
            </label>
            <select
              id="sidebar-region-select"
              data-testid="sidebar-region-select"
              value={selectedRegion}
              onChange={(e) => onSelectRegion(e.target.value as WorldRegion)}
              className="h-full w-full min-w-0 cursor-pointer bg-transparent text-[11px] font-medium text-[#F4F4F5] focus:outline-none"
            >
              {WORLD_REGIONS.map((region) => {
                const count = regionCounts?.[region];
                return (
                  <option
                    key={region}
                    value={region}
                    className="bg-[#101014] text-[#F4F4F5]"
                  >
                    {typeof count === 'number'
                      ? `${WORLD_REGION_LABELS[region]} (${count.toLocaleString()})`
                      : WORLD_REGION_LABELS[region]}
                  </option>
                );
              })}
            </select>
          </div>
        </div>

        {/* Language & Country Dropdown Pickers */}
        <div className="grid grid-cols-2 gap-2">
          <div className="relative flex h-9 items-center rounded-md border border-[#292930] bg-[#17171E] px-2 transition-colors focus-within:border-[#D51D45]">
            <Languages
              className="pointer-events-none mr-1.5 h-3.5 w-3.5 shrink-0 text-[#D51D45]"
              aria-hidden="true"
            />
            <label htmlFor="sidebar-language-select" className="sr-only">
              Filter by language
            </label>
            <select
              id="sidebar-language-select"
              data-testid="sidebar-language-select"
              value={selectedLanguage}
              onChange={(e) => onSelectLanguage(e.target.value)}
              className="h-full w-full min-w-0 cursor-pointer bg-transparent text-[11px] font-medium text-[#F4F4F5] focus:outline-none"
            >
              <option value="ALL" className="bg-[#101014] text-[#F4F4F5]">
                All Languages
              </option>
              {languageOptions.map((bucket) => (
                <option
                  key={bucket.language}
                  value={bucket.language}
                  className="bg-[#101014] text-[#F4F4F5]"
                >
                  {bucket.language} ({bucket.count})
                </option>
              ))}
            </select>
          </div>

          <div className="relative flex h-9 items-center rounded-md border border-[#292930] bg-[#17171E] px-2 transition-colors focus-within:border-[#D51D45]">
            <Globe2
              className="pointer-events-none mr-1.5 h-3.5 w-3.5 shrink-0 text-[#D51D45]"
              aria-hidden="true"
            />
            <label htmlFor="sidebar-country-select" className="sr-only">
              Filter by country
            </label>
            <select
              id="sidebar-country-select"
              data-testid="sidebar-country-select"
              value={selectedCountry}
              onChange={(e) => onSelectCountry(e.target.value)}
              className="h-full w-full min-w-0 cursor-pointer bg-transparent text-[11px] font-medium text-[#F4F4F5] focus:outline-none"
            >
              <option value="ALL" className="bg-[#101014] text-[#F4F4F5]">
                All Countries
              </option>
              {countryOptions.map((bucket) => (
                <option
                  key={bucket.country}
                  value={bucket.country}
                  className="bg-[#101014] text-[#F4F4F5]"
                >
                  {bucket.country} ({bucket.count})
                </option>
              ))}
            </select>
          </div>
        </div>

        {hasActiveFilters && (
          <div className="flex items-center justify-between pt-0.5 text-[11px] text-[#71717A]">
            <span>
              Showing {channels.length.toLocaleString()}{' '}
              {channels.length === 1 ? 'channel' : 'channels'}
            </span>
            <button
              type="button"
              onClick={() => {
                onSelectScope('All Channels');
                onSelectRegion('ALL');
                onSelectLanguage('ALL');
                onSelectCountry('ALL');
                onSearchChange('');
              }}
              className="font-medium text-[#D51D45] transition-colors hover:text-[#F02D58]"
            >
              Reset filters
            </button>
          </div>
        )}
      </div>

      {/* Scrollable Channel Guide List */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 px-4 py-12 text-xs text-[#A1A1AA]">
            <Loader2 className="h-4 w-4 animate-spin text-[#D51D45]" aria-hidden="true" />
            <span>Loading {scope} channels...</span>
          </div>
        ) : error ? (
          <div className="px-4 py-10 text-center">
            <p className="text-xs text-[#A1A1AA]">{error}</p>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-[#292930] bg-[#17171E] px-3 py-1.5 text-xs font-medium text-[#F4F4F5] hover:border-[#D51D45]"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Retry</span>
              </button>
            )}
          </div>
        ) : channels.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-xs font-medium text-[#F4F4F5]">
              No channels match your filters
            </p>
            <p className="mt-1 text-[11px] text-[#71717A]">
              Try switching category, language, or country above.
            </p>
          </div>
        ) : (
          <>
            <ul
              data-testid="sidebar-channel-list"
              className="divide-y divide-[#292930]/70"
            >
              {paginatedChannels.map((ch) => {
                const isActive = ch.id === activeChannelId;
                const isFav = favoriteIds.has(ch.id);
                const numLabel = formatChannelNumber(ch.channelNumber);
                const lang = resolveChannelLanguage(ch);
                const country = resolveChannelCountry(ch);
                const epg = lookupEpgForChannel(epgPrograms, ch);

                return (
                  <li
                    key={ch.id}
                    className={`flex items-center gap-1.5 px-3 transition-colors ${
                      isActive
                        ? 'bg-[#D51D45]/14'
                        : 'hover:bg-[#17171E]/85'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectChannel(ch)}
                      aria-current={isActive ? 'true' : undefined}
                      className="flex min-w-0 flex-1 items-center gap-2.5 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45]"
                    >
                      <span
                        className={`font-mono w-12 shrink-0 text-xs font-semibold tabular-nums ${
                          isActive ? 'text-[#D51D45]' : 'text-[#A1A1AA]'
                        }`}
                      >
                        {numLabel}
                      </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`truncate text-xs font-semibold ${
                            isActive ? 'text-white' : 'text-[#F4F4F5]'
                          }`}
                        >
                          {ch.name}
                        </span>
                        {isActive && (
                          <Play
                            className="h-2.5 w-2.5 shrink-0 fill-[#D51D45] text-[#D51D45]"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-[#71717A]">
                        {lang} · {country} · {ch.category}
                      </p>
                      {epg?.now?.title && (
                        <p className="mt-0.5 truncate text-[10px] text-[#A1A1AA]">
                          Now: {epg.now.title}
                        </p>
                      )}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleFavorite(ch.id)}
                    aria-pressed={isFav}
                    aria-label={
                      isFav
                        ? `Remove ${ch.name} from favorites`
                        : `Add ${ch.name} to favorites`
                    }
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded text-[#71717A] transition-colors hover:bg-[#1B1B23] hover:text-[#F4F4F5]"
                  >
                    <Star
                      className={`h-3.5 w-3.5 ${
                        isFav ? 'fill-[#D51D45] text-[#D51D45]' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                </li>
              );
            })}
            </ul>
            {remainingCount > 0 && (
              <div className="border-t border-[#292930] p-3">
                <button
                  type="button"
                  data-testid="sidebar-load-more"
                  onClick={() =>
                    setVisibleCount((prev) => prev + SIDEBAR_PAGE_SIZE)
                  }
                  className="flex h-9 w-full items-center justify-center gap-1.5 rounded-md border border-[#292930] bg-[#17171E] text-xs font-semibold text-[#F4F4F5] transition-colors hover:border-[#D51D45]"
                >
                  <ChevronDown className="h-3.5 w-3.5 text-[#D51D45]" aria-hidden="true" />
                  <span>
                    Load {Math.min(SIDEBAR_PAGE_SIZE, remainingCount)} more (
                    {remainingCount.toLocaleString()} left)
                  </span>
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );

  return (
    <>
      {/* Mobile / Tablet Backdrop Overlay */}
      <button
        type="button"
        aria-label="Close channel guide backdrop"
        onClick={onClose}
        className="fixed inset-0 z-40 bg-black/70 backdrop-blur-xs lg:hidden"
      />

      {/* Single Responsive Sidebar: Slide-Over Drawer on Mobile/Tablet, Docked Sticky Rail on Desktop */}
      <div className="fixed inset-y-0 right-0 z-50 h-full w-[min(92vw,368px)] shadow-2xl shadow-black lg:sticky lg:top-14 lg:z-20 lg:h-[calc(100vh-3.5rem)] lg:w-[368px] lg:shrink-0 lg:shadow-none">
        {sidebarBody}
      </div>
    </>
  );
}
