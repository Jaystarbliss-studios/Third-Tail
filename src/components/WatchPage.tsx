import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  LogOut,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type {
  Channel,
  EpgEntry,
  EpgProgramMap,
  PlayerSourceMode,
  ProxyRelayKind,
  WorldRegion,
  XtreamMemorySession,
} from '../types/channel';
import {
  formatChannelNumber,
  resolveChannelCountry,
  resolveChannelLanguage,
  type CountryGuideBucket,
  type LanguageFilterBucket,
} from '../lib/channelGuide';
import { GlobalChannelSearch } from './GlobalChannelSearch';
import { HybridPlayer } from './HybridPlayer';
import { NowPlayingBar } from './NowPlayingBar';
import { WatchSidebar, type SidebarGuideScope } from './WatchSidebar';

interface WatchPageProps {
  channel: Channel;
  allChannels: Channel[];
  sidebarChannels: Channel[];
  sidebarScope: SidebarGuideScope;
  sidebarScopeCounts?: Partial<Record<SidebarGuideScope, number>>;
  sidebarRegion: WorldRegion;
  sidebarRegionCounts?: Record<WorldRegion, number>;
  sidebarLanguage: string;
  sidebarCountry: string;
  sidebarSearch: string;
  sidebarLanguageBuckets: LanguageFilterBucket[];
  sidebarCountryBuckets: CountryGuideBucket[];
  sidebarLoading: boolean;
  sidebarSyncingAll?: boolean;
  sidebarError: string | null;
  proxyBaseUrl: string | null;
  relayKind: ProxyRelayKind;
  isFavorite: boolean;
  favoriteIds: Set<string>;
  epgEntry?: EpgEntry;
  epgPrograms: EpgProgramMap;
  isLoadingXtreamEpg: boolean;
  xtreamSession: XtreamMemorySession | null;
  hasPrevChannel: boolean;
  hasNextChannel: boolean;
  shortcutsDisabled: boolean;
  onBackToGuide: () => void;
  onSelectChannel: (channel: Channel) => void;
  onPrevChannel: () => void;
  onNextChannel: () => void;
  onTuneChannelNumber: (
    digits: string,
  ) => { ok: true; channel: Channel } | { ok: false; error: string };
  onToggleFavorite: (channelId: string) => void;
  onSourceModeChange: (mode: PlayerSourceMode) => void;
  onSelectSidebarScope: (scope: SidebarGuideScope) => void;
  onSelectSidebarRegion: (region: WorldRegion) => void;
  onSelectSidebarLanguage: (lang: string) => void;
  onSelectSidebarCountry: (country: string) => void;
  onSidebarSearchChange: (q: string) => void;
  onRetrySidebarFeed: () => void;
  onOpenImporter: () => void;
  onDisconnectXtream: () => void;
}

/**
 * Dedicated TV-Screen Watch Page (`/watch/:channelNumber`).
 * Keeps live playback center-stage in a full-viewport theater layout with:
 * - Working Global Search right in the Watch top bar (name, #101, language, country)
 * - Back to Guide navigation
 * - Collapsible Channel Guide Sidebar to scroll channels & switch language/country without leaving TV mode
 */
export function WatchPage({
  channel,
  allChannels,
  sidebarChannels,
  sidebarScope,
  sidebarScopeCounts,
  sidebarRegion,
  sidebarRegionCounts,
  sidebarLanguage,
  sidebarCountry,
  sidebarSearch,
  sidebarLanguageBuckets,
  sidebarCountryBuckets,
  sidebarLoading,
  sidebarSyncingAll = false,
  sidebarError,
  proxyBaseUrl,
  relayKind,
  isFavorite,
  favoriteIds,
  epgEntry,
  epgPrograms,
  isLoadingXtreamEpg,
  xtreamSession,
  hasPrevChannel,
  hasNextChannel,
  shortcutsDisabled,
  onBackToGuide,
  onSelectChannel,
  onPrevChannel,
  onNextChannel,
  onTuneChannelNumber,
  onToggleFavorite,
  onSourceModeChange,
  onSelectSidebarScope,
  onSelectSidebarRegion,
  onSelectSidebarLanguage,
  onSelectSidebarCountry,
  onSidebarSearchChange,
  onRetrySidebarFeed,
  onOpenImporter,
  onDisconnectXtream,
}: WatchPageProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  // Keyboard shortcut: press 'G' to toggle the Channel Guide sidebar
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (shortcutsDisabled) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key.toLowerCase() === 'g') {
        event.preventDefault();
        setSidebarOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcutsDisabled]);

  const channelNumberLabel = formatChannelNumber(channel.channelNumber);
  const channelLang = resolveChannelLanguage(channel);
  const channelCountry = resolveChannelCountry(channel);

  return (
    <div
      data-testid="watch-page"
      className="relative z-10 flex min-h-screen flex-col bg-[#08080C] text-[#F4F4F5]"
    >
      {/* Sleek Single-Row TV Watch Header */}
      <header className="sticky top-0 z-30 border-b border-[#292930]/85 bg-[#0B0B0F]/95 backdrop-blur-md">
        <div className="flex h-14 items-center justify-between gap-2 px-3 sm:gap-4 sm:px-5">
          {/* Left: Back to Guide + Active Channel Identity */}
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={onBackToGuide}
              data-testid="back-to-guide-button"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#292930] bg-[#17171E] px-2.5 text-xs font-medium text-[#F4F4F5] transition-colors duration-200 hover:border-[#D51D45]/70 hover:bg-[#1B1B23] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45] sm:px-3"
            >
              <ArrowLeft className="h-3.5 w-3.5 text-[#D51D45]" aria-hidden="true" />
              <span className="hidden sm:inline">Back to Guide</span>
              <span className="sm:hidden">Guide</span>
            </button>

            <span
              aria-hidden="true"
              className="hidden h-5 w-px shrink-0 bg-[#292930] sm:block"
            />

            <div className="flex min-w-0 items-center gap-2">
              <span className="font-mono shrink-0 text-xs font-bold tabular-nums text-[#D51D45]">
                CH {channelNumberLabel}
              </span>
              <span className="font-display truncate text-xs font-semibold text-[#F4F4F5] sm:text-sm">
                {channel.name}
              </span>
              <span className="hidden shrink-0 text-xs text-[#71717A] xl:inline">
                · {channelLang} · {channelCountry}
              </span>
            </div>
          </div>

          {/* Center: Working Global Search right inside the Watch Page header */}
          <GlobalChannelSearch
            channels={allChannels}
            activeChannelId={channel.id}
            onSelectChannel={onSelectChannel}
            placeholder="Search channel name, #101, language, country..."
            inputId="watch-top-channel-search"
            testIdPrefix="top-nav-search"
            className="hidden w-72 md:block lg:w-96"
          />

          {/* Right: Mobile Search + Channel Guide Sidebar Toggle + Import */}
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileSearchOpen((open) => !open)}
              aria-label={mobileSearchOpen ? 'Close search' : 'Search channels'}
              aria-expanded={mobileSearchOpen}
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#292930] bg-[#17171E] text-[#A1A1AA] transition-colors hover:border-[#3F3F4A] hover:text-[#F4F4F5] md:hidden"
            >
              {mobileSearchOpen ? (
                <X className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Search className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setSidebarOpen((open) => !open)}
              aria-expanded={sidebarOpen}
              data-testid="watch-sidebar-toggle"
              className={`inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-3 text-xs font-semibold transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45] ${
                sidebarOpen
                  ? 'border-[#D51D45] bg-[#D51D45] text-white'
                  : 'border-[#292930] bg-[#17171E] text-[#F4F4F5] hover:border-[#D51D45]/70 hover:bg-[#1B1B23]'
              }`}
            >
              {sidebarOpen ? (
                <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <PanelRightOpen className="h-3.5 w-3.5 text-[#D51D45]" aria-hidden="true" />
              )}
              <span>Channels</span>
            </button>

            <button
              type="button"
              onClick={onOpenImporter}
              aria-label="Import Playlist"
              className="hidden h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#292930] bg-[#17171E] px-2.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:border-[#3F3F4A] hover:text-[#F4F4F5] sm:inline-flex"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">Import</span>
            </button>
          </div>
        </div>

        {/* Expandable mobile search row */}
        {mobileSearchOpen && (
          <div className="border-t border-[#292930] bg-[#0B0B0F] px-3 py-2.5 md:hidden">
            <GlobalChannelSearch
              channels={allChannels}
              activeChannelId={channel.id}
              onSelectChannel={(ch) => {
                setMobileSearchOpen(false);
                onSelectChannel(ch);
              }}
              placeholder="Search channel name, #101, language..."
              inputId="watch-mobile-channel-search"
              testIdPrefix="mobile-top-nav-search"
              autoFocus
            />
          </div>
        )}
      </header>

      {/* Main TV Theater Stage + Collapsible Channel Guide Sidebar */}
      <div className="flex min-h-0 flex-1">
        <main className="min-w-0 flex-1 px-3 py-4 sm:px-6 lg:px-8">
          <div className="mx-auto w-full max-w-[1360px]">
            <HybridPlayer
              variant="watch"
              channel={channel}
              allChannels={allChannels}
              proxyBaseUrl={proxyBaseUrl}
              relayKind={relayKind}
              isFavorite={isFavorite}
              hasPrevChannel={hasPrevChannel}
              hasNextChannel={hasNextChannel}
              sidebarOpen={sidebarOpen}
              shortcutsDisabled={shortcutsDisabled}
              onToggleSidebar={() => setSidebarOpen((open) => !open)}
              onToggleFavorite={onToggleFavorite}
              onPrevChannel={onPrevChannel}
              onNextChannel={onNextChannel}
              onSelectChannel={onSelectChannel}
              onTuneChannelNumber={onTuneChannelNumber}
              onSourceModeChange={onSourceModeChange}
            />

            <NowPlayingBar
              variant="watch"
              epgEntry={epgEntry}
              isLoading={isLoadingXtreamEpg}
            />

            {xtreamSession && (
              <div className="mt-4 flex items-center justify-between gap-3 rounded-md border border-[#D51D45]/35 bg-[#17171E] px-4 py-2.5 text-xs">
                <span className="truncate text-[#F4F4F5]">
                  In-memory Xtream session active ·{' '}
                  <span className="font-mono text-[#A1A1AA]">
                    {xtreamSession.playlist.sourceLabel}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={onDisconnectXtream}
                  className="inline-flex shrink-0 items-center gap-1.5 font-medium text-[#D51D45] transition-colors hover:text-[#F02D58]"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Disconnect</span>
                </button>
              </div>
            )}
          </div>
        </main>

        <WatchSidebar
          isOpen={sidebarOpen}
          activeChannelId={channel.id}
          channels={sidebarChannels}
          scope={sidebarScope}
          scopeCounts={sidebarScopeCounts}
          selectedRegion={sidebarRegion}
          regionCounts={sidebarRegionCounts}
          selectedLanguage={sidebarLanguage}
          selectedCountry={sidebarCountry}
          searchQuery={sidebarSearch}
          languageBuckets={sidebarLanguageBuckets}
          countryBuckets={sidebarCountryBuckets}
          favoriteIds={favoriteIds}
          epgPrograms={epgPrograms}
          isLoading={sidebarLoading}
          isSyncingAll={sidebarSyncingAll}
          error={sidebarError}
          onClose={() => setSidebarOpen(false)}
          onSelectScope={onSelectSidebarScope}
          onSelectRegion={onSelectSidebarRegion}
          onSelectLanguage={onSelectSidebarLanguage}
          onSelectCountry={onSelectSidebarCountry}
          onSearchChange={onSidebarSearchChange}
          onSelectChannel={onSelectChannel}
          onToggleFavorite={onToggleFavorite}
          onRetry={onRetrySidebarFeed}
        />
      </div>
    </div>
  );
}
