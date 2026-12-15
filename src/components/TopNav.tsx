import { useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import type { Channel } from '../types/channel';
import { GlobalChannelSearch } from './GlobalChannelSearch';
import { PWAInstallButton } from './PWAInstallButton';

export type NavSection = 'discover' | 'favorites';

interface TopNavProps {
  activeSection: NavSection;
  favoriteCount: number;
  allChannels: Channel[];
  onSelectSection: (section: NavSection) => void;
  onSelectChannel: (channel: Channel) => void;
  onOpenImporter: () => void;
}

export function TopNav({
  activeSection,
  favoriteCount,
  allChannels,
  onSelectSection,
  onSelectChannel,
  onOpenImporter,
}: TopNavProps) {
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  return (
    <header className="sticky top-0 z-30 border-b border-[#292930]/85 bg-[#0B0B0F]/92 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-3 sm:gap-6 sm:px-6 lg:px-10">
        {/* Zone 1: Third Tail Brand Emblem + Wordmark */}
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onSelectSection('discover');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="group inline-flex shrink-0 items-center gap-2 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D51D45] sm:gap-2.5"
        >
          <span
            aria-hidden="true"
            className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-md border border-[#292930] bg-[#05080F] transition-colors duration-200 group-hover:border-[#D51D45]/70 sm:h-8 sm:w-8"
          >
            <img
              src="/logo-mark.png"
              alt=""
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </span>
          <span className="font-display text-xs font-bold tracking-[0.11em] text-[#F4F4F5] transition-colors duration-200 group-hover:text-white sm:text-[15px] sm:tracking-[0.2em]">
            THIRD TAIL
          </span>
        </a>

        {/* Zone 2: Clean single-line text links */}
        <nav
          aria-label="Primary"
          className="flex items-center gap-3.5 sm:gap-7"
        >
          <button
            type="button"
            onClick={() => onSelectSection('discover')}
            aria-current={activeSection === 'discover' ? 'page' : undefined}
            className={`group relative whitespace-nowrap py-5 text-[13px] font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D51D45] sm:text-sm ${
              activeSection === 'discover'
                ? 'text-[#F4F4F5]'
                : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
            }`}
          >
            Discover
            <span
              className={`absolute bottom-0 left-0 right-0 h-[2px] origin-left bg-[#D51D45] transition-transform duration-200 ease-out ${
                activeSection === 'discover'
                  ? 'scale-x-100'
                  : 'scale-x-0 group-hover:scale-x-50'
              }`}
            />
          </button>

          <button
            type="button"
            onClick={() => onSelectSection('favorites')}
            aria-current={activeSection === 'favorites' ? 'page' : undefined}
            className={`group relative flex items-center gap-1 whitespace-nowrap py-5 text-[13px] font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D51D45] sm:gap-1.5 sm:text-sm ${
              activeSection === 'favorites'
                ? 'text-[#F4F4F5]'
                : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
            }`}
          >
            <span>Favorites</span>
            {favoriteCount > 0 && (
              <>
                {' '}
                <span className="font-mono text-xs tabular-nums text-[#D51D45]">
                  {favoriteCount}
                </span>
              </>
            )}
            <span
              className={`absolute bottom-0 left-0 right-0 h-[2px] origin-left bg-[#D51D45] transition-transform duration-200 ease-out ${
                activeSection === 'favorites'
                  ? 'scale-x-100'
                  : 'scale-x-0 group-hover:scale-x-50'
              }`}
            />
          </button>
        </nav>

        {/* Zone 3: Real working Global Channel Search + Import Playlist Action */}
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <GlobalChannelSearch
            channels={allChannels}
            onSelectChannel={onSelectChannel}
            placeholder="Search channel or #101..."
            inputId="top-nav-channel-search"
            testIdPrefix="top-nav-search"
            className="hidden w-56 md:block lg:w-72"
          />

          <button
            type="button"
            onClick={() => setMobileSearchOpen((prev) => !prev)}
            aria-label={mobileSearchOpen ? 'Close channel search' : 'Search channels'}
            aria-expanded={mobileSearchOpen}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#292930] bg-[#17171E] text-[#A1A1AA] transition-colors hover:border-[#3F3F4A] hover:text-[#F4F4F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45] md:hidden"
          >
            {mobileSearchOpen ? (
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          <PWAInstallButton />

          <button
            type="button"
            onClick={onOpenImporter}
            aria-label="Import Playlist"
            title="Import Playlist"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-md border border-[#D51D45]/45 bg-[#D51D45]/12 text-xs font-medium text-[#F4F4F5] transition-colors duration-200 hover:border-[#D51D45] hover:bg-[#D51D45] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45] sm:h-9 sm:w-auto sm:gap-2 sm:px-3.5"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Import Playlist</span>
          </button>
        </div>
      </div>

      {/* Expandable working top search bar on mobile viewports */}
      {mobileSearchOpen && (
        <div className="border-t border-[#292930] bg-[#0B0B0F] px-3 py-2.5 md:hidden">
          <GlobalChannelSearch
            channels={allChannels}
            onSelectChannel={(ch) => {
              setMobileSearchOpen(false);
              onSelectChannel(ch);
            }}
            placeholder="Search channel name, #101, language..."
            inputId="mobile-top-nav-channel-search"
            testIdPrefix="mobile-top-nav-search"
            autoFocus
          />
        </div>
      )}
    </header>
  );
}
