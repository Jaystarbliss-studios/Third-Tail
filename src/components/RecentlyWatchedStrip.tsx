import { Clock, RotateCcw } from 'lucide-react';
import type { Channel } from '../types/channel';

interface RecentlyWatchedStripProps {
  channels: Channel[];
  activeChannelId: string;
  onSelectChannel: (channel: Channel) => void;
  onClearRecent?: () => void;
}

/**
 * Lightweight editorial Recently Watched strip (max 8 items, persisted in localStorage)
 * letting users jump immediately back into recent channels.
 */
export function RecentlyWatchedStrip({
  channels,
  activeChannelId,
  onSelectChannel,
  onClearRecent,
}: RecentlyWatchedStripProps) {
  if (channels.length === 0) return null;

  return (
    <section
      aria-labelledby="recent-heading"
      data-testid="recently-watched-strip"
      className="mx-auto w-full max-w-6xl px-4 pt-8 sm:px-6 lg:px-8"
    >
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <div className="flex items-center gap-2">
          <Clock className="h-3.5 w-3.5 text-[#7C69EF]" aria-hidden="true" />
          <h2
            id="recent-heading"
            className="font-display text-sm font-semibold tracking-tight text-[#1F1D2B]"
          >
            Recently Watched
          </h2>
          <span className="font-mono text-[11px] tabular-nums text-[#6E6B7B]">
            {channels.length}
          </span>
        </div>

        {onClearRecent && (
          <button
            type="button"
            onClick={onClearRecent}
            className="inline-flex items-center gap-1 text-xs text-[#6E6B7B] transition-colors hover:text-[#7C69EF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7C69EF]"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Clear</span>
          </button>
        )}
      </div>

      <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1">
        {channels.map((channel) => {
          const isActive = channel.id === activeChannelId;
          return (
            <button
              key={channel.id}
              type="button"
              onClick={() => onSelectChannel(channel)}
              aria-pressed={isActive}
              className={`group flex shrink-0 flex-col justify-between rounded-[2px] border px-3.5 py-2.5 text-left transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7C69EF] ${
                isActive
                  ? 'border-[#7C69EF]/45 bg-[#EDE6FA]/70 text-[#1F1D2B]'
                  : 'border-purple-900/10 bg-white/55 text-[#1F1D2B] backdrop-blur-sm hover:border-[#7C69EF]/40 hover:bg-white/85'
              }`}
            >
              <span className="font-display max-w-[180px] truncate text-xs font-semibold tracking-tight group-hover:text-[#7C69EF]">
                {channel.name}
              </span>
              <span className="mt-1 font-mono text-[10px] text-[#6E6B7B]">
                {channel.sourceType}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
