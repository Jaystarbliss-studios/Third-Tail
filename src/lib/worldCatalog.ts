import type { Channel, ChannelCategory, WorldRegion } from '../types/channel';
import {
  extractCountryCode,
  isGeoBlockedChannel,
  isNot247Channel,
  normalizeCountryCode,
  resolveCountryName,
  stripGeoBlockedLabel,
} from './iptvFeeds';
import { resolveChannelCountry, resolveChannelLanguage } from './channelGuide';
import { sanitizeMediaUrl } from './urlSecurity';

export const WORLD_INDEX_M3U_URL = 'https://iptv-org.github.io/iptv/index.m3u';
export const NIGERIA_COUNTRY_M3U_URL =
  'https://iptv-org.github.io/iptv/countries/ng.m3u';
export const AFRICA_REGION_M3U_URL =
  'https://iptv-org.github.io/iptv/regions/afr.m3u';

export const WORLD_REGIONS: WorldRegion[] = [
  'ALL',
  'Nigeria',
  'Africa',
  'Europe',
  'Americas',
  'Asia',
  'Middle East',
  'Oceania',
];

export const WORLD_REGION_LABELS: Record<WorldRegion, string> = {
  ALL: 'All World',
  Nigeria: 'Nigeria',
  Africa: 'Africa',
  Europe: 'Europe',
  Americas: 'Americas',
  Asia: 'Asia',
  'Middle East': 'Middle East',
  Oceania: 'Oceania',
};

const COMPACT_CATEGORIES: ChannelCategory[] = [
  'News',
  'Sports',
  'Entertainment',
  'Movies',
  'Documentary',
  'Kids',
  'Animation',
  'Music',
  'General',
];

const COMPACT_CATEGORY_TO_INDEX = new Map<ChannelCategory, number>(
  COMPACT_CATEGORIES.map((cat, idx) => [cat, idx]),
);

// Complete ISO 3166-1 alpha-2 country code -> Continent / Broadcast Region lookup
const AFRICAN_CODES = new Set([
  'DZ', 'AO', 'BJ', 'BW', 'BF', 'BI', 'CV', 'CM', 'CF', 'TD', 'KM', 'CG',
  'CD', 'CI', 'DJ', 'EG', 'GQ', 'ER', 'SZ', 'ET', 'GA', 'GM', 'GH', 'GN',
  'GW', 'KE', 'LS', 'LR', 'LY', 'MG', 'MW', 'ML', 'MR', 'MU', 'YT', 'MA',
  'MZ', 'NA', 'NE', 'NG', 'RE', 'RW', 'SH', 'ST', 'SN', 'SC', 'SL', 'SO',
  'ZA', 'SS', 'SD', 'TZ', 'TG', 'TN', 'UG', 'EH', 'ZM', 'ZW',
]);

const MIDDLE_EAST_CODES = new Set([
  'AE', 'BH', 'CY', 'IQ', 'IR', 'IL', 'JO', 'KW', 'LB', 'OM', 'PS', 'QA',
  'SA', 'SY', 'TR', 'YE',
]);

const EUROPE_CODES = new Set([
  'AL', 'AD', 'AT', 'BY', 'BE', 'BA', 'BG', 'HR', 'CZ', 'DK', 'EE', 'FO',
  'FI', 'FR', 'DE', 'GI', 'GR', 'GG', 'HU', 'IS', 'IE', 'IM', 'IT', 'JE',
  'XK', 'LV', 'LI', 'LT', 'LU', 'MT', 'MD', 'MC', 'ME', 'NL', 'MK', 'NO',
  'PL', 'PT', 'RO', 'RU', 'SM', 'RS', 'SK', 'SI', 'ES', 'SE', 'CH', 'UA',
  'GB', 'VA', 'GE', 'AM', 'AZ',
]);

const AMERICAS_CODES = new Set([
  'AG', 'AR', 'AW', 'BS', 'BB', 'BZ', 'BM', 'BO', 'BQ', 'BR', 'CA', 'KY',
  'CL', 'CO', 'CR', 'CU', 'CW', 'DM', 'DO', 'EC', 'SV', 'FK', 'GF', 'GL',
  'GD', 'GP', 'GT', 'GY', 'HT', 'HN', 'JM', 'MQ', 'MX', 'MS', 'NI', 'PA',
  'PY', 'PE', 'PR', 'BL', 'KN', 'LC', 'MF', 'PM', 'VC', 'SX', 'SR', 'TT',
  'TC', 'US', 'UY', 'VE', 'VG', 'VI',
]);

const ASIA_CODES = new Set([
  'AF', 'BD', 'BT', 'BN', 'KH', 'CN', 'HK', 'IN', 'ID', 'JP', 'KZ', 'KP',
  'KR', 'KG', 'LA', 'MO', 'MY', 'MV', 'MN', 'MM', 'NP', 'PK', 'PH', 'SG',
  'LK', 'TW', 'TJ', 'TH', 'TL', 'TM', 'UZ', 'VN',
]);

const OCEANIA_CODES = new Set([
  'AS', 'AU', 'CK', 'FJ', 'PF', 'GU', 'KI', 'MH', 'FM', 'NR', 'NC', 'NZ',
  'NU', 'NF', 'MP', 'PW', 'PG', 'PN', 'WS', 'SB', 'TK', 'TO', 'TV', 'VU',
  'WF',
]);

export type BroadcastContinent =
  | 'Africa'
  | 'Europe'
  | 'Americas'
  | 'Asia'
  | 'Middle East'
  | 'Oceania'
  | 'Other';

/**
 * Resolves a channel's broadcast continent/region from its ISO country code or country name.
 */
export function resolveChannelWorldRegion(
  channel: Pick<
    Channel,
    'countryCode' | 'originCountryCode' | 'countryName' | 'name' | 'network'
  >,
): BroadcastContinent {
  const code = normalizeCountryCode(
    channel.originCountryCode || channel.countryCode,
  );
  if (code) {
    if (AFRICAN_CODES.has(code)) return 'Africa';
    if (MIDDLE_EAST_CODES.has(code)) return 'Middle East';
    if (EUROPE_CODES.has(code)) return 'Europe';
    if (AMERICAS_CODES.has(code)) return 'Americas';
    if (ASIA_CODES.has(code)) return 'Asia';
    if (OCEANIA_CODES.has(code)) return 'Oceania';
  }

  const countryLower = (channel.countryName || '').toLowerCase();
  if (
    countryLower === 'nigeria' ||
    countryLower === 'ghana' ||
    countryLower === 'kenya' ||
    countryLower === 'south africa' ||
    countryLower === 'egypt' ||
    countryLower === 'morocco' ||
    countryLower === 'ethiopia' ||
    countryLower === 'uganda' ||
    countryLower === 'tanzania' ||
    countryLower === 'cameroon' ||
    countryLower === 'senegal'
  ) {
    return 'Africa';
  }

  const clue = `${channel.name} ${channel.network ?? ''}`.toLowerCase();
  if (/\b(nigeria|africa|africanews|afro|lagos|abuja)\b/.test(clue)) {
    return 'Africa';
  }

  return 'Other';
}

export function isNigerianChannel(
  channel: Pick<
    Channel,
    'countryCode' | 'originCountryCode' | 'countryName' | 'originCountryName'
  >,
): boolean {
  const code = normalizeCountryCode(
    channel.originCountryCode || channel.countryCode,
  );
  if (code === 'NG') return true;
  const name = (
    channel.originCountryName ||
    channel.countryName ||
    ''
  ).toLowerCase();
  return name === 'nigeria';
}

export function matchesWorldRegion(
  channel: Pick<
    Channel,
    | 'countryCode'
    | 'originCountryCode'
    | 'countryName'
    | 'originCountryName'
    | 'name'
    | 'network'
  >,
  region: WorldRegion,
): boolean {
  if (region === 'ALL') return true;
  if (region === 'Nigeria') return isNigerianChannel(channel);
  return resolveChannelWorldRegion(channel) === region;
}

export function buildRegionCounts(
  channels: Channel[],
): Record<WorldRegion, number> {
  const counts: Record<WorldRegion, number> = {
    ALL: channels.length,
    Nigeria: 0,
    Africa: 0,
    Europe: 0,
    Americas: 0,
    Asia: 0,
    'Middle East': 0,
    Oceania: 0,
  };

  for (const ch of channels) {
    if (isNigerianChannel(ch)) {
      counts.Nigeria += 1;
    }
    const region = resolveChannelWorldRegion(ch);
    if (region !== 'Other') {
      counts[region] += 1;
    }
  }

  return counts;
}

/**
 * Maps arbitrary iptv-org `group-title` values (and channel name cues) into
 * Third Tail's canonical ChannelCategory taxonomy.
 */
export function mapWorldGroupToCategory(
  groupTitle?: string,
  channelName?: string,
): ChannelCategory {
  const g = (groupTitle || '').toLowerCase();
  const n = (channelName || '').toLowerCase();

  if (/\b(sport|football|soccer|racing|motorsport|boxing|mma|wrestling|cricket|tennis|golf|nba|nfl|fifa)\b/.test(g)) {
    return 'Sports';
  }
  if (/\b(news|business|legislative|weather|public)\b/.test(g)) {
    return 'News';
  }
  if (/\b(movie|cinema|film|classic)\b/.test(g)) {
    return 'Movies';
  }
  if (/\b(doc|science|nature|history|education|travel|outdoor|auto)\b/.test(g)) {
    return 'Documentary';
  }
  if (/\b(anim|anime|cartoon)\b/.test(g)) {
    return 'Animation';
  }
  if (/\b(kid|child|family|junior)\b/.test(g)) {
    return 'Kids';
  }
  if (/\b(music|radio|concert)\b/.test(g)) {
    return 'Music';
  }
  if (/\b(entertain|comedy|lifestyle|culture|cooking|series|show|relax|shop)\b/.test(g)) {
    return 'Entertainment';
  }

  // Fallback to channel name hints when group-title is General/Undefined
  if (/\b(news|tv24|24\/7 news|arisenews|channels tv|tvc news)\b/.test(n)) {
    return 'News';
  }
  if (/\b(sports?|espn|bein|dazn|fifa|football|soccer)\b/.test(n)) {
    return 'Sports';
  }
  if (/\b(music|mtv|vh1|trace|soundcity|hip hop|fm tv)\b/.test(n)) {
    return 'Music';
  }
  if (/\b(movies?|cinema|filmbox|cine)\b/.test(n)) {
    return 'Movies';
  }
  if (/\b(kids?|cartoon|nick|disney|junior|anime)\b/.test(n)) {
    return 'Kids';
  }

  return 'General';
}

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

function isPlayableHlsUrl(url: string): boolean {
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
  return true;
}

const MAJOR_WORLD_NETWORK_RE =
  /\b(channels tv|tvc|silverbird|stv|galaxy tv|ait|arise|news central|wazobia|soundcity|superscreen|rave tv|nta|sabc|africa 24|africanews|joy news|tv3|citizen tv|ktn|ntv|ghone|utv|bbc|sky news|cnn|bloomberg|euronews|france 24|al jazeera|dw |nhk|abc news|nbc news|cbs news|red bull|bein|fifa|dazn|pluto tv|rakuten|mtv|trace |mbc |rotana|arte|rai |rtve|zdf|ard|tf1|tv5monde|globo|telemundo|univision|cgtn|ndtv|wion)\b/i;

function scoreWorldChannel(ch: Channel): number {
  let score = 0;
  const code = ch.countryCode || '';
  const url = (ch.streamUrl || '').toLowerCase();

  if (code === 'NG') score += 200;
  else if (AFRICAN_CODES.has(code)) score += 90;

  if (url.startsWith('https://')) score += 45;
  if (MAJOR_WORLD_NETWORK_RE.test(ch.name)) score += 60;
  if (/\b(1080p|720p|hd|fhd)\b/i.test(ch.name)) score += 12;
  if (ch.logoUrl) score += 6;
  if (ch.tvgId) score += 5;
  return score;
}

interface ParsedRawEntry {
  name: string;
  streamUrl: string;
  tvgId?: string;
  tvgCountry?: string;
  tvgLanguage?: string;
  logoUrl?: string;
  groupTitle?: string;
  streamReferer?: string;
  streamUserAgent?: string;
}

function parseRawM3uFast(m3uText: string): ParsedRawEntry[] {
  const lines = m3uText.split(/\r?\n/);
  const entries: ParsedRawEntry[] = [];

  let pending: Omit<ParsedRawEntry, 'streamUrl'> | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF:')) {
      const commaIdx = line.lastIndexOf(',');
      const displayName = commaIdx !== -1 ? line.slice(commaIdx + 1).trim() : '';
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

      pending = {
        name: displayName || tvgName || '',
        tvgId,
        tvgCountry,
        tvgLanguage,
        logoUrl,
        groupTitle,
        streamReferer,
        streamUserAgent,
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
    if (safeUrl && isPlayableHlsUrl(safeUrl)) {
      entries.push({
        ...pending,
        streamUrl: safeUrl,
      });
    }
    pending = null;
  }

  return entries;
}

/**
 * Curates the full global + African + Nigerian live TV catalog from iptv-org playlists:
 * - Prioritizes Nigeria (`countries/ng.m3u`) and Africa (`regions/afr.m3u`) first so
 *   every playable Nigerian and African broadcaster is preserved with exact country metadata.
 * - Merges all playable HLS streams from the global `index.m3u` across 150+ countries.
 * - Filters out non-HLS streams (`.mpd`, `srt://`, `rtmp://`, localhost), `[Not 24/7]`,
 *   and `[Geo-blocked]` entries so the main global directory stays fast and playable.
 */
export function curateWorldCatalog(params: {
  worldM3uText: string;
  nigeriaM3uText?: string;
  africaM3uText?: string;
  maxChannels?: number;
}): Channel[] {
  const {
    worldM3uText,
    nigeriaM3uText = '',
    africaM3uText = '',
    maxChannels = 8500,
  } = params;

  const seenUrls = new Set<string>();
  const seenNameCountry = new Set<string>();
  const curated: Channel[] = [];

  const ingest = (
    rawEntries: ParsedRawEntry[],
    forcedCountryCode?: string,
    allowNot247 = false,
  ) => {
    for (const entry of rawEntries) {
      const rawName = entry.name.trim();
      if (!rawName) continue;
      if (!allowNot247 && isNot247Channel(rawName)) continue;
      if (isGeoBlockedChannel(rawName)) continue;

      const urlKey = entry.streamUrl.toLowerCase();
      if (seenUrls.has(urlKey)) continue;

      const cleanName = stripGeoBlockedLabel(rawName)
        .replace(/\s*\[not 24\/7\]\s*/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cleanName) continue;

      const originCountryCode =
        forcedCountryCode ||
        extractCountryCode(entry.tvgId, entry.tvgCountry);
      const originCountryName = originCountryCode
        ? resolveCountryName(originCountryCode)
        : 'International';

      const dedupeKey = `${cleanName.toLowerCase()}|${originCountryCode || 'INT'}`;
      if (seenNameCountry.has(dedupeKey)) continue;

      seenUrls.add(urlKey);
      seenNameCountry.add(dedupeKey);

      const category = mapWorldGroupToCategory(entry.groupTitle, cleanName);
      const language = resolveChannelLanguage({
        language: entry.tvgLanguage,
        name: cleanName,
        tvgId: entry.tvgId,
        network: entry.groupTitle,
        countryCode: originCountryCode,
        originCountryCode,
      });

      const idSlug = cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 28);

      curated.push({
        id: `w-${curated.length + 1}-${idSlug || 'tv'}`,
        name: cleanName,
        category,
        language,
        sourceType: 'Live HLS',
        network: entry.groupTitle || `Global · ${category}`,
        groupTitle: entry.groupTitle,
        streamUrl: entry.streamUrl,
        streamReferer: entry.streamReferer,
        streamUserAgent: entry.streamUserAgent,
        logoUrl: entry.logoUrl,
        tvgId: entry.tvgId,
        countryCode: originCountryCode,
        originCountryCode,
        countryName:
          originCountryName !== 'Unknown Region'
            ? originCountryName
            : 'International',
        originCountryName:
          originCountryName !== 'Unknown Region'
            ? originCountryName
            : 'International',
      });
    }
  };

  if (nigeriaM3uText) {
    // Allow Nigerian stations even if tagged [Not 24/7] (some Nigerian terrestrial feeds broadcast daytime hours)
    ingest(parseRawM3uFast(nigeriaM3uText), 'NG', true);
  }
  if (africaM3uText) {
    ingest(parseRawM3uFast(africaM3uText), undefined, false);
  }
  if (worldM3uText) {
    ingest(parseRawM3uFast(worldM3uText), undefined, false);
  }

  curated.sort((a, b) => {
    const diff = scoreWorldChannel(b) - scoreWorldChannel(a);
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name);
  });

  return curated.slice(0, maxChannels);
}

/**
 * Compact tuple representation keeping 7,000-8,500 global channels under ~1.4 MB raw
 * (~280 KB gzipped) so Netlify Functions (6 MB limit) and browsers load instantaneously.
 *
 * Tuple indices:
 * [0] name
 * [1] streamUrl
 * [2] categoryIndex (into COMPACT_CATEGORIES)
 * [3] countryCode (e.g. 'NG', 'GB', '')
 * [4] language (e.g. 'English', 'French')
 * [5] logoUrl (optional)
 * [6] tvgId (optional)
 * [7] groupTitle (optional)
 * [8] streamReferer (optional)
 * [9] streamUserAgent (optional)
 */
export type CompactWorldRow = [
  string,
  string,
  number,
  string,
  string,
  string?,
  string?,
  string?,
  string?,
  string?,
];

export interface CompactWorldCatalogPayload {
  version: 1;
  categories: ChannelCategory[];
  count: number;
  nigeriaCount: number;
  africaCount: number;
  countryCount: number;
  fetchedAt: string;
  rows: CompactWorldRow[];
}

export function serializeWorldCatalog(
  channels: Channel[],
  fetchedAt: string = new Date().toISOString(),
): CompactWorldCatalogPayload {
  const countries = new Set<string>();
  let nigeriaCount = 0;
  let africaCount = 0;

  const rows: CompactWorldRow[] = channels.map((ch) => {
    const code = ch.originCountryCode || ch.countryCode || '';
    if (code) countries.add(code);
    if (isNigerianChannel(ch)) nigeriaCount += 1;
    if (resolveChannelWorldRegion(ch) === 'Africa') africaCount += 1;

    const catIdx = COMPACT_CATEGORY_TO_INDEX.get(ch.category) ?? 8; // 8 = 'General'
    const row: CompactWorldRow = [
      ch.name,
      ch.streamUrl || '',
      catIdx,
      code,
      ch.language || 'Other',
    ];

    // Only append trailing optional fields if present to save JSON bytes
    if (
      ch.logoUrl ||
      ch.tvgId ||
      ch.groupTitle ||
      ch.streamReferer ||
      ch.streamUserAgent
    ) {
      row.push(ch.logoUrl || '');
    }
    if (ch.tvgId || ch.groupTitle || ch.streamReferer || ch.streamUserAgent) {
      row.push(ch.tvgId || '');
    }
    if (ch.groupTitle || ch.streamReferer || ch.streamUserAgent) {
      row.push(ch.groupTitle || '');
    }
    if (ch.streamReferer || ch.streamUserAgent) {
      row.push(ch.streamReferer || '');
    }
    if (ch.streamUserAgent) {
      row.push(ch.streamUserAgent);
    }

    return row;
  });

  return {
    version: 1,
    categories: [...COMPACT_CATEGORIES],
    count: rows.length,
    nigeriaCount,
    africaCount,
    countryCount: countries.size,
    fetchedAt,
    rows,
  };
}

export function deserializeWorldCatalog(
  payload: CompactWorldCatalogPayload,
  startChannelNumber: number = 1001,
): Channel[] {
  if (!payload || !Array.isArray(payload.rows)) return [];
  const categories =
    Array.isArray(payload.categories) && payload.categories.length > 0
      ? payload.categories
      : COMPACT_CATEGORIES;

  const result: Channel[] = new Array(payload.rows.length);

  for (let i = 0; i < payload.rows.length; i++) {
    const row = payload.rows[i];
    const name = row[0] || `World Channel ${i + 1}`;
    const streamUrl = row[1] || '';
    const category = categories[row[2]] ?? 'General';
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

    result[i] = {
      id: `world-${i + 1}`,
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
    };
  }

  return result;
}
