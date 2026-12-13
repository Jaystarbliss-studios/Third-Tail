import type { Channel, ChannelArtworkTheme } from '../types/channel';

interface FeaturedStripProps {
  channels: Channel[];
  activeChannelId: string;
  onSelectChannel: (channel: Channel) => void;
}

/**
 * Art-directed broadcast artwork backdrop for Featured Showcase tiles.
 * Renders crisp editorial vector compositions with zero fragile external image links.
 */
function FeaturedTileArtwork({ theme }: { theme?: ChannelArtworkTheme }) {
  switch (theme) {
    case 'aljazeera':
      return (
        <svg
          viewBox="0 0 480 270"
          preserveAspectRatio="xMidYMid slice"
          className="h-full w-full"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="art-aje-bg" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#1B1928" />
              <stop offset="52%" stopColor="#3B2E4E" />
              <stop offset="100%" stopColor="#B87A3D" />
            </linearGradient>
            <radialGradient id="art-aje-glow" cx="76%" cy="28%" r="55%">
              <stop offset="0%" stopColor="#F5C77E" stopOpacity="0.65" />
              <stop offset="58%" stopColor="#B87A3D" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#1B1928" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="480" height="270" fill="url(#art-aje-bg)" />
          <rect width="480" height="270" fill="url(#art-aje-glow)" />
          <path
            d="M320 20 C 375 72, 385 150, 326 218"
            stroke="#F5D7A4"
            strokeOpacity="0.45"
            strokeWidth="2"
            fill="none"
          />
          <path
            d="M350 38 C 400 84, 412 150, 358 210"
            stroke="#F5D7A4"
            strokeOpacity="0.22"
            strokeWidth="1.2"
            fill="none"
          />
          <rect x="36" y="42" width="46" height="3" fill="#F5C77E" fillOpacity="0.85" />
        </svg>
      );

    case 'redbull':
      return (
        <svg
          viewBox="0 0 480 270"
          preserveAspectRatio="xMidYMid slice"
          className="h-full w-full"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="art-rb-bg" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#141838" />
              <stop offset="55%" stopColor="#262B66" />
              <stop offset="100%" stopColor="#B8254E" />
            </linearGradient>
            <radialGradient id="art-rb-sun" cx="68%" cy="34%" r="48%">
              <stop offset="0%" stopColor="#FFCA57" stopOpacity="0.72" />
              <stop offset="52%" stopColor="#E12D58" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#141838" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="480" height="270" fill="url(#art-rb-bg)" />
          <rect width="480" height="270" fill="url(#art-rb-sun)" />
          <polygon
            points="0,270 165,126 290,205 415,104 480,165 480,270"
            fill="#0F1024"
            fillOpacity="0.42"
          />
          <line x1="36" y1="46" x2="102" y2="46" stroke="#FFCA57" strokeOpacity="0.7" strokeWidth="2" />
        </svg>
      );

    case 'nickelodeon':
      return (
        <svg
          viewBox="0 0 480 270"
          preserveAspectRatio="xMidYMid slice"
          className="h-full w-full"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="art-nick-bg" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FF7A2F" />
              <stop offset="52%" stopColor="#F25C3B" />
              <stop offset="100%" stopColor="#5C2D91" />
            </linearGradient>
            <radialGradient id="art-nick-glow" cx="72%" cy="28%" r="58%">
              <stop offset="0%" stopColor="#FFD394" stopOpacity="0.85" />
              <stop offset="60%" stopColor="#FF8E42" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#FF7A2F" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="480" height="270" fill="url(#art-nick-bg)" />
          <rect width="480" height="270" fill="url(#art-nick-glow)" />
          <circle cx="368" cy="78" r="88" fill="#FFF2E0" fillOpacity="0.16" />
          <circle cx="368" cy="78" r="52" fill="#FFF2E0" fillOpacity="0.2" />
          <path
            d="M-20 190 C 90 120, 210 230, 340 140 C 410 92, 460 110, 510 85 L 510 280 L -20 280 Z"
            fill="#2B143D"
            fillOpacity="0.34"
          />
        </svg>
      );

    case 'disney':
      return (
        <svg
          viewBox="0 0 480 270"
          preserveAspectRatio="xMidYMid slice"
          className="h-full w-full"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="art-disney-bg" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#1D2A6B" />
              <stop offset="55%" stopColor="#434AA8" />
              <stop offset="100%" stopColor="#9D7FEA" />
            </linearGradient>
            <radialGradient id="art-disney-arc" cx="55%" cy="22%" r="65%">
              <stop offset="0%" stopColor="#FDE4EC" stopOpacity="0.65" />
              <stop offset="45%" stopColor="#A7B5FF" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#1D2A6B" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="480" height="270" fill="url(#art-disney-bg)" />
          <rect width="480" height="270" fill="url(#art-disney-arc)" />
          <path
            d="M40 205 Q 240 15 445 148"
            stroke="#FDE4EC"
            strokeOpacity="0.55"
            strokeWidth="2"
            fill="none"
          />
          <circle cx="348" cy="76" r="4" fill="#FFF8FC" fillOpacity="0.9" />
          <circle cx="378" cy="54" r="2.2" fill="#FFF8FC" fillOpacity="0.7" />
          <circle cx="136" cy="64" r="2.4" fill="#FDE4EC" fillOpacity="0.65" />
        </svg>
      );

    case 'nasa':
      return (
        <svg
          viewBox="0 0 480 270"
          preserveAspectRatio="xMidYMid slice"
          className="h-full w-full"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="art-nasa-bg" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#0E1324" />
              <stop offset="60%" stopColor="#1A2648" />
              <stop offset="100%" stopColor="#2B4B7C" />
            </linearGradient>
            <radialGradient id="art-nasa-limb" cx="76%" cy="88%" r="68%">
              <stop offset="0%" stopColor="#7AB8FF" stopOpacity="0.82" />
              <stop offset="48%" stopColor="#3B69B5" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#0E1324" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="480" height="270" fill="url(#art-nasa-bg)" />
          <rect width="480" height="270" fill="url(#art-nasa-limb)" />
          <circle
            cx="370"
            cy="265"
            r="175"
            fill="none"
            stroke="#B4D7FF"
            strokeOpacity="0.45"
            strokeWidth="2"
          />
          <circle cx="88" cy="58" r="2" fill="#FFFFFF" fillOpacity="0.8" />
          <circle cx="195" cy="42" r="1.5" fill="#FFFFFF" fillOpacity="0.55" />
        </svg>
      );

    case 'france24':
    default:
      return (
        <svg
          viewBox="0 0 480 270"
          preserveAspectRatio="xMidYMid slice"
          className="h-full w-full"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="art-f24-bg" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#1D2238" />
              <stop offset="55%" stopColor="#2E3B63" />
              <stop offset="100%" stopColor="#5C6BC0" />
            </linearGradient>
          </defs>
          <rect width="480" height="270" fill="url(#art-f24-bg)" />
          <g stroke="#FFFFFF" strokeOpacity="0.14" strokeWidth="1" fill="none">
            <circle cx="355" cy="110" r="92" />
            <ellipse cx="355" cy="110" rx="48" ry="92" />
            <line x1="263" y1="110" x2="447" y2="110" />
            <line x1="274" y1="72" x2="436" y2="72" />
            <line x1="274" y1="148" x2="436" y2="148" />
          </g>
          <rect x="34" y="42" width="44" height="3" fill="#F8C8DC" fillOpacity="0.8" />
        </svg>
      );
  }
}

export function FeaturedStrip({
  channels,
  activeChannelId,
  onSelectChannel,
}: FeaturedStripProps) {
  if (channels.length === 0) return null;

  return (
    <section
      aria-labelledby="featured-heading"
      className="mx-auto w-full max-w-6xl px-4 pt-8 sm:px-6 lg:px-8"
    >
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h2
          id="featured-heading"
          className="font-display text-base font-semibold tracking-tight text-[#1F1D2B]"
        >
          Featured Showcase
        </h2>
        <span className="text-xs text-[#6E6B7B]">
          Direct HLS · CORS Relay · YouTube Failover
        </span>
      </div>

      {/* Borderless image-backed horizontal showcase strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {channels.map((channel) => {
          const isActive = channel.id === activeChannelId;
          return (
            <button
              key={channel.id}
              type="button"
              onClick={() => onSelectChannel(channel)}
              aria-pressed={isActive}
              className="group relative aspect-[16/9] w-full overflow-hidden rounded-[2px] bg-[#1F1D2B] text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7C69EF]"
            >
              {/* Slow zoom artwork layer */}
              <div className="h-full w-full transition-transform duration-700 ease-out group-hover:scale-105">
                <FeaturedTileArtwork theme={channel.artworkTheme} />
              </div>

              {/* Subtle dark gradient scrim for guaranteed crisp white typography */}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#12101B]/88 via-[#12101B]/32 to-transparent" />

              {/* Active refined purple bottom hairline */}
              <div
                className={`pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-[#7C69EF] transition-opacity duration-300 ${
                  isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-60'
                }`}
              />

              {/* Crisp editorial typography overlay */}
              <div className="absolute inset-x-0 bottom-0 p-4">
                <p className="text-[11px] font-medium tracking-wide text-white/75">
                  {channel.category} · {channel.sourceType}
                </p>
                <div className="mt-0.5 flex items-baseline justify-between gap-2">
                  <span className="font-display truncate text-base font-semibold tracking-tight text-white">
                    {channel.name}
                  </span>
                  {isActive && (
                    <span className="font-mono shrink-0 text-[10px] uppercase tracking-widest text-[#C4B5FD]">
                      On Air
                    </span>
                  )}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
