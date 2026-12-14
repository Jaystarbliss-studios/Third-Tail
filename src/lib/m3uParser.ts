import type { Channel, ChannelCategory } from '../types/channel';
import { resolveChannelLanguage } from './channelGuide';
import { extractCountryCode, resolveCountryName } from './iptvFeeds';
import { sanitizeMediaUrl } from './urlSecurity';

export interface XtreamRawCategory {
  category_id: string | number;
  category_name: string;
}

export interface XtreamRawStream {
  stream_id: string | number;
  name: string;
  stream_icon?: string;
  category_id?: string | number;
}

/**
 * Extracts quoted attributes like tvg-logo="..." or group-title="..." from an #EXTINF line.
 */
function extractExtinfAttr(line: string, attrName: string): string | undefined {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const quoted = new RegExp(`${escaped}="([^"]*)"`, 'i').exec(line);
  if (quoted && quoted[1]) {
    return quoted[1].trim();
  }
  const unquoted = new RegExp(`${escaped}=([^\\s,]+)`, 'i').exec(line);
  if (unquoted && unquoted[1]) {
    return unquoted[1].trim();
  }
  return undefined;
}

/**
 * Sanitizes an optional HTTP header value from #EXTVLCOPT (strips CR/LF and control chars, caps length).
 */
function sanitizeHeaderValue(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/[\r\n\0-\x1f\x7f]/g, '').trim().slice(0, 256);
  return cleaned || undefined;
}

/**
 * Maps an arbitrary M3U group-title into one of Third Tail's clean categories.
 */
export function normalizeImportedCategory(groupTitle?: string): ChannelCategory {
  if (!groupTitle) return 'Custom';
  const lower = groupTitle.toLowerCase();
  if (lower.includes('sport') || lower.includes('football') || lower.includes('soccer') || lower.includes('racing')) {
    return 'Sports';
  }
  if (lower.includes('doc') || lower.includes('science') || lower.includes('nature') || lower.includes('history')) {
    return 'Documentary';
  }
  if (
    lower.includes('kid') ||
    lower.includes('child') ||
    lower.includes('family') ||
    lower.includes('junior')
  ) {
    return 'Kids';
  }
  if (lower.includes('anim') || lower.includes('cartoon') || lower.includes('anime')) {
    return 'Animation';
  }
  if (lower.includes('news') || lower.includes('world') || lower.includes('business')) {
    return 'News';
  }
  if (lower.includes('movie') || lower.includes('cinema') || lower.includes('film')) {
    return 'Movies';
  }
  return 'Custom';
}

function makeStableChannelId(prefix: string, index: number, name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return `${prefix}-${index}-${slug || 'stream'}`;
}

/**
 * Parses an M3U / M3U8 text playlist into unified Channel objects.
 * Never downloads media segments; strictly parses #EXTINF metadata lines and stream URLs.
 */
export function parseM3U(
  content: string,
  options: { playlistId?: string; maxChannels?: number } = {},
): Channel[] {
  const maxChannels = options.maxChannels ?? 250;
  const playlistId = options.playlistId ?? 'custom-m3u';
  const lines = content.split(/\r?\n/);

  const channels: Channel[] = [];
  let pendingMeta: {
    name: string;
    logoUrl?: string;
    groupTitle?: string;
    tvgId?: string;
    tvgCountry?: string;
    tvgLanguage?: string;
    streamReferer?: string;
    streamUserAgent?: string;
  } | null = null;

  for (let i = 0; i < lines.length; i++) {
    if (channels.length >= maxChannels) break;
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF:')) {
      const commaIndex = line.lastIndexOf(',');
      const displayName =
        commaIndex !== -1 ? line.slice(commaIndex + 1).trim() : '';
      const tvgId = extractExtinfAttr(line, 'tvg-id');
      const tvgCountry = extractExtinfAttr(line, 'tvg-country');
      const tvgLanguage = extractExtinfAttr(line, 'tvg-language');
      const tvgName = extractExtinfAttr(line, 'tvg-name');
      const logoUrl = sanitizeMediaUrl(extractExtinfAttr(line, 'tvg-logo'));
      const groupTitle = extractExtinfAttr(line, 'group-title');
      const inlineReferer = sanitizeMediaUrl(extractExtinfAttr(line, 'http-referrer'));
      const inlineUa = sanitizeHeaderValue(extractExtinfAttr(line, 'http-user-agent'));

      pendingMeta = {
        name: displayName || tvgName || `Channel ${channels.length + 1}`,
        logoUrl,
        groupTitle,
        tvgId: tvgId || undefined,
        tvgCountry: tvgCountry || undefined,
        tvgLanguage: tvgLanguage || undefined,
        streamReferer: inlineReferer,
        streamUserAgent: inlineUa,
      };
      continue;
    }

    if (line.toUpperCase().startsWith('#EXTVLCOPT:')) {
      const opt = line.slice('#EXTVLCOPT:'.length).trim();
      const eqIdx = opt.indexOf('=');
      if (eqIdx !== -1) {
        const key = opt.slice(0, eqIdx).trim().toLowerCase();
        const val = opt.slice(eqIdx + 1).trim();
        if (!pendingMeta) {
          pendingMeta = { name: `Stream ${channels.length + 1}` };
        }
        if (key === 'http-referrer' || key === 'http-referer') {
          const safeRef = sanitizeMediaUrl(val);
          if (safeRef) pendingMeta.streamReferer = safeRef;
        } else if (key === 'http-user-agent') {
          const safeUa = sanitizeHeaderValue(val);
          if (safeUa) pendingMeta.streamUserAgent = safeUa;
        }
      }
      continue;
    }

    if (line.startsWith('#')) {
      continue;
    }

    const safeStreamUrl = sanitizeMediaUrl(line);
    if (!safeStreamUrl) {
      pendingMeta = null;
      continue;
    }

    const name = pendingMeta?.name || `Stream ${channels.length + 1}`;
    const groupTitle = pendingMeta?.groupTitle;
    const category = normalizeImportedCategory(groupTitle);
    const countryCode = extractCountryCode(
      pendingMeta?.tvgId,
      pendingMeta?.tvgCountry,
    );
    const countryName = resolveCountryName(countryCode);
    const language = resolveChannelLanguage({
      language: pendingMeta?.tvgLanguage,
      name,
      tvgId: pendingMeta?.tvgId,
      network: groupTitle,
      countryCode,
    });

    channels.push({
      id: makeStableChannelId(playlistId, channels.length + 1, name),
      name,
      category,
      language,
      sourceType: 'Live HLS',
      groupTitle: groupTitle || 'Imported M3U',
      network: groupTitle || 'Custom Playlist',
      streamUrl: safeStreamUrl,
      streamReferer: pendingMeta?.streamReferer,
      streamUserAgent: pendingMeta?.streamUserAgent,
      logoUrl: pendingMeta?.logoUrl,
      playlistId,
      tvgId: pendingMeta?.tvgId,
      countryCode,
      countryName,
    });

    pendingMeta = null;
  }

  return channels;
}

/**
 * Transforms Xtream Codes API responses (`get_live_streams` + `get_live_categories`)
 * into unified in-memory Third Tail Channel objects pointing directly to `${serverUrl}/live/${u}/${p}/${stream_id}.m3u8`.
 */
export function transformXtreamStreams(params: {
  serverUrl: string;
  username: string;
  password: string;
  streams: XtreamRawStream[];
  categories?: XtreamRawCategory[];
  playlistId?: string;
  maxChannels?: number;
}): Channel[] {
  const {
    serverUrl,
    username,
    password,
    streams,
    categories = [],
    playlistId = 'xtream',
    maxChannels = 250,
  } = params;

  const baseUrl = serverUrl.trim().replace(/\/+$/, '');
  const safeBase = sanitizeMediaUrl(baseUrl);
  if (!safeBase) return [];

  const categoryMap = new Map<string, string>();
  for (const cat of categories) {
    if (cat && cat.category_id !== undefined && cat.category_name) {
      categoryMap.set(String(cat.category_id), String(cat.category_name).trim());
    }
  }

  const encodedUser = encodeURIComponent(username.trim());
  const encodedPass = encodeURIComponent(password.trim());

  const results: Channel[] = [];
  for (let i = 0; i < streams.length && results.length < maxChannels; i++) {
    const item = streams[i];
    if (!item || item.stream_id === undefined || !item.name) continue;

    const rawStreamId = String(item.stream_id).trim();
    const streamId = encodeURIComponent(rawStreamId);
    const streamUrl = `${safeBase.replace(/\/+$/, '')}/live/${encodedUser}/${encodedPass}/${streamId}.m3u8`;
    const groupTitle =
      item.category_id !== undefined
        ? categoryMap.get(String(item.category_id)) || 'Xtream Live'
        : 'Xtream Live';

    results.push({
      id: makeStableChannelId(playlistId, results.length + 1, item.name),
      name: String(item.name).trim(),
      category: normalizeImportedCategory(groupTitle),
      sourceType: 'Live HLS',
      groupTitle,
      network: groupTitle,
      streamUrl,
      logoUrl: sanitizeMediaUrl(item.stream_icon),
      playlistId,
      ephemeralSource: 'xtream',
      xtreamStreamId: rawStreamId,
      countryName: 'Unknown Region',
    });
  }

  return results;
}
