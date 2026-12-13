import { Plus } from 'lucide-react';

export type NavSection = 'discover' | 'favorites';

interface TopNavProps {
  activeSection: NavSection;
  favoriteCount: number;
  onSelectSection: (section: NavSection) => void;
  onOpenImporter: () => void;
}

export function TopNav({
  activeSection,
  favoriteCount,
  onSelectSection,
  onOpenImporter,
}: TopNavProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-purple-900/10 bg-[#FAF8FA]/75 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:gap-8 sm:px-6 lg:px-8">
        {/* Zone 1: Understated editorial wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onSelectSection('discover');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="font-display shrink-0 whitespace-nowrap text-xs font-semibold tracking-[0.2em] text-[#1F1D2B] transition-colors duration-200 hover:text-[#7C69EF] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#7C69EF] sm:text-sm sm:tracking-[0.28em]"
        >
          THIRD TAIL
        </a>

        {/* Zone 2: Minimalist underline navigation links */}
        <nav
          aria-label="Primary"
          className="flex items-center gap-4 sm:gap-9"
        >
          <button
            type="button"
            onClick={() => onSelectSection('discover')}
            aria-current={activeSection === 'discover' ? 'page' : undefined}
            className={`group relative whitespace-nowrap py-5 text-sm font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#7C69EF] ${
              activeSection === 'discover'
                ? 'text-[#1F1D2B]'
                : 'text-[#6E6B7B] hover:text-[#1F1D2B]'
            }`}
          >
            Discover
            <span
              className={`absolute bottom-0 left-0 right-0 h-[2px] origin-left bg-[#7C69EF] transition-transform duration-300 ease-out ${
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
            className={`group relative flex items-center gap-1.5 whitespace-nowrap py-5 text-sm font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#7C69EF] ${
              activeSection === 'favorites'
                ? 'text-[#1F1D2B]'
                : 'text-[#6E6B7B] hover:text-[#1F1D2B]'
            }`}
          >
            <span>Favorites</span>
            {favoriteCount > 0 && (
              <>
                {' '}
                <span className="font-mono text-xs tabular-nums text-[#7C69EF]">
                  {favoriteCount}
                </span>
              </>
            )}
            <span
              className={`absolute bottom-0 left-0 right-0 h-[2px] origin-left bg-[#7C69EF] transition-transform duration-300 ease-out ${
                activeSection === 'favorites'
                  ? 'scale-x-100'
                  : 'scale-x-0 group-hover:scale-x-50'
              }`}
            />
          </button>
        </nav>

        {/* Zone 3: Single sleek translucent action button */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={onOpenImporter}
            aria-label="Import Playlist"
            className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[2px] border border-purple-900/15 bg-white/60 px-2.5 text-xs font-medium tracking-wide text-[#1F1D2B] backdrop-blur-md transition-all duration-200 hover:border-[#7C69EF] hover:bg-white/90 hover:text-[#7C69EF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7C69EF] sm:gap-2 sm:px-4 sm:text-sm"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="sm:hidden">Import</span>
            <span className="hidden sm:inline">Import Playlist</span>
          </button>
        </div>
      </div>
    </header>
  );
}
