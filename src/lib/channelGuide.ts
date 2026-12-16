import type { Channel, ChannelSortOrder } from '../types/channel';

/**
 * Dedicated 3-digit TV channel number blocks per category/source
 * so every channel has a memorable, non-colliding 3-digit dial number.
 */
export const CHANNEL_NUMBER_RANGES = {
  featured: 101,
  news: 201,
  sports: 301,
  entertainment: 401,
  movies: 501,
  documentary: 601,
  kids: 701,
  animation: 751,
  music: 801,
  geo: 851,
  custom: 951,
  world: 1001,
  fast: 10001,
} as const;

export const LIVE_BEHIND_THRESHOLD_SECONDS = 5;

export interface LanguageFilterBucket {
  language: string;
  count: number;
}

const LANGUAGE_ALIASES: Record<string, string> = {
  en: 'English',
  eng: 'English',
  english: 'English',
  de: 'German',
  deu: 'German',
  ger: 'German',
  deutsch: 'German',
  german: 'German',
  fr: 'French',
  fra: 'French',
  fre: 'French',
  francais: 'French',
  français: 'French',
  french: 'French',
  es: 'Spanish',
  spa: 'Spanish',
  espanol: 'Spanish',
  español: 'Spanish',
  spanish: 'Spanish',
  ar: 'Arabic',
  ara: 'Arabic',
  arabic: 'Arabic',
  it: 'Italian',
  ita: 'Italian',
  italiano: 'Italian',
  italian: 'Italian',
  pt: 'Portuguese',
  por: 'Portuguese',
  portugues: 'Portuguese',
  português: 'Portuguese',
  portuguese: 'Portuguese',
  ja: 'Japanese',
  jpn: 'Japanese',
  japanese: 'Japanese',
  ko: 'Korean',
  kor: 'Korean',
  korean: 'Korean',
  tr: 'Turkish',
  tur: 'Turkish',
  turkce: 'Turkish',
  türkçe: 'Turkish',
  turkish: 'Turkish',
  nl: 'Dutch',
  nld: 'Dutch',
  dut: 'Dutch',
  nederlands: 'Dutch',
  dutch: 'Dutch',
  ru: 'Russian',
  rus: 'Russian',
  russian: 'Russian',
  hi: 'Hindi',
  hin: 'Hindi',
  hindi: 'Hindi',
  zh: 'Chinese',
  zho: 'Chinese',
  chi: 'Chinese',
  chinese: 'Chinese',
  mandarin: 'Chinese',
  pl: 'Polish',
  pol: 'Polish',
  polski: 'Polish',
  polish: 'Polish',
  sv: 'Swedish',
  swe: 'Swedish',
  swedish: 'Swedish',
  no: 'Norwegian',
  nor: 'Norwegian',
  norwegian: 'Norwegian',
  el: 'Greek',
  ell: 'Greek',
  greek: 'Greek',
  uk: 'Ukrainian',
  ukr: 'Ukrainian',
  ukrainian: 'Ukrainian',
  fa: 'Persian',
  fas: 'Persian',
  persian: 'Persian',
  farsi: 'Persian',
  id: 'Indonesian',
  ind: 'Indonesian',
  indonesian: 'Indonesian',
  ro: 'Romanian',
  ron: 'Romanian',
  romanian: 'Romanian',
  vi: 'Vietnamese',
  vie: 'Vietnamese',
  vietnamese: 'Vietnamese',
  th: 'Thai',
  tha: 'Thai',
  thai: 'Thai',
};

const COUNTRY_TO_DEFAULT_LANGUAGE: Record<string, string> = {
  US: 'English',
  GB: 'English',
  AU: 'English',
  CA: 'English',
  IE: 'English',
  NZ: 'English',
  ZA: 'English',
  NG: 'English',
  GH: 'English',
  KE: 'English',
  UG: 'English',
  ZW: 'English',
  ZM: 'English',
  BW: 'English',
  NA: 'English',
  TZ: 'English',
  RW: 'English',
  SL: 'English',
  LR: 'English',
  GM: 'English',
  MW: 'English',
  JM: 'English',
  TT: 'English',
  SG: 'English',
  PH: 'English',
  DE: 'German',
  AT: 'German',
  CH: 'German',
  FR: 'French',
  BE: 'French',
  LU: 'French',
  CG: 'French',
  CD: 'French',
  CI: 'French',
  SN: 'French',
  CM: 'French',
  BJ: 'French',
  TG: 'French',
  BF: 'French',
  ML: 'French',
  NE: 'French',
  GN: 'French',
  GA: 'French',
  TD: 'French',
  MG: 'French',
  HT: 'French',
  ES: 'Spanish',
  MX: 'Spanish',
  AR: 'Spanish',
  CO: 'Spanish',
  CL: 'Spanish',
  PE: 'Spanish',
  VE: 'Spanish',
  UY: 'Spanish',
  EC: 'Spanish',
  DO: 'Spanish',
  BO: 'Spanish',
  PY: 'Spanish',
  CR: 'Spanish',
  PA: 'Spanish',
  GT: 'Spanish',
  HN: 'Spanish',
  SV: 'Spanish',
  NI: 'Spanish',
  CU: 'Spanish',
  PR: 'Spanish',
  BR: 'Portuguese',
  PT: 'Portuguese',
  AO: 'Portuguese',
  MZ: 'Portuguese',
  CV: 'Portuguese',
  IT: 'Italian',
  JP: 'Japanese',
  KR: 'Korean',
  TR: 'Turkish',
  NL: 'Dutch',
  SA: 'Arabic',
  AE: 'Arabic',
  QA: 'Arabic',
  EG: 'Arabic',
  LB: 'Arabic',
  JO: 'Arabic',
  MA: 'Arabic',
  DZ: 'Arabic',
  TN: 'Arabic',
  LY: 'Arabic',
  SD: 'Arabic',
  IQ: 'Arabic',
  KW: 'Arabic',
  OM: 'Arabic',
  BH: 'Arabic',
  YE: 'Arabic',
  SY: 'Arabic',
  PS: 'Arabic',
  IN: 'Hindi',
  RU: 'Russian',
  BY: 'Russian',
  KZ: 'Russian',
  PL: 'Polish',
  SE: 'Swedish',
  NO: 'Norwegian',
  CN: 'Chinese',
  TW: 'Chinese',
  HK: 'Chinese',
  GR: 'Greek',
  CY: 'Greek',
  UA: 'Ukrainian',
  IR: 'Persian',
  ID: 'Indonesian',
  RO: 'Romanian',
  MD: 'Romanian',
  VN: 'Vietnamese',
  TH: 'Thai',
};

const TEXT_LANGUAGE_PATTERNS: Array<{ pattern: RegExp; language: string }> = [
  { pattern: /\b(english|eng)\b/i, language: 'English' },
  { pattern: /\b(deutsch|german|deu)\b/i, language: 'German' },
  { pattern: /\b(français|francais|french|fra)\b/i, language: 'French' },
  { pattern: /\b(español|espanol|spanish|latino)\b/i, language: 'Spanish' },
  { pattern: /\b(arabic|arabia|al\s*arabiya)\b|[\u0600-\u06FF]/i, language: 'Arabic' },
  { pattern: /\b(italiano|italian)\b/i, language: 'Italian' },
  { pattern: /\b(português|portugues|portuguese|brasil)\b/i, language: 'Portuguese' },
  { pattern: /\b(japanese|nihon)\b|[\u3040-\u30FF]/i, language: 'Japanese' },
  { pattern: /\b(korean|hangul)\b|[\uAC00-\uD7AF]/i, language: 'Korean' },
  { pattern: /\b(türkçe|turkce|turkish)\b/i, language: 'Turkish' },
  { pattern: /\b(nederlands|dutch)\b/i, language: 'Dutch' },
  { pattern: /\b(russian|russiya)\b|[\u0400-\u04FF]/i, language: 'Russian' },
  { pattern: /\b(hindi)\b|[\u0900-\u097F]/i, language: 'Hindi' },
  { pattern: /\b(chinese|mandarin|cantonese)\b|[\u4E00-\u9FFF]/i, language: 'Chinese' },
  { pattern: /\b(polski|polish)\b/i, language: 'Polish' },
];

/**
 * Formats a channel number into a fixed 3-digit TV guide string (e.g. 101, 007).
 */
export function formatChannelNumber(num?: number): string {
  if (typeof num !== 'number' || !Number.isFinite(num) || num <= 0) {
    return '---';
  }
  return String(Math.floor(num)).padStart(3, '0');
}

/**
 * Normalizes raw `tvg-language` or explicit language labels to a canonical display name.
 */
export function normalizeLanguageName(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const firstToken = raw
    .split(/[;,/|]+/)[0]
    ?.trim()
    .toLowerCase();
  if (!firstToken) return undefined;
  if (LANGUAGE_ALIASES[firstToken]) {
    return LANGUAGE_ALIASES[firstToken];
  }
  const clean = firstToken.replace(/[^a-z\u00c0-\u024f\s-]/gi, '').trim();
  if (!clean) return undefined;
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

/**
 * Resolves a channel's broadcast language from explicit metadata, title/tvgId cues,
 * or broadcaster origin country fallback.
 */
export function resolveChannelLanguage(
  channel: Pick<
    Channel,
    'language' | 'name' | 'tvgId' | 'network' | 'countryCode' | 'originCountryCode'
  >,
): string {
  const explicit = normalizeLanguageName(channel.language);
  if (explicit) return explicit;

  const clueText = `${channel.name} ${channel.tvgId ?? ''} ${channel.network ?? ''}`;
  for (const entry of TEXT_LANGUAGE_PATTERNS) {
    if (entry.pattern.test(clueText)) {
      return entry.language;
    }
  }

  const country = (channel.originCountryCode || channel.countryCode || '')
    .trim()
    .toUpperCase();
  if (country && COUNTRY_TO_DEFAULT_LANGUAGE[country]) {
    return COUNTRY_TO_DEFAULT_LANGUAGE[country];
  }

  return 'Other';
}

/**
 * Assigns sequential 3-digit channel numbers starting at `startNumber`
 * and guarantees every channel carries a normalized `language`.
 */
export function assignChannelNumbers(
  channels: Channel[],
  startNumber: number,
): Channel[] {
  return channels.map((ch, idx) => ({
    ...ch,
    channelNumber: ch.channelNumber ?? startNumber + idx,
    language: resolveChannelLanguage(ch),
  }));
}

/**
 * Finds a channel by its exact dedicated 3-digit channel number.
 */
export function findChannelByNumber(
  channels: Channel[],
  rawInput: string | number,
): Channel | null {
  const cleaned =
    typeof rawInput === 'number'
      ? String(Math.floor(rawInput))
      : rawInput.replace(/\D/g, '');
  if (!cleaned) return null;
  const target = Number.parseInt(cleaned, 10);
  if (!Number.isFinite(target) || target <= 0) return null;

  return channels.find((ch) => ch.channelNumber === target) ?? null;
}

/**
 * Aggregates available languages across a channel list sorted by count descending
 * (`Other` always placed last).
 */
export function buildLanguageBuckets(channels: Channel[]): LanguageFilterBucket[] {
  const counts = new Map<string, number>();
  for (const ch of channels) {
    const lang = resolveChannelLanguage(ch);
    counts.set(lang, (counts.get(lang) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .map(([language, count]) => ({ language, count }))
    .sort((a, b) => {
      if (a.language === 'Other') return 1;
      if (b.language === 'Other') return -1;
      if (b.count !== a.count) return b.count - a.count;
      return a.language.localeCompare(b.language);
    });
}

/**
 * Sorts channels according to the active user-selected sort mode.
 */
export function sortChannels(
  channels: Channel[],
  sortBy: ChannelSortOrder,
): Channel[] {
  const copy = [...channels];
  switch (sortBy) {
    case 'name-asc':
      return copy.sort((a, b) => a.name.localeCompare(b.name));
    case 'name-desc':
      return copy.sort((a, b) => b.name.localeCompare(a.name));
    case 'language':
      return copy.sort((a, b) => {
        const langA = resolveChannelLanguage(a);
        const langB = resolveChannelLanguage(b);
        if (langA === 'Other' && langB !== 'Other') return 1;
        if (langB === 'Other' && langA !== 'Other') return -1;
        const cmp = langA.localeCompare(langB);
        if (cmp !== 0) return cmp;
        return (a.channelNumber ?? 999) - (b.channelNumber ?? 999);
      });
    case 'number':
    default:
      return copy.sort(
        (a, b) => (a.channelNumber ?? 999) - (b.channelNumber ?? 999),
      );
  }
}

/**
 * Instant global search across all loaded channels, prioritizing exact 3-digit
 * channel number matches, prefix channel-number matches, and name/language hits.
 */
export function searchGlobalChannels(
  channels: Channel[],
  query: string,
  limit: number = 8,
): Channel[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return [];
  const digitsOnly = trimmed.replace(/\D/g, '');
  const isNumericQuery = /^\d{1,5}$/.test(trimmed);

  const scored: Array<{ channel: Channel; score: number }> = [];

  for (const ch of channels) {
    const numStr = formatChannelNumber(ch.channelNumber);
    const rawNumStr = ch.channelNumber ? String(Math.floor(ch.channelNumber)) : '';
    const lang = resolveChannelLanguage(ch).toLowerCase();
    const nameLower = ch.name.toLowerCase();
    let score = 0;

    if (
      digitsOnly &&
      (numStr === digitsOnly.padStart(3, '0') || rawNumStr === digitsOnly)
    ) {
      score += 1000;
    } else if (
      isNumericQuery &&
      (numStr.startsWith(digitsOnly) || rawNumStr.startsWith(digitsOnly))
    ) {
      score += 500;
    } else if (digitsOnly && numStr.includes(digitsOnly)) {
      score += 250;
    }

    if (nameLower.startsWith(trimmed)) {
      score += 400;
    } else if (nameLower.includes(trimmed)) {
      score += 200;
    }

    if (lang.startsWith(trimmed)) {
      score += 180;
    } else if (lang.includes(trimmed)) {
      score += 120;
    }

    const secondary = [
      ch.category,
      ch.network ?? '',
      ch.countryName ?? '',
      ch.sourceType,
    ]
      .join(' ')
      .toLowerCase();
    if (secondary.includes(trimmed)) {
      score += 80;
    }

    if (score > 0) {
      scored.push({ channel: ch, score });
    }
  }

  return scored
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return (a.channel.channelNumber ?? 999) - (b.channel.channelNumber ?? 999);
    })
    .slice(0, limit)
    .map((entry) => entry.channel);
}

/**
 * Circular Previous / Next channel navigation over an ordered channel list.
 */
export function getAdjacentChannel(
  channels: Channel[],
  currentChannelId: string,
  direction: 'prev' | 'next',
): Channel | null {
  if (channels.length === 0) return null;
  const currentIndex = channels.findIndex((ch) => ch.id === currentChannelId);
  if (currentIndex === -1) {
    return direction === 'next'
      ? channels[0]
      : channels[channels.length - 1];
  }
  const offset = direction === 'next' ? 1 : -1;
  const nextIndex = (currentIndex + offset + channels.length) % channels.length;
  return channels[nextIndex] ?? null;
}

/**
 * Evaluates how far behind the live broadcast edge the viewer currently is,
 * combining HLS liveSyncPosition / seekable DVR edge with elapsed pause duration.
 */
export function computeLiveEdgeLagSeconds(input: {
  liveSyncPosition?: number | null;
  seekableEnd?: number | null;
  currentTime?: number | null;
  pausedSeconds?: number;
  thresholdSeconds?: number;
}): { lagSeconds: number; isBehindLive: boolean } {
  const threshold = input.thresholdSeconds ?? LIVE_BEHIND_THRESHOLD_SECONDS;
  const currentTime =
    typeof input.currentTime === 'number' && Number.isFinite(input.currentTime)
      ? input.currentTime
      : null;

  let edgeLag = 0;
  if (currentTime !== null) {
    const syncPos =
      typeof input.liveSyncPosition === 'number' &&
      Number.isFinite(input.liveSyncPosition) &&
      input.liveSyncPosition > 0
        ? input.liveSyncPosition
        : null;
    const seekEnd =
      typeof input.seekableEnd === 'number' &&
      Number.isFinite(input.seekableEnd) &&
      input.seekableEnd > 0
        ? input.seekableEnd
        : null;

    const liveReference = syncPos ?? seekEnd;

    if (liveReference !== null) {
      edgeLag = Math.max(0, liveReference - currentTime);
    }
  }

  const pauseLag =
    typeof input.pausedSeconds === 'number' &&
    Number.isFinite(input.pausedSeconds) &&
    input.pausedSeconds > 0
      ? input.pausedSeconds
      : 0;

  const lagSeconds = Math.round(Math.max(edgeLag, pauseLag));
  return {
    lagSeconds,
    isBehindLive: lagSeconds >= threshold,
  };
}

export interface CountryGuideBucket {
  country: string;
  count: number;
}

const COUNTRY_CODE_LABELS: Record<string, string> = {
  US: 'United States',
  GB: 'United Kingdom',
  UK: 'United Kingdom',
  DE: 'Germany',
  FR: 'France',
  QA: 'Qatar',
  AT: 'Austria',
  CH: 'Switzerland',
  ES: 'Spain',
  IT: 'Italy',
  NL: 'Netherlands',
  BE: 'Belgium',
  CA: 'Canada',
  AU: 'Australia',
  JP: 'Japan',
  KR: 'South Korea',
  IN: 'India',
  BR: 'Brazil',
  MX: 'Mexico',
  TR: 'Türkiye',
  SA: 'Saudi Arabia',
  AE: 'United Arab Emirates',
  EG: 'Egypt',
  PL: 'Poland',
  SE: 'Sweden',
  NO: 'Norway',
  PT: 'Portugal',
  IE: 'Ireland',
  NZ: 'New Zealand',
  ZA: 'South Africa',
  NG: 'Nigeria',
  GH: 'Ghana',
  KE: 'Kenya',
  UG: 'Uganda',
  CG: 'Congo',
  SG: 'Singapore',
  GR: 'Greece',
  UA: 'Ukraine',
  RO: 'Romania',
  ID: 'Indonesia',
  VN: 'Vietnam',
  TH: 'Thailand',
  AR: 'Argentina',
  CO: 'Colombia',
  CL: 'Chile',
  CN: 'China',
  TW: 'Taiwan',
  HK: 'Hong Kong',
};

const GUIDE_REGION_DISPLAY =
  typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
    ? new Intl.DisplayNames(['en'], { type: 'region' })
    : null;

/**
 * Resolves a human-readable country label for any channel (falling back to International).
 */
export function resolveChannelCountry(
  channel: Pick<Channel, 'countryName' | 'countryCode' | 'originCountryCode'>,
): string {
  const explicitName = channel.countryName?.trim();
  if (
    explicitName &&
    explicitName.toLowerCase() !== 'unknown' &&
    explicitName.toLowerCase() !== 'unknown region'
  ) {
    return explicitName;
  }
  const code = (channel.originCountryCode || channel.countryCode || '')
    .trim()
    .toUpperCase();
  const normalizedCode = code === 'UK' ? 'GB' : code;
  if (normalizedCode && COUNTRY_CODE_LABELS[normalizedCode]) {
    return COUNTRY_CODE_LABELS[normalizedCode];
  }
  if (normalizedCode && /^[A-Z]{2}$/.test(normalizedCode) && GUIDE_REGION_DISPLAY) {
    try {
      const display = GUIDE_REGION_DISPLAY.of(normalizedCode);
      if (display && display.toUpperCase() !== normalizedCode) {
        return display;
      }
    } catch {
      // Ignore invalid ISO code
    }
  }
  return 'International';
}

/**
 * Aggregates available countries across a channel list sorted by count descending.
 */
export function buildCountryBuckets(channels: Channel[]): CountryGuideBucket[] {
  const counts = new Map<string, number>();
  for (const ch of channels) {
    const country = resolveChannelCountry(ch);
    counts.set(country, (counts.get(country) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .map(([country, count]) => ({ country, count }))
    .sort((a, b) => {
      if (a.country === 'International') return 1;
      if (b.country === 'International') return -1;
      if (b.count !== a.count) return b.count - a.count;
      return a.country.localeCompare(b.country);
    });
}

export type AppRoute =
  | { page: 'browse'; section: 'discover' | 'favorites' }
  | { page: 'watch'; channelRef: string };

/**
 * Parses a browser pathname into either the Browse/Guide page or the dedicated TV Watch page.
 */
export function parseAppRoute(pathname: string): AppRoute {
  const cleanPath = (pathname || '/').split('?')[0].replace(/\/+$/, '') || '/';

  if (cleanPath === '/favorites') {
    return { page: 'browse', section: 'favorites' };
  }

  const watchMatch = /^\/watch\/([^/]+)$/i.exec(cleanPath);
  if (watchMatch && watchMatch[1]) {
    let decoded = watchMatch[1];
    try {
      decoded = decodeURIComponent(watchMatch[1]);
    } catch {
      // Keep raw segment if malformed percent-encoding
    }
    if (decoded.trim()) {
      return { page: 'watch', channelRef: decoded.trim() };
    }
  }

  return { page: 'browse', section: 'discover' };
}

/**
 * Builds the canonical Watch Page URL path for a channel (preferring its 3-digit channel number).
 */
export function buildWatchPath(
  channel: Pick<Channel, 'id' | 'channelNumber'>,
): string {
  if (
    typeof channel.channelNumber === 'number' &&
    Number.isFinite(channel.channelNumber) &&
    channel.channelNumber > 0
  ) {
    return `/watch/${formatChannelNumber(channel.channelNumber)}`;
  }
  return `/watch/${encodeURIComponent(channel.id)}`;
}

/**
 * Resolves a Watch Page route reference (`/watch/101` or `/watch/dw-news`) to a loaded Channel.
 */
export function resolveChannelFromRouteRef(
  channels: Channel[],
  channelRef: string,
): Channel | null {
  const trimmed = channelRef.trim();
  if (!trimmed) return null;

  if (/^\d{1,5}$/.test(trimmed)) {
    const byNum = findChannelByNumber(channels, trimmed);
    if (byNum) return byNum;
  }

  return (
    channels.find((ch) => ch.id.toLowerCase() === trimmed.toLowerCase()) ?? null
  );
}
