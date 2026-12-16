import type { Channel } from '../types/channel';
import {
  extractCountryCode,
  normalizeCountryCode,
  resolveCountryName,
  stripGeoBlockedLabel,
} from './iptvFeeds';
import { resolveChannelCountry, resolveChannelLanguage } from './channelGuide';
import { sanitizeMediaUrl } from './urlSecurity';
import {
  mapWorldGroupToCategory,
  serializeWorldCatalog,
  type CompactWorldCatalogPayload,
} from './worldCatalog';

export const PLUTO_GLOBAL_M3U_URL =
  'https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/plutotv_all.m3u';
export const SAMSUNG_GLOBAL_M3U_URL =
  'https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/samsungtvplus_all.m3u';
export const ROKU_GLOBAL_M3U_URL =
  'https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/roku_all.m3u';
export const TUBI_GLOBAL_M3U_URL =
  'https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/tubi_all.m3u';
export const FREE_TV_GLOBAL_M3U_URL =
  'https://raw.githubusercontent.com/Free-TV/IPTV/master/playlist.m3u8';

export type FastProviderKey = 'pluto' | 'samsung' | 'roku' | 'tubi' | 'freetv';

const PROVIDER_LABELS: Record<FastProviderKey, string> = {
  pluto: 'Pluto TV',
  samsung: 'Samsung TV Plus',
  roku: 'Roku Channel',
  tubi: 'Tubi Live',
  freetv: 'Free-TV',
};

const KNOWN_FAST_COUNTRY_CODES = new Set([
  'US', 'GB', 'DE', 'CA', 'FR', 'ES', 'IT', 'BR', 'MX', 'AR', 'CL', 'CO',
  'PE', 'DK', 'NO', 'SE', 'FI', 'NL', 'BE', 'AT', 'CH', 'IE', 'LU', 'PT',
  'PL', 'IN', 'KR', 'JP', 'AU', 'NZ', 'ZA', 'NG', 'GH', 'KE', 'EG', 'TR',
  'GR', 'RO', 'BG', 'CZ', 'SK', 'HU', 'HR', 'RS', 'SI', 'BA', 'AL', 'UA',
  'IL', 'SA', 'AE', 'QA', 'PH', 'SG', 'MY', 'ID', 'VN', 'TH', 'TW', 'HK',
]);

const COUNTRY_NAME_TO_CODE: Record<string, string> = {
  'united states': 'US',
  usa: 'US',
  'united kingdom': 'GB',
  uk: 'GB',
  germany: 'DE',
  deutschland: 'DE',
  canada: 'CA',
  france: 'FR',
  spain: 'ES',
  italy: 'IT',
  brazil: 'BR',
  mexico: 'MX',
  argentina: 'AR',
  chile: 'CL',
  austria: 'AT',
  switzerland: 'CH',
  denmark: 'DK',
  norway: 'NO',
  sweden: 'SE',
  finland: 'FI',
  netherlands: 'NL',
  belgium: 'BE',
  ireland: 'IE',
  portugal: 'PT',
  poland: 'PL',
  india: 'IN',
  'south korea': 'KR',
  korea: 'KR',
  japan: 'JP',
  australia: 'AU',
  'new zealand': 'NZ',
  nigeria: 'NG',
  ghana: 'GH',
  kenya: 'KE',
  'south africa': 'ZA',
  egypt: 'EG',
  albania: 'AL',
  turkey: 'TR',
  greece: 'GR',
};

const NON_HLS_WEB_HOST_RE =
  /(?:^|\.)(?:youtube\.com|youtu\.be|twitch\.tv|dailymotion\.com|vimeo\.com|facebook\.com|kick\.com)$/i;

const ICONIC_THEMED_CHANNEL_RE =
  /\b(superman|batman|dc |justice league|marvel|avengers|spider-man|star trek|doctor who|naruto|one piece|dragon ball|pokemon|anime|crunchyroll|retrocrush|sci-fi|scifi|action|superhero|comic|thriller|horror|western|cinema|movies?|moviesphere|lionsgate|paramount|warner|mgm|universal|sony|wwe|ufc|boxing|football|soccer|nfl|nba|mlb|nhl|fifa|motorsport|bbc|cnn|sky news|cbs news|nbc news|abc news|bloomberg|euronews|arte|zdf|ard|prosieben|sat\.?1|rtl|mtv|nick|cartoon|disney|comedy|south park|baywatch|csi|ncis|top gear|national geographic|nat geo|discovery|history|nature|love nature|dust)\b/i;

function extractAttrFast(line: string, attrName: string): string | undefined {
  const token = `${attrName}="`;
  const idx = line.indexOf(token);
  if (idx === -1) return undefined;
  const start = idx + token.length;
  const end = line.indexOf('"', start);
  if (end === -1) return undefined;
  const val = line.slice(start, end).trim();
  return val || undefined;
}

function sanitizeHeaderVal(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/[\r\n\0-\x1f\x7f]/g, '').trim().slice(0, 256);
  return cleaned || undefined;
}

function isPlayableFastHlsUrl(url: string): boolean {
  const lower = url.toLowerCase();
  if (!lower.startsWith('https://') && !lower.startsWith('http://')) {
    return false;
  }
  const pathOnly = lower.split('?')[0];
  if (
    lower.includes('localhost') ||
    lower.includes('127.0.0.1') ||
    lower.includes('0.0.0.0') ||
    pathOnly.endsWith('.mpd') ||
    lower.includes('format=mpd') ||
    pathOnly.endsWith('.jpg') ||
    pathOnly.endsWith('.jpeg') ||
    pathOnly.endsWith('.png') ||
    pathOnly.endsWith('.webp')
  ) {
    return false;
  }
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (NON_HLS_WEB_HOST_RE.test(host)) return false;
  } catch {
    return false;
  }
  return true;
}

/**
 * Extracts a normalized ISO alpha-2 country code from FAST M3U metadata:
 * - Pluto TV: `channel-id="62ba...-us"` / `"...-de"` / `"...-gb"`
 * - Samsung TV Plus: `channel-id="DEBD...-de"`, `tvg-id="DEBD..."`, or URL `jmp2.uk/stvp-DE...`
 * - Free-TV: `tvg-country="DE"`, `tvg-id="ARD.de"`, or `group-title="Germany"`
 * - Roku & Tubi: defaults to `US` when no explicit country is tagged.
 */
export function extractFastCountryCode(params: {
  provider: FastProviderKey;
  channelId?: string;
  tvgId?: string;
  tvgCountry?: string;
  groupTitle?: string;
  streamUrl: string;
}): string | undefined {
  const { provider, channelId, tvgId, tvgCountry, groupTitle, streamUrl } =
    params;

  const explicit = normalizeCountryCode(tvgCountry);
  if (explicit) return explicit;

  // Pluto & Samsung `channel-id` often ends with `-us`, `-de`, `-gb`, `-ca`, etc.
  if (channelId) {
    const suffixMatch = channelId.match(/-([a-z]{2})$/i);
    if (suffixMatch) {
      const code = normalizeCountryCode(suffixMatch[1]);
      if (code && KNOWN_FAST_COUNTRY_CODES.has(code)) return code;
    }
    const prefixMatch = channelId.match(/^([A-Z]{2})[A-Z0-9]{4,}/);
    if (prefixMatch) {
      const code = normalizeCountryCode(prefixMatch[1]);
      if (code && KNOWN_FAST_COUNTRY_CODES.has(code)) return code;
    }
  }

  // Samsung TV Plus URL pattern: https://jmp2.uk/stvp-DE12345 or stvp-US150000550
  const stvpMatch = streamUrl.match(/\/stvp-([A-Z]{2})[A-Z0-9]/i);
  if (stvpMatch) {
    const code = normalizeCountryCode(stvpMatch[1]);
    if (code && KNOWN_FAST_COUNTRY_CODES.has(code)) return code;
  }

  // Samsung `tvg-id` prefix (e.g. `USBA33000018I`, `DEBD3300001A`, `GB800002OP`)
  if (provider === 'samsung' && tvgId) {
    const stvpIdMatch = tvgId.match(/^([A-Z]{2})[A-Z0-9]{5,}/);
    if (stvpIdMatch) {
      const code = normalizeCountryCode(stvpIdMatch[1]);
      if (code && KNOWN_FAST_COUNTRY_CODES.has(code)) return code;
    }
  }

  // Standard iptv-org / Free-TV `tvg-id="Channel.de"` pattern
  const fromTvg = extractCountryCode(tvgId, tvgCountry);
  if (fromTvg) return fromTvg;

  // Group title match (e.g. "Germany", "United States", "DE - Movies")
  if (groupTitle) {
    const groupClean = groupTitle.trim().toLowerCase();
    if (COUNTRY_NAME_TO_CODE[groupClean]) {
      return COUNTRY_NAME_TO_CODE[groupClean];
    }
    const groupPrefix = groupTitle.trim().match(/^([A-Z]{2})\s*[-:|·]/);
    if (groupPrefix) {
      const code = normalizeCountryCode(groupPrefix[1]);
      if (code && KNOWN_FAST_COUNTRY_CODES.has(code)) return code;
    }
  }

  if (provider === 'roku' || provider === 'tubi') {
    return 'US';
  }

  return undefined;
}

interface ParsedFastEntry {
  name: string;
  streamUrl: string;
  channelId?: string;
  tvgId?: string;
  tvgCountry?: string;
  tvgLanguage?: string;
  logoUrl?: string;
  groupTitle?: string;
  streamReferer?: string;
  streamUserAgent?: string;
  isGeoFlagged?: boolean;
}

function cleanFastChannelName(raw: string): {
  name: string;
  isGeoFlagged: boolean;
} {
  const isGeoFlagged =
    /\[geo-blocked\]|\(geo-blocked\)|Ⓖ/i.test(raw);
  const cleaned = stripGeoBlockedLabel(raw)
    .replace(/[ⓈⒼⓎⓉⓍ]/g, ' ')
    .replace(/\s*\[not 24\/7\]\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { name: cleaned, isGeoFlagged };
}

function parseFastM3u(m3uText: string): ParsedFastEntry[] {
  const lines = m3uText.split(/\r?\n/);
  const entries: ParsedFastEntry[] = [];
  let pending: Omit<ParsedFastEntry, 'streamUrl'> | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF:')) {
      const commaIdx = line.lastIndexOf(',');
      const displayName = commaIdx !== -1 ? line.slice(commaIdx + 1).trim() : '';
      const channelId = extractAttrFast(line, 'channel-id');
      const tvgId = extractAttrFast(line, 'tvg-id');
      const tvgCountry = extractAttrFast(line, 'tvg-country');
      const tvgLanguage = extractAttrFast(line, 'tvg-language');
      const tvgName = extractAttrFast(line, 'tvg-name');
      const logoUrl = sanitizeMediaUrl(extractAttrFast(line, 'tvg-logo'));
      const groupTitle = extractAttrFast(line, 'group-title');
      const streamReferer = sanitizeMediaUrl(
        extractAttrFast(line, 'http-referrer'),
      );
      const streamUserAgent = sanitizeHeaderVal(
        extractAttrFast(line, 'http-user-agent'),
      );
      const rawName = displayName || tvgName || '';
      const { name, isGeoFlagged } = cleanFastChannelName(rawName);

      pending = {
        name,
        channelId,
        tvgId,
        tvgCountry,
        tvgLanguage,
        logoUrl,
        groupTitle,
        streamReferer,
        streamUserAgent,
        isGeoFlagged,
      };
      continue;
    }

    if (line.startsWith('#EXTVLCOPT:') || line.startsWith('#extvlcopt:')) {
      const opt = line.slice(11).trim();
      const eqIdx = opt.indexOf('=');
      if (eqIdx !== -1 && pending) {
        const key = opt.slice(0, eqIdx).trim().toLowerCase();
        const val = opt.slice(eqIdx + 1).trim();
        if (key === 'http-referrer' || key === 'http-referer') {
          const safeRef = sanitizeMediaUrl(val);
          if (safeRef) pending.streamReferer = safeRef;
        } else if (key === 'http-user-agent') {
          const safeUa = sanitizeHeaderVal(val);
          if (safeUa) pending.streamUserAgent = safeUa;
        }
      }
      continue;
    }

    if (line.startsWith('#')) continue;

    if (!pending || !pending.name) {
      pending = null;
      continue;
    }

    const safeUrl = sanitizeMediaUrl(line);
    if (safeUrl && isPlayableFastHlsUrl(safeUrl)) {
      entries.push({
        ...pending,
        streamUrl: safeUrl,
      });
    }
    pending = null;
  }

  return entries;
}

function scoreFastChannel(ch: Channel, provider: FastProviderKey): number {
  let score = 0;
  const code = ch.countryCode || '';
  const url = (ch.streamUrl || '').toLowerCase();

  // Prioritize reliable direct-CORS / globally popular FAST providers
  if (provider === 'roku') score += 70;
  else if (provider === 'tubi') score += 65;
  else if (provider === 'pluto') score += 60;
  else if (provider === 'samsung') score += 55;
  else if (provider === 'freetv') score += 50;

  // Boost iconic 24/7 themed networks (Movies, Action, Sci-Fi, Anime, Superhero, Sports, News)
  if (ICONIC_THEMED_CHANNEL_RE.test(`${ch.name} ${ch.groupTitle ?? ''}`)) {
    score += 75;
  }

  // Boost key markets requested by users (US, DE, GB, CA, NG, global English/European hubs)
  if (code === 'US' || code === 'GB' || code === 'DE' || code === 'NG') {
    score += 35;
  } else if (code === 'CA' || code === 'FR' || code === 'ES' || code === 'IT' || code === 'AU') {
    score += 20;
  }

  if (url.startsWith('https://')) score += 30;
  if (ch.logoUrl) score += 8;
  if (
    ch.category === 'Movies' ||
    ch.category === 'Animation' ||
    ch.category === 'Entertainment' ||
    ch.category === 'Sports'
  ) {
    score += 12;
  }
  return score;
}

/**
 * Curates thousands of 24/7 FAST & themed live channels from Pluto TV Global,
 * Samsung TV Plus Global, Roku Channel, Tubi Live, and Free-TV/IPTV.
 * Deduplicates by stream URL and `(name|country)` while keeping payload compact.
 */
export function curateFastCatalog(params: {
  plutoM3uText?: string;
  samsungM3uText?: string;
  rokuM3uText?: string;
  tubiM3uText?: string;
  freeTvM3uText?: string;
  maxChannels?: number;
}): Channel[] {
  const {
    plutoM3uText = '',
    samsungM3uText = '',
    rokuM3uText = '',
    tubiM3uText = '',
    freeTvM3uText = '',
    maxChannels = 7500,
  } = params;

  const seenUrls = new Set<string>();
  const seenNameCountry = new Set<string>();
  const scored: Array<{ channel: Channel; score: number }> = [];

  const ingest = (m3uText: string, provider: FastProviderKey) => {
    if (!m3uText) return;
    const providerLabel = PROVIDER_LABELS[provider];
    const entries = parseFastM3u(m3uText);

    for (const entry of entries) {
      const urlKey = entry.streamUrl.toLowerCase();
      if (seenUrls.has(urlKey)) continue;

      const countryCode = extractFastCountryCode({
        provider,
        channelId: entry.channelId,
        tvgId: entry.tvgId,
        tvgCountry: entry.tvgCountry,
        groupTitle: entry.groupTitle,
        streamUrl: entry.streamUrl,
      });

      const countryName = countryCode
        ? resolveCountryName(countryCode)
        : 'International';

      const dedupeKey = `${entry.name.toLowerCase()}|${countryCode || 'INT'}`;
      if (seenNameCountry.has(dedupeKey)) continue;

      seenUrls.add(urlKey);
      seenNameCountry.add(dedupeKey);

      const category = mapWorldGroupToCategory(
        entry.groupTitle,
        entry.name,
      );
      const language = resolveChannelLanguage({
        language: entry.tvgLanguage,
        name: entry.name,
        tvgId: entry.tvgId,
        network: entry.groupTitle || providerLabel,
        countryCode,
        originCountryCode: countryCode,
      });

      const networkLabel = countryCode
        ? `${providerLabel} · ${countryCode}`
        : providerLabel;

      const idSlug = entry.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 26);

      const channel: Channel = {
        id: `fast-${provider}-${scored.length + 1}-${idSlug || 'tv'}`,
        name: entry.name,
        category,
        language,
        sourceType: 'Live HLS',
        network: networkLabel,
        groupTitle: networkLabel,
        streamUrl: entry.streamUrl,
        streamReferer: entry.streamReferer,
        streamUserAgent: entry.streamUserAgent,
        logoUrl: entry.logoUrl,
        tvgId: entry.tvgId,
        countryCode,
        originCountryCode: countryCode,
        countryName:
          countryName !== 'Unknown Region' ? countryName : 'International',
        originCountryName:
          countryName !== 'Unknown Region' ? countryName : 'International',
        isGeoRestricted:
          entry.isGeoFlagged ||
          provider === 'samsung' ||
          provider === 'pluto' ||
          provider === 'tubi'
            ? true
            : undefined,
      };

      scored.push({
        channel,
        score: scoreFastChannel(channel, provider),
      });
    }
  };

  // Ingest reliable CORS-open & curated feeds first, then global FAST hubs
  ingest(rokuM3uText, 'roku');
  ingest(plutoM3uText, 'pluto');
  ingest(samsungM3uText, 'samsung');
  ingest(tubiM3uText, 'tubi');
  ingest(freeTvM3uText, 'freetv');

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.channel.name.localeCompare(b.channel.name);
  });

  return scored.slice(0, maxChannels).map((item) => item.channel);
}

export function serializeFastCatalog(
  channels: Channel[],
  fetchedAt: string = new Date().toISOString(),
): CompactWorldCatalogPayload {
  return serializeWorldCatalog(channels, fetchedAt);
}

export function deserializeFastCatalog(
  payload: CompactWorldCatalogPayload,
  startChannelNumber: number = 10001,
): Channel[] {
  if (!payload || !Array.isArray(payload.rows)) return [];
  const categories =
    Array.isArray(payload.categories) && payload.categories.length > 0
      ? payload.categories
      : ['News', 'Sports', 'Entertainment', 'Movies', 'Documentary', 'Kids', 'Animation', 'Music', 'General'];

  const result: Channel[] = new Array(payload.rows.length);

  for (let i = 0; i < payload.rows.length; i++) {
    const row = payload.rows[i];
    const name = row[0] || `FAST Channel ${i + 1}`;
    const streamUrl = row[1] || '';
    const category = (categories[row[2]] ?? 'General') as Channel['category'];
    const countryCode = row[3] || undefined;
    const language = row[4] || 'Other';
    const logoUrl = row[5] || undefined;
    const tvgId = row[6] || undefined;
    const groupTitle = row[7] || undefined;
    const streamReferer = row[8] || undefined;
    const streamUserAgent = row[9] || undefined;

    const countryName = countryCode
      ? resolveChannelCountry({
          countryCode,
          originCountryCode: countryCode,
          countryName: '',
        })
      : 'International';

    const lowerNetwork = (groupTitle || '').toLowerCase();
    const isRegionalFast =
      lowerNetwork.includes('pluto tv') ||
      lowerNetwork.includes('samsung tv plus') ||
      lowerNetwork.includes('tubi');

    result[i] = {
      id: `fast-${i + 1}`,
      channelNumber: startChannelNumber + i,
      name,
      category,
      language,
      sourceType: 'Live HLS',
      network: groupTitle || `${countryName} · ${category}`,
      groupTitle,
      streamUrl,
      streamReferer,
      streamUserAgent,
      logoUrl,
      tvgId,
      countryCode,
      originCountryCode: countryCode,
      countryName,
      originCountryName: countryName,
      isGeoRestricted: isRegionalFast ? true : undefined,
    };
  }

  return result;
}
