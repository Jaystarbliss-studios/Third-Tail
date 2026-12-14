import { useState } from 'react';
import { Clock, RotateCcw } from 'lucide-react';
import type { Channel } from '../types/channel';

interface RecentlyWatchedStripProps {
  channels: Channel[];
  activeChannelId: string;
  onSelectChannel: (channel: Channel) => void;
  onClearRecent?: () => void;
}

function RecentLogoTile({ channel }: { channel: Channel }) {
  const [imgFailed, setImgFailed] = useState(false);

  const initials = channel.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-[#292930] bg-[#101014] p-1">
      {channel.logoUrl && !imgFailed ? (
        <img
          src={channel.logoUrl}
          alt={`${channel.name} logo`}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-contain"
        />
      ) : (
        <span
          aria-hidden="true"
          className="font-display text-xs font-bold tracking-wider text-[#A1A1AA]"
        >
          {initials || 'TV'}
        </span>
      )}
    </div>
  );
}

/**
 * Horizontal dark discovery rail for Recently Watched channels (max 8 items, persisted in localStorage).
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
      className="mx-auto w-full max-w-7xl px-4 pt-9 sm:px-6 lg:px-10"
    >
      <div className="mb-3.5 flex items-baseline justify-between gap-4">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-[#D51D45]" aria-hidden="true" />
          <h2
            id="recent-heading"
            className="font-display text-base font-bold tracking-tight text-[#F4F4F5] sm:text-lg"
          >
            Recently Watched
          </h2>
          <span className="font-mono text-xs tabular-nums text-[#71717A]">
            {channels.length}
          </span>
        </div>

        {onClearRecent && (
          <button
            type="button"
            onClick={onClearRecent}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#71717A] transition-colors duration-200 hover:text-[#F4F4F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45]"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Clear</span>
          </button>
        )}
      </div>

      <div className="no-scrollbar flex items-stretch gap-3 overflow-x-auto pb-1">
        {channels.map((channel) => {
          const isActive = channel.id === activeChannelId;

          return (
            <button
              key={channel.id}
              type="button"
              onClick={() => onSelectChannel(channel)}
              aria-pressed={isActive}
              className={`group flex w-[224px] shrink-0 items-center gap-3 rounded-lg border px-3.5 py-3 text-left transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45] ${
                isActive
                  ? 'border-[#D51D45]/75 bg-[#1B1B23] text-[#F4F4F5]'
                  : 'border-[#292930] bg-[#17171E] text-[#F4F4F5] hover:border-[#3F3F4A] hover:bg-[#1B1B23]'
              }`}
            >
              <RecentLogoTile channel={channel} />

              <div className="min-w-0 flex-1">
                <span className="font-display block truncate text-sm font-semibold tracking-tight text-[#F4F4F5] group-hover:text-white">
                  {channel.name}
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-[#71717A]">
                  {typeof channel.channelNumber === 'number' && (
                    <span className="mr-1.5 font-mono font-semibold tabular-nums text-[#A1A1AA]">
                      {String(channel.channelNumber).padStart(3, '0')}
                    </span>
                  )}
                  {channel.category} · {channel.sourceType}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
