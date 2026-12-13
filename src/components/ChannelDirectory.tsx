import { useState } from 'react';
import { Loader2, Play, RefreshCw, Search, Star, X } from 'lucide-react';
import type { Channel, DirectoryCategory, EpgProgramMap } from '../types/channel';
import { DIRECTORY_CATEGORIES } from '../lib/channelFilters';
import { lookupEpgForChannel } from '../lib/epgParser';

interface ChannelDirectoryProps {
  view: 'discover' | 'favorites';
  channels: Channel[];
  activeChannelId: string;
  selectedCategory: DirectoryCategory;
  categoryCounts: Partial<Record<DirectoryCategory, number>>;
  epgPrograms: EpgProgramMap;
  isLoadingCategory: boolean;
  categoryError: string | null;
  searchQuery: string;
  favoriteIds: Set<string>;
  onSelectCategory: (category: DirectoryCategory) => void;
  onRetryCategory: () => void;
  onSearchChange: (query: string) => void;
  onSelectChannel: (channel: Channel) => void;
  onToggleFavorite: (channelId: string) => void;
  onOpenImporter: () => void;
  onSwitchToDiscover: () => void;
}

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
  selectedCategory,
  categoryCounts,
  epgPrograms,
  isLoadingCategory,
  categoryError,
  searchQuery,
  favoriteIds,
  onSelectCategory,
  onRetryCategory,
  onSearchChange,
  onSelectChannel,
  onToggleFavorite,
  onOpenImporter,
  onSwitchToDiscover,
}: ChannelDirectoryProps) {
  return (
    <section
      aria-labelledby="directory-heading"
      className="mx-auto w-full max-w-6xl px-4 pb-20 pt-10 sm:px-6 lg:px-8"
    >
      {/* Editorial Filter Bar: Live Category Tabs + Borderless Search */}
      <div className="flex flex-col justify-between gap-4 border-b border-purple-900/10 pb-0 lg:flex-row lg:items-end">
        {view === 'discover' ? (
          <div
            role="tablist"
            aria-label="Channel categories"
            className="-mb-px flex items-center gap-5 overflow-x-auto sm:gap-6"
          >
            <h2 id="directory-heading" className="sr-only">
              Channel Directory
            </h2>
            {DIRECTORY_CATEGORIES.map((category) => {
              const isSelected = selectedCategory === category;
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
        ) : (
          <div className="pb-3.5">
            <h2
              id="directory-heading"
              className="font-display text-lg font-semibold tracking-tight text-[#1F1D2B]"
            >
              Saved Channels
            </h2>
          </div>
        )}

        {/* Borderless minimalist search input */}
        <div className="relative flex w-full items-center pb-2.5 lg:w-64">
          <Search
            className="pointer-events-none h-4 w-4 shrink-0 text-[#6E6B7B]"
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
            placeholder="Filter channels..."
            className="w-full border-0 bg-transparent px-2.5 py-1 text-sm text-[#1F1D2B] placeholder:text-[#6E6B7B]/70 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear channel search"
              className="flex h-7 w-7 items-center justify-center text-[#6E6B7B] transition-colors hover:text-[#1F1D2B]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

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
            Loading {selectedCategory} live directory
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
            Could not load {selectedCategory} feed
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
                    <div className="flex items-center gap-2.5">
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

                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#6E6B7B]">
                      <span>{channel.category}</span>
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

                    {epgNow && (
                      <p className="mt-0.5 truncate text-xs text-[#1F1D2B]/75">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-[#7C69EF]">
                          Now
                        </span>{' '}
                        · {epgNow.title}
                      </p>
                    )}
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
