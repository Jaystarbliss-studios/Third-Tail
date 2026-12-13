import { useEffect, useState } from 'react';
import type { EpgEntry } from '../types/channel';
import {
  formatEpgStartTime,
  formatEpgTimeRange,
  getEpgProgressPercent,
} from '../lib/epgParser';

interface NowPlayingBarProps {
  epgEntry?: EpgEntry;
  isLoading?: boolean;
}

/**
 * Minimalist editorial "Now Playing & Up Next" bar rendered directly beneath HybridPlayer.
 * - Left: NOW PLAYING micro-label + current show title (or "Live Broadcast" fallback)
 * - Right: Muted "UP NEXT · HH:MM — [Next Show Title]" when available
 * - Bottom: Razor-thin (h-[2px]) soft purple progress bar (#7C69EF on #EDE6FA) updating every 30s
 */
export function NowPlayingBar({ epgEntry, isLoading = false }: NowPlayingBarProps) {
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
      className="mx-auto w-full max-w-6xl px-4 pt-3 sm:px-6 lg:px-8"
    >
      <div className="mx-auto max-w-[900px] border-b border-purple-900/10 pb-3.5">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-baseline sm:gap-6">
          {/* Left: NOW PLAYING micro-label + current show title */}
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <span className="font-mono shrink-0 text-[10px] font-medium uppercase tracking-[0.18em] text-[#7C69EF]">
              Now Playing
            </span>
            <span
              data-testid="now-playing-title"
              className="font-display truncate text-sm font-medium text-[#1F1D2B]"
            >
              {isLoading
                ? 'Checking schedule...'
                : nowProgram?.title || 'Live Broadcast'}
            </span>
            {nowProgram && (
              <span className="font-mono shrink-0 text-[11px] tabular-nums text-[#6E6B7B]">
                {formatEpgTimeRange(nowProgram.start, nowProgram.end)}
              </span>
            )}
          </div>

          {/* Right: Muted UP NEXT · HH:MM — [Next Show Title] */}
          {nextProgram && (
            <p
              data-testid="up-next-title"
              className="truncate text-xs text-[#6E6B7B] sm:max-w-[46%] sm:text-right"
            >
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#6E6B7B]/85">
                Up Next · {formatEpgStartTime(nextProgram.start)}
              </span>{' '}
              — {nextProgram.title}
            </p>
          )}
        </div>

        {/* Center/Bottom: Razor-thin h-[2px] soft purple progress bar (#7C69EF on #EDE6FA) */}
        <div
          role={nowProgram ? 'progressbar' : undefined}
          aria-valuenow={nowProgram ? progressPercent : undefined}
          aria-valuemin={nowProgram ? 0 : undefined}
          aria-valuemax={nowProgram ? 100 : undefined}
          aria-label={nowProgram ? 'Current program progress' : undefined}
          className="mt-2.5 h-[2px] w-full overflow-hidden bg-[#EDE6FA]"
        >
          <div
            data-testid="now-playing-progress"
            className="h-full bg-[#7C69EF] transition-[width] duration-700 ease-out"
            style={{ width: `${nowProgram ? progressPercent : 0}%` }}
          />
        </div>
      </div>
    </section>
  );
}
