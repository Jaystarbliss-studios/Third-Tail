export type ChannelCategory =
  | 'Featured'
  | 'Sports'
  | 'Entertainment'
  | 'Documentary'
  | 'News'
  | 'Kids'
  | 'Animation'
  | 'Movies'
  | 'Music'
  | 'General'
  | 'Custom';

export type DirectoryCategory = 'All Channels' | ChannelCategory;

export type WorldRegion =
  | 'ALL'
  | 'Nigeria'
  | 'Africa'
  | 'Europe'
  | 'Americas'
  | 'Asia'
  | 'Middle East'
  | 'Oceania';

export type PlayerSourceMode = 'direct' | 'proxied' | 'fallback';

export type ChannelArtworkTheme =
  | 'aljazeera'
  | 'france24'
  | 'nasa'
  | 'redbull'
  | 'nickelodeon'
  | 'disney'
  | 'cinema'
  | 'lofi'
  | 'default';

export type FallbackSource =
  | { type: 'youtube-video'; videoId: string }
  | { type: 'youtube-playlist'; playlistId: string }
  | { type: 'youtube-channel-link'; channelUrl: string; label?: string };

export type ChannelSourceLabel =
  | 'Live HLS'
  | 'Proxied HLS'
  | 'Official YouTube'
  | 'YouTube Playlist'
  | 'Official Channel';

export type ChannelSortOrder = 'number' | 'name-asc' | 'name-desc' | 'language';

export interface Channel {
  id: string;
  /** Dedicated 3-digit TV channel number (e.g. 101-999) for direct tuning */
  channelNumber?: number;
  name: string;
  category: ChannelCategory;
  /** Primary broadcast language (e.g. English, German, French, Arabic) */
  language?: string;
  /** Honest primary source classification */
  sourceType: ChannelSourceLabel;
  /** Optional subtitle or program descriptor */
  description?: string;
  /** Country or network provenance */
  network?: string;
  /** Direct browser-playable HLS (.m3u8) stream URL */
  streamUrl?: string;
  /** Optional Referer hint from #EXTVLCOPT:http-referrer forwarded by the CORS relay */
  streamReferer?: string;
  /** Optional User-Agent hint from #EXTVLCOPT:http-user-agent forwarded by the CORS relay */
  streamUserAgent?: string;
  /** Strongly typed YouTube fallback or official channel link */
  fallback?: FallbackSource;
  /** Optional external channel logo (e.g. from M3U tvg-logo or Xtream stream_icon) */
  logoUrl?: string;
  /** Highlights the channel in the top Featured Strip */
  featured?: boolean;
  /** Art-directed backdrop theme for Featured Strip tiles */
  artworkTheme?: ChannelArtworkTheme;
  /** Playlist ID if imported via M3U or Xtream Codes */
  playlistId?: string;
  /** Distinguishes ephemeral in-memory Xtream channels from persisted M3U channels */
  ephemeralSource?: 'xtream';
  /** Original group-title from M3U or Xtream category name */
  groupTitle?: string;
  /** XMLTV channel identifier (tvg-id) for EPG Now Playing & Up Next lookup */
  tvgId?: string;
  /** Numeric/string stream ID from Xtream Codes for get_short_epg lookups */
  xtreamStreamId?: string;
  /** True when the broadcaster flags the stream as [Geo-blocked] */
  isGeoRestricted?: boolean;
  /** Explicit warning note explaining iptv-org geo-restriction metadata */
  geoRestrictionNote?: string;
  /** 2-letter ISO 3166-1 alpha-2 country code extracted from tvg-id or tvg-country */
  countryCode?: string;
  /** Explicit alias for channel-origin ISO country code */
  originCountryCode?: string;
  /** Human-readable region name (falls back to 'Unknown Region') */
  countryName: string;
  /** Explicit alias for channel-origin country display name */
  originCountryName?: string;
  /** Optional broadcast region or group descriptor */
  broadcastRegion?: string;
}

export interface EpgProgram {
  title: string;
  description?: string;
  start: number;
  end: number;
}

export interface EpgEntry {
  now?: EpgProgram;
  next?: {
    title: string;
    start: number;
    end: number;
  };
}

export type EpgProgramMap = Record<string, EpgEntry>;

export interface SavedPlaylist {
  id: string;
  name: string;
  sourceType: 'm3u' | 'xtream';
  sourceLabel: string;
  importedAt: string;
  channelCount: number;
}

export type FailureStage =
  | 'initial-load'
  | 'manifest-parsed-awaiting-media'
  | 'post-start-playback';

export type FailureResource = 'manifest' | 'segment' | 'media' | 'unknown';

export type FailureCategory =
  | 'cors'
  | 'mixed-content'
  | 'access-restricted'
  | 'expired-or-offline'
  | 'network-timeout'
  | 'network-error'
  | 'media-decode'
  | 'unsupported'
  | 'unknown';

export interface StreamFailureDiagnostic {
  channelId: string;
  channelName: string;
  playerMode: PlayerSourceMode;
  failureStage: FailureStage;
  hlsErrorType: string;
  hlsErrorDetail: string;
  httpStatus?: number;
  resource: FailureResource;
  category: FailureCategory;
  summary: string;
  timestamp: string;
}

export type ProxyRelayKind = 'none' | 'built-in-server' | 'cloudflare-worker';

export interface XtreamMemorySession {
  serverUrl: string;
  username: string;
  password: string;
  playlist: SavedPlaylist;
  channels: Channel[];
}
