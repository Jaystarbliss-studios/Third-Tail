import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Search, X } from 'lucide-react';
import type { Channel } from '../types/channel';
import {
  formatChannelNumber,
  resolveChannelCountry,
  resolveChannelLanguage,
  searchGlobalChannels,
} from '../lib/channelGuide';

interface GlobalChannelSearchProps {
  channels: Channel[];
  activeChannelId?: string | null;
  onSelectChannel: (channel: Channel) => void;
  placeholder?: string;
  inputId?: string;
  testIdPrefix?: string;
  className?: string;
  autoFocus?: boolean;
}

/**
 * Interactive top-bar channel search with instant dropdown results.
 * Matches by 3-digit channel number, channel name, spoken language, or country,
 * and opens the selected channel's Watch Page immediately on click or Enter.
 */
export function GlobalChannelSearch({
  channels,
  activeChannelId,
  onSelectChannel,
  placeholder = 'Search Superman, Avengers, TVC, #151...',
  inputId = 'global-channel-search',
  testIdPrefix = 'top-nav-search',
  className = '',
  autoFocus = false,
}: GlobalChannelSearchProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(
    () => searchGlobalChannels(channels, query, 10),
    [channels, query],
  );

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query]);

  useEffect(() => {
    if (autoFocus) {
      inputRef.current?.focus();
    }
  }, [autoFocus]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const commitSelection = (channel: Channel) => {
    onSelectChannel(channel);
    setQuery('');
    setOpen(false);
    inputRef.current?.blur();
  };

  const trimmed = query.trim();
  const showDropdown = open && trimmed.length > 0;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="flex h-9 items-center rounded-md border border-[#292930] bg-[#17171E]/95 px-2.5 transition-colors duration-200 focus-within:border-[#D51D45]">
        <Search
          className="pointer-events-none h-3.5 w-3.5 shrink-0 text-[#71717A]"
          aria-hidden="true"
        />
        <label htmlFor={inputId} className="sr-only">
          Search channels by name, 3-digit channel number, language, or country
        </label>
        <input
          ref={inputRef}
          id={inputId}
          data-testid={`${testIdPrefix}-input`}
          type="text"
          enterKeyHint="search"
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls={`${inputId}-listbox`}
          aria-autocomplete="list"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && results.length > 0) {
              e.preventDefault();
              setOpen(true);
              setHighlightedIndex((prev) => (prev + 1) % results.length);
            } else if (e.key === 'ArrowUp' && results.length > 0) {
              e.preventDefault();
              setOpen(true);
              setHighlightedIndex(
                (prev) => (prev - 1 + results.length) % results.length,
              );
            } else if (e.key === 'Enter' && results.length > 0) {
              e.preventDefault();
              const chosen = results[highlightedIndex] ?? results[0];
              if (chosen) commitSelection(chosen);
            } else if (e.key === 'Escape') {
              setOpen(false);
              inputRef.current?.blur();
            }
          }}
          placeholder={placeholder}
          className="h-full w-full min-w-0 bg-transparent px-2 text-xs text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none sm:text-[13px]"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#71717A] transition-colors hover:text-[#F4F4F5]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {showDropdown && (
        <div
          id={`${inputId}-listbox`}
          role="listbox"
          aria-label="Matching channels"
          data-testid={`${testIdPrefix}-results`}
          className="absolute left-0 right-0 top-11 z-50 max-h-80 overflow-y-auto rounded-lg border border-[#292930] bg-[#101014] p-1.5 shadow-2xl shadow-black/85"
        >
          {results.length === 0 ? (
            <p className="px-3 py-3 text-xs text-[#71717A]">
              No channels match &ldquo;{trimmed}&rdquo;. Try a 3-digit channel number like 101 or a language like German.
            </p>
          ) : (
            results.map((item, idx) => {
              const numLabel = formatChannelNumber(item.channelNumber);
              const lang = resolveChannelLanguage(item);
              const country = resolveChannelCountry(item);
              const isCurrent = Boolean(activeChannelId && item.id === activeChannelId);
              const isHighlighted = idx === highlightedIndex;

              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={isHighlighted}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    commitSelection(item);
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left transition-colors ${
                    isHighlighted
                      ? 'bg-[#1B1B23] text-white'
                      : 'text-[#F4F4F5] hover:bg-[#17171E]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="font-mono w-12 shrink-0 text-xs font-semibold tabular-nums text-[#D51D45]">
                      {numLabel}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[#F4F4F5] sm:text-[13px]">
                        {item.name}
                      </p>
                      <p className="truncate text-[11px] text-[#71717A]">
                        {item.category} · {lang} · {country}
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#D51D45]">
                    <Play className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                    <span>{isCurrent ? 'Watching' : 'Watch'}</span>
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
