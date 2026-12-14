import { useEffect, useState } from 'react';
import type { EpgEntry } from '../types/channel';
import {
  formatEpgStartTime,
  formatEpgTimeRange,
  getEpgProgressPercent,
} from '../lib/epgParser';

interface NowPlayingBarProps {
  variant?: 'default' | 'watch';
  epgEntry?: EpgEntry;
  isLoading?: boolean;
}

/**
 * Minimalist dark-cinema "Now Playing & Up Next" bar rendered directly beneath HybridPlayer.
 * - Left: NOW PLAYING crimson micro-label + current show title (or "Live Broadcast" fallback)
 * - Right: Muted "UP NEXT · HH:MM — [Next Show Title]" when available
 * - Bottom: Razor-thin (h-[2px]) crimson progress bar (#D51D45 on #292930) updating every 30s
 */
export function NowPlayingBar({
  variant = 'default',
  epgEntry,
  isLoading = false,
}: NowPlayingBarProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => clearInterval(interval);
  }, [epgEntry?.now?.start, epgEntry?.now?.end]);

  const nowProgram = epgEntry?.now;
  const nextProgram = epgEntry?.next;

  const progressPercent = nowProgram
    ? getEpgProgressPercent(nowProgram.start, nowProgram.end, nowMs)
    : 0;

  return (
    <section
      aria-label="Program guide now playing"
      data-testid="now-playing-bar"
      className={
        variant === 'watch'
          ? 'w-full pt-3.5'
          : 'mx-auto w-full max-w-7xl px-4 pt-3.5 sm:px-6 lg:px-10'
      }
    >
      <div
        className={`${
          variant === 'watch' ? 'w-full' : 'mx-auto max-w-5xl'
        } border-b border-[#292930] pb-4`}
      >
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-baseline sm:gap-6">
          {/* Left: NOW PLAYING micro-label + current show title */}
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <span className="font-mono shrink-0 text-[10px] font-medium uppercase tracking-[0.18em] text-[#D51D45]">
              Now Playing
            </span>
            <span
              data-testid="now-playing-title"
              className="font-display truncate text-sm font-semibold text-[#F4F4F5]"
            >
              {isLoading
                ? 'Checking schedule...'
                : nowProgram?.title || 'Live Broadcast'}
            </span>
            {nowProgram && (
              <span className="font-mono shrink-0 text-[11px] tabular-nums text-[#71717A]">
                {formatEpgTimeRange(nowProgram.start, nowProgram.end)}
              </span>
            )}
          </div>

          {/* Right: Muted UP NEXT · HH:MM — [Next Show Title] */}
          {nextProgram && (
            <p
              data-testid="up-next-title"
              className="truncate text-xs text-[#A1A1AA] sm:max-w-[46%] sm:text-right"
            >
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#71717A]">
                Up Next · {formatEpgStartTime(nextProgram.start)}
              </span>{' '}
              — {nextProgram.title}
            </p>
          )}
        </div>

        {/* Center/Bottom: Razor-thin h-[2px] crimson progress bar (#D51D45 on #292930) */}
        <div
          role={nowProgram ? 'progressbar' : undefined}
          aria-valuenow={nowProgram ? progressPercent : undefined}
          aria-valuemin={nowProgram ? 0 : undefined}
          aria-valuemax={nowProgram ? 100 : undefined}
          aria-label={nowProgram ? 'Current program progress' : undefined}
          className="mt-2.5 h-[2px] w-full overflow-hidden rounded-full bg-[#292930]"
        >
          <div
            data-testid="now-playing-progress"
            className="h-full bg-[#D51D45] transition-[width] duration-700 ease-out"
            style={{ width: `${nowProgram ? progressPercent : 0}%` }}
          />
        </div>
      </div>
    </section>
  );
}
