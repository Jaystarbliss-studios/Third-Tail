import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Play, Star, Tv } from 'lucide-react';
import type { Channel, ChannelArtworkTheme } from '../types/channel';
import { formatChannelNumber, resolveChannelLanguage } from '../lib/channelGuide';
import heroDwNewsImg from '../assets/images/hero_dw_news_1797239435099.jpg';
import heroAlJazeeraImg from '../assets/images/hero_al_jazeera_1797239437373.jpg';
import heroRedBullImg from '../assets/images/hero_red_bull_tv_1797239438714.jpg';
import heroNasaImg from '../assets/images/hero_nasa_tv_1797239438085.jpg';
import heroNickelodeonImg from '../assets/images/hero_nickelodeon_1797239439371.jpg';
import heroDisneyImg from '../assets/images/hero_disney_channel_1797239440920.jpg';

/**
 * Channel-specific cinematic 16:9 widescreen backdrops for the Hero Slideshow
 * and Featured Live Channels rail (client-only Vite asset imports).
 */
const HERO_CHANNEL_BACKDROPS: Record<string, string> = {
  'dw-news-en': heroDwNewsImg,
  'al-jazeera-en': heroAlJazeeraImg,
  'red-bull-tv': heroRedBullImg,
  'nasa-tv-public': heroNasaImg,
  'nickelodeon-live': heroNickelodeonImg,
  'disney-channel-live': heroDisneyImg,
};

interface FeaturedStripProps {
  channels: Channel[];
  activeChannelId: string;
  onSelectChannel: (channel: Channel) => void;
}

interface FeaturedHeroProps {
  channels: Channel[];
  activeChannelId: string;
  favoriteIds: Set<string>;
  onSelectChannel: (channel: Channel) => void;
  onToggleFavorite: (channelId: string) => void;
}

/**
 * Art-directed moody dark broadcast SVG fallback artwork for channels
 * without a dedicated photographic backdrop or if an image fails to load.
 */
export function BroadcastArtwork({
  theme,
  idPrefix = 'tile',
}: {
  theme?: ChannelArtworkTheme;
  idPrefix?: string;
}) {
  switch (theme) {
    case 'aljazeera':
      return (
        <svg
          viewBox="0 0 960 540"
          preserveAspectRatio="xMidYMid slice"
          className="h-full w-full"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={`${idPrefix}-aje-bg`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#0D0D12" />
              <stop offset="52%" stopColor="#1A1622" />
              <stop offset="100%" stopColor="#46311D" />
            </linearGradient>
            <radialGradient id={`${idPrefix}-aje-glow`} cx="74%" cy="34%" r="54%">
              <stop offset="0%" stopColor="#E6B36A" stopOpacity="0.46" />
              <stop offset="48%" stopColor="#8A5725" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#0B0B0F" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="960" height="540" fill={`url(#${idPrefix}-aje-bg)`} />
          <rect width="960" height="540" fill={`url(#${idPrefix}-aje-glow)`} />
          <g fill="none" stroke="#F4D5A1">
            <path d="M580 35 C 710 140, 725 310, 600 460" strokeOpacity="0.34" strokeWidth="2.4" />
            <path d="M640 60 C 765 162, 780 322, 665 448" strokeOpacity="0.18" strokeWidth="1.4" />
            <circle cx="710" cy="245" r="148" strokeOpacity="0.12" strokeWidth="1" />
          </g>
        </svg>
      );

    case 'redbull':
      return (
        <svg
          viewBox="0 0 960 540"
          preserveAspectRatio="xMidYMid slice"
          className="h-full w-full"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={`${idPrefix}-rb-bg`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#0B0C14" />
              <stop offset="52%" stopColor="#16192C" />
              <stop offset="100%" stopColor="#4B1224" />
            </linearGradient>
            <radialGradient id={`${idPrefix}-rb-sun`} cx="72%" cy="32%" r="48%">
              <stop offset="0%" stopColor="#D51D45" stopOpacity="0.52" />
              <stop offset="45%" stopColor="#F5A623" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#0B0B0F" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="960" height="540" fill={`url(#${idPrefix}-rb-bg)`} />
          <rect width="960" height="540" fill={`url(#${idPrefix}-rb-sun)`} />
          <polygon
            points="120,540 420,248 610,365 815,180 960,310 960,540"
            fill="#0A0A10"
            fillOpacity="0.72"
          />
        </svg>
      );

    case 'nickelodeon':
      return (
        <svg
          viewBox="0 0 960 540"
          preserveAspectRatio="xMidYMid slice"
          className="h-full w-full"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={`${idPrefix}-nick-bg`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#120E14" />
              <stop offset="56%" stopColor="#351C16" />
              <stop offset="100%" stopColor="#6D2E14" />
            </linearGradient>
          </defs>
          <rect width="960" height="540" fill={`url(#${idPrefix}-nick-bg)`} />
          <circle cx="715" cy="185" r="156" fill="#FFB36B" fillOpacity="0.12" />
        </svg>
      );

    case 'disney':
      return (
        <svg
          viewBox="0 0 960 540"
          preserveAspectRatio="xMidYMid slice"
          className="h-full w-full"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={`${idPrefix}-disney-bg`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#0B0D18" />
              <stop offset="54%" stopColor="#161D3D" />
              <stop offset="100%" stopColor="#2D2B63" />
            </linearGradient>
          </defs>
          <rect width="960" height="540" fill={`url(#${idPrefix}-disney-bg)`} />
          <path
            d="M280 420 Q 620 45 910 290"
            stroke="#E4EBFF"
            strokeOpacity="0.34"
            strokeWidth="2"
            fill="none"
          />
        </svg>
      );

    case 'nasa':
      return (
        <svg
          viewBox="0 0 960 540"
          preserveAspectRatio="xMidYMid slice"
          className="h-full w-full"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={`${idPrefix}-nasa-bg`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#090B12" />
              <stop offset="58%" stopColor="#10182C" />
              <stop offset="100%" stopColor="#1D3254" />
            </linearGradient>
          </defs>
          <rect width="960" height="540" fill={`url(#${idPrefix}-nasa-bg)`} />
          <circle
            cx="730"
            cy="525"
            r="340"
            fill="#0B0D14"
            fillOpacity="0.65"
            stroke="#9CCBFF"
            strokeOpacity="0.38"
            strokeWidth="2"
          />
        </svg>
      );

    case 'france24':
    default:
      return (
        <svg
          viewBox="0 0 960 540"
          preserveAspectRatio="xMidYMid slice"
          className="h-full w-full"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={`${idPrefix}-f24-bg`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#0B0B0F" />
              <stop offset="50%" stopColor="#151826" />
              <stop offset="100%" stopColor="#272D45" />
            </linearGradient>
          </defs>
          <rect width="960" height="540" fill={`url(#${idPrefix}-f24-bg)`} />
          <g stroke="#F4F4F5" strokeOpacity="0.14" strokeWidth="1.2" fill="none">
            <circle cx="710" cy="235" r="185" />
            <ellipse cx="710" cy="235" rx="95" ry="185" />
            <ellipse cx="710" cy="235" rx="185" ry="62" />
          </g>
        </svg>
      );
  }
}

/**
 * Resilient widescreen backdrop media: renders channel-specific photography
 * with automatic fallback to editorial SVG broadcast artwork on load failure.
 */
function ChannelBackdropMedia({
  channel,
  idPrefix,
  priority = false,
}: {
  channel: Channel;
  idPrefix: string;
  priority?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const src = HERO_CHANNEL_BACKDROPS[channel.id];

  useEffect(() => {
    setImgFailed(false);
  }, [channel.id]);

  if (src && !imgFailed) {
    return (
      <img
        src={src}
        alt={`${channel.name} broadcast showcase backdrop`}
        referrerPolicy="no-referrer"
        loading={priority ? 'eager' : 'lazy'}
        onError={() => setImgFailed(true)}
        className="h-full w-full object-cover object-center"
      />
    );
  }

  return <BroadcastArtwork theme={channel.artworkTheme} idPrefix={idPrefix} />;
}

/**
 * TwinTails-inspired full-width cinematic hero slideshow showcasing Third Tail's
 * featured live channels with viewer-worthy channel-matched photography,
 * left-to-right readability gradient, bold display title, 3-digit channel number,
 * crimson Watch Now action, secondary Save toggle, and bottom carousel controls.
 */
export function FeaturedHero({
  channels,
  activeChannelId,
  favoriteIds,
  onSelectChannel,
  onToggleFavorite,
}: FeaturedHeroProps) {
  const [heroIndex, setHeroIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  // Keep index valid if channels list length changes
  useEffect(() => {
    if (heroIndex >= channels.length && channels.length > 0) {
      setHeroIndex(0);
    }
  }, [channels.length, heroIndex]);

  // Gentle auto-advance every 9 seconds (paused on hover/focus or reduced motion)
  useEffect(() => {
    if (channels.length <= 1 || isPaused) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setHeroIndex((idx) => (idx + 1) % channels.length);
    }, 9000);
    return () => window.clearInterval(timer);
  }, [channels.length, isPaused]);

  if (channels.length === 0) return null;

  const safeIndex = heroIndex % channels.length;
  const heroChannel = channels[safeIndex];
  const isHeroPlaying = heroChannel.id === activeChannelId;
  const isHeroFav = favoriteIds.has(heroChannel.id);
  const heroLang = resolveChannelLanguage(heroChannel);
  const heroChNum = formatChannelNumber(heroChannel.channelNumber);

  const handlePrev = () => {
    setHeroIndex((idx) => (idx - 1 + channels.length) % channels.length);
  };

  const handleNext = () => {
    setHeroIndex((idx) => (idx + 1) % channels.length);
  };

  const handleWatchNow = () => {
    onSelectChannel(heroChannel);
    const stageEl = document.getElementById('live-player');
    if (stageEl) {
      stageEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <section
      aria-label="Featured live broadcast"
      data-testid="featured-hero"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocusCapture={() => setIsPaused(true)}
      onBlurCapture={() => setIsPaused(false)}
      className="relative w-full overflow-hidden border-b border-[#292930]/70 bg-[#0B0B0F]"
    >
      <div className="relative min-h-[430px] w-full sm:min-h-[490px] lg:min-h-[550px]">
        {/* Full-bleed channel-matched cinema backdrop */}
        <div
          key={heroChannel.id}
          className="animate-hero-reveal pointer-events-none absolute inset-0"
        >
          <ChannelBackdropMedia
            channel={heroChannel}
            idPrefix="hero"
            priority
          />
        </div>

        {/* TwinTails-inspired left-to-right readability gradient + bottom obsidian melt */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0B0B0F] via-[#0B0B0F]/76 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0B0F] via-transparent to-[#0B0B0F]/35"
        />

        {/* Hero Foreground Content */}
        <div className="relative z-10 mx-auto flex min-h-[430px] max-w-7xl flex-col justify-end px-4 pb-8 pt-16 sm:min-h-[490px] sm:px-6 sm:pb-10 lg:min-h-[550px] lg:px-10 lg:pb-12">
          <div key={`copy-${heroChannel.id}`} className="animate-hero-reveal max-w-2xl">
            <h1 className="font-display text-balance text-4xl font-extrabold tracking-[-0.015em] text-[#F4F4F5] drop-shadow-[0_2px_12px_rgba(0,0,0,0.65)] sm:text-5xl lg:text-[3.5rem] lg:leading-[1.06]">
              {heroChannel.name}
            </h1>

            {/* TwinTails-inspired clean icon + pipe metadata line with 3-digit CH number & language */}
            <div className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs font-medium text-[#D4D4D8] sm:text-sm">
              <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold tabular-nums text-[#F4F4F5]">
                <Tv className="h-4 w-4 text-[#D51D45]" aria-hidden="true" />
                <span>CH {heroChNum}</span>
              </span>
              <span aria-hidden="true" className="text-[#52525B]">
                |
              </span>
              <span className="text-[#F4F4F5]">{heroChannel.sourceType}</span>
              <span aria-hidden="true" className="text-[#52525B]">
                |
              </span>
              <span>{heroChannel.category}</span>
              <span aria-hidden="true" className="text-[#52525B]">
                |
              </span>
              <span>{heroLang}</span>
              {isHeroPlaying && (
                <span className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-[#D51D45]">
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-[#D51D45]"
                  />
                  <span>On Air Now</span>
                </span>
              )}
            </div>

            {heroChannel.description && (
              <p className="mt-3.5 max-w-xl text-sm leading-relaxed text-[#D4D4D8]/90 sm:text-[15px]">
                {heroChannel.description}
              </p>
            )}

            {/* Primary Crimson Watch Now + Secondary Save */}
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleWatchNow}
                data-testid="hero-watch-now"
                className="inline-flex h-11 items-center gap-2.5 whitespace-nowrap rounded-md bg-[#D51D45] px-6 text-sm font-semibold text-white transition-colors duration-200 hover:bg-[#F02D58] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45]"
              >
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                <span>Watch Now</span>
              </button>

              <button
                type="button"
                onClick={() => onToggleFavorite(heroChannel.id)}
                aria-pressed={isHeroFav}
                aria-label={
                  isHeroFav
                    ? `Remove ${heroChannel.name} from favorites`
                    : `Add ${heroChannel.name} to favorites`
                }
                className={`inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-md border px-4 text-sm font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45] ${
                  isHeroFav
                    ? 'border-[#D51D45]/60 bg-[#D51D45]/20 text-[#F4F4F5]'
                    : 'border-white/20 bg-[#0B0B0F]/70 text-[#F4F4F5] hover:border-white/40 hover:bg-[#17171E]'
                }`}
              >
                <Star
                  className={`h-4 w-4 ${isHeroFav ? 'fill-[#D51D45] text-[#D51D45]' : 'text-[#D4D4D8]'}`}
                  aria-hidden="true"
                />
                <span>{isHeroFav ? 'Favorited' : 'Save'}</span>
              </button>
            </div>
          </div>

          {/* Bottom Carousel Controls: TwinTails-style crimson bar dots (left) + circular prev/next arrows (right) */}
          {channels.length > 1 && (
            <div className="mt-8 flex items-center justify-between gap-4 sm:mt-10">
              <div
                role="tablist"
                aria-label="Featured channels"
                className="flex items-center gap-2"
              >
                {channels.map((ch, idx) => {
                  const isCurrent = idx === safeIndex;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      role="tab"
                      aria-selected={isCurrent}
                      aria-label={`Show featured channel ${ch.name}`}
                      onClick={() => setHeroIndex(idx)}
                      className={`h-1.5 rounded-full transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45] ${
                        isCurrent
                          ? 'w-7 bg-[#D51D45]'
                          : 'w-1.5 bg-[#F4F4F5]/35 hover:bg-[#F4F4F5]/65'
                      }`}
                    />
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrev}
                  aria-label="Previous featured channel"
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-[#0B0B0F]/75 text-[#F4F4F5] transition-colors duration-200 hover:border-white/35 hover:bg-[#17171E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45]"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleNext}
                  aria-label="Next featured channel"
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-[#0B0B0F]/75 text-[#F4F4F5] transition-colors duration-200 hover:border-white/35 hover:bg-[#17171E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45]"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/**
 * Horizontal cinematic discovery rail for Featured Live Channels.
 */
export function FeaturedStrip({
  channels,
  activeChannelId,
  onSelectChannel,
}: FeaturedStripProps) {
  const railRef = useRef<HTMLDivElement | null>(null);

  if (channels.length === 0) return null;

  const scrollRail = (direction: 'left' | 'right') => {
    const el = railRef.current;
    if (!el) return;
    const distance = Math.max(280, Math.round(el.clientWidth * 0.72));
    el.scrollBy({
      left: direction === 'left' ? -distance : distance,
      behavior: 'smooth',
    });
  };

  return (
    <section
      aria-labelledby="featured-heading"
      className="mx-auto w-full max-w-7xl px-4 pt-10 sm:px-6 lg:px-10"
    >
      <div className="mb-4 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h2
            id="featured-heading"
            className="font-display text-lg font-bold tracking-tight text-[#F4F4F5] sm:text-xl"
          >
            Featured Live Channels
          </h2>
          <p className="mt-0.5 text-xs text-[#71717A]">
            Direct HLS · CORS Relay · YouTube Failover
          </p>
        </div>

        <div className="hidden items-center gap-1.5 sm:flex">
          <button
            type="button"
            onClick={() => scrollRail('left')}
            aria-label="Scroll featured channels left"
            className="flex h-8 w-8 items-center justify-center rounded-md border border-[#292930] bg-[#17171E] text-[#A1A1AA] transition-colors duration-200 hover:border-[#3F3F4A] hover:text-[#F4F4F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45]"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => scrollRail('right')}
            aria-label="Scroll featured channels right"
            className="flex h-8 w-8 items-center justify-center rounded-md border border-[#292930] bg-[#17171E] text-[#A1A1AA] transition-colors duration-200 hover:border-[#3F3F4A] hover:text-[#F4F4F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45]"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Horizontal scrollable widescreen cinema rail */}
      <div
        ref={railRef}
        className="no-scrollbar flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2"
      >
        {channels.map((channel) => {
          const isActive = channel.id === activeChannelId;
          const chNum = formatChannelNumber(channel.channelNumber);
          const lang = resolveChannelLanguage(channel);
          return (
            <button
              key={channel.id}
              type="button"
              onClick={() => onSelectChannel(channel)}
              aria-pressed={isActive}
              className={`group relative aspect-[16/9] w-[268px] shrink-0 snap-start overflow-hidden rounded-lg border bg-[#1B1B23] text-left transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45] sm:w-[308px] ${
                isActive
                  ? 'border-[#D51D45]'
                  : 'border-[#292930] hover:border-[#3F3F4A]'
              }`}
            >
              {/* Gentle zoom photographic backdrop layer */}
              <div className="h-full w-full transition-transform duration-500 ease-out group-hover:scale-105">
                <ChannelBackdropMedia
                  channel={channel}
                  idPrefix={`rail-${channel.id}`}
                />
              </div>

              {/* Measured cinema scrim */}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0B0F] via-[#0B0B0F]/45 to-transparent" />

              {/* Active crimson bottom indicator */}
              <div
                className={`pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-[#D51D45] transition-opacity duration-200 ${
                  isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-70'
                }`}
              />

              {/* Channel number, language, & title */}
              <div className="absolute inset-x-0 bottom-0 p-4">
                <p className="flex items-center gap-1.5 text-[11px] font-medium text-[#D4D4D8]">
                  <span className="font-mono font-semibold tabular-nums text-[#F4F4F5]">
                    {chNum}
                  </span>
                  <span aria-hidden="true" className="text-[#71717A]">·</span>
                  <span>{channel.category}</span>
                  <span aria-hidden="true" className="text-[#71717A]">·</span>
                  <span>{lang}</span>
                </p>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <span className="font-display truncate text-base font-bold tracking-tight text-[#F4F4F5] group-hover:text-white">
                    {channel.name}
                  </span>
                  {isActive && (
                    <span className="font-mono shrink-0 text-[10px] font-medium uppercase tracking-wider text-[#D51D45]">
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
