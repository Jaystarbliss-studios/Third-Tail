import { XMLParser } from 'fast-xml-parser';
import type { Channel, EpgEntry, EpgProgramMap } from '../types/channel';

/**
 * Parses an XMLTV timestamp such as "20261213140000 +0000", "20261213140000 -0500",
 * or "20261213140000" into Unix epoch milliseconds. Returns null if malformed.
 */
export function parseXmltvTimestamp(raw?: string | number | null): number | null {
  if (raw === undefined || raw === null) return null;
  const text = String(raw).trim();
  if (!text) return null;

  // Standard XMLTV format: YYYYMMDDHHMMSS [+/-HHMM]
  const match = text.match(
    /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\s*([+-])(\d{2})(\d{2}))?$/,
  );
  if (match) {
    const [, y, m, d, hh, mm, ss, sign, tzH, tzM] = match;
    const utcMs = Date.UTC(
      Number(y),
      Number(m) - 1,
      Number(d),
      Number(hh),
      Number(mm),
      Number(ss),
    );
    if (!Number.isFinite(utcMs)) return null;
    if (sign && tzH && tzM) {
      const offsetMinutes = Number(tzH) * 60 + Number(tzM);
      const deltaMs = offsetMinutes * 60_000;
      // If timezone is +0200, local time is UTC+2 so UTC = local - 2h
      return sign === '+' ? utcMs - deltaMs : utcMs + deltaMs;
    }
    return utcMs;
  }

  // Fallback for ISO-8601 dates
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function extractXmlText(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || undefined;
  }
  if (typeof value === 'number') {
    return String(value);
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const extracted = extractXmlText(item);
      if (extracted) return extracted;
    }
    return undefined;
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (typeof record['#text'] === 'string') {
      const trimmed = record['#text'].trim();
      if (trimmed) return trimmed;
    }
  }
  return undefined;
}

/**
 * Parses an XMLTV XML document and extracts ONLY the currently airing (`now`)
 * and immediate upcoming (`next`) program per channel (`tvg-id`).
 * Disables XML entity expansion to guard against XXE / entity-expansion bombs.
 */
export function parseXmltvNowAndNext(
  xmlText: string,
  nowMs: number = Date.now(),
): EpgProgramMap {
  if (!xmlText || typeof xmlText !== 'string' || !xmlText.includes('<programme')) {
    return {};
  }

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    parseTagValue: false,
    trimValues: true,
    processEntities: false,
  });

  let doc: Record<string, unknown>;
  try {
    doc = parser.parse(xmlText) as Record<string, unknown>;
  } catch {
    return {};
  }

  const tvNode = doc?.tv as Record<string, unknown> | undefined;
  const rawProgrammes = tvNode?.programme;
  if (!rawProgrammes) return {};

  const list = Array.isArray(rawProgrammes) ? rawProgrammes : [rawProgrammes];
  const result: EpgProgramMap = {};

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const prog = item as Record<string, unknown>;
    const channelId =
      typeof prog['@_channel'] === 'string' ? prog['@_channel'].trim() : '';
    if (!channelId) continue;

    const start = parseXmltvTimestamp(prog['@_start'] as string | undefined);
    const end = parseXmltvTimestamp(prog['@_stop'] as string | undefined);
    if (start === null || end === null || end <= start) continue;

    // Skip programs that already ended
    if (end <= nowMs) continue;

    const title = extractXmlText(prog.title);
    if (!title) continue;

    const description = extractXmlText(prog.desc);
    const existing: EpgEntry = result[channelId] ?? {};

    if (start <= nowMs && nowMs < end) {
      // Currently airing
      if (!existing.now || start > existing.now.start) {
        existing.now = {
          title: title.slice(0, 140),
          ...(description ? { description: description.slice(0, 220) } : {}),
          start,
          end,
        };
      }
      result[channelId] = existing;
    } else if (start > nowMs) {
      // Earliest upcoming program
      if (!existing.next || start < existing.next.start) {
        existing.next = {
          title: title.slice(0, 140),
          start,
          end,
        };
      }
      result[channelId] = existing;
    }
  }

  return result;
}

/**
 * Looks up an EPG entry for a channel by exact or case-insensitive `tvgId` match.
 */
export function lookupEpgForChannel(
  programs: EpgProgramMap,
  channel: Pick<Channel, 'tvgId'>,
): EpgEntry | undefined {
  const tvgId = channel.tvgId?.trim();
  if (!tvgId) return undefined;
  if (programs[tvgId]) return programs[tvgId];

  const lower = tvgId.toLowerCase();
  for (const [key, entry] of Object.entries(programs)) {
    if (key.toLowerCase() === lower) {
      return entry;
    }
  }
  return undefined;
}

/**
 * Formats a single start timestamp cleanly in local 24h HH:MM format (e.g. "14:30").
 */
export function formatEpgStartTime(timestampMs: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(timestampMs));
  } catch {
    return '';
  }
}

/**
 * Formats a start–end timestamp range cleanly in local 24h short format (e.g. "14:00 – 15:00").
 */
export function formatEpgTimeRange(start: number, end: number): string {
  const s = formatEpgStartTime(start);
  const e = formatEpgStartTime(end);
  return s && e ? `${s} – ${e}` : '';
}

/**
 * Computes percentage progress [0..100] through the currently airing program.
 */
export function getEpgProgressPercent(
  start: number,
  end: number,
  nowMs: number = Date.now(),
): number {
  if (end <= start) return 0;
  const ratio = (nowMs - start) / (end - start);
  return Math.max(0, Math.min(100, Math.round(ratio * 100)));
}

/**
 * Safely Base64-decodes UTF-8 strings returned by Xtream Codes `get_short_epg`.
 * Falls back cleanly to trimmed plain text if a provider sends unencoded titles.
 */
export function safeDecodeBase64Utf8(raw?: string | null): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  const normalized = trimmed.replace(/-/g, '+').replace(/_/g, '/');
  const isBase64Shape =
    normalized.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(normalized);

  if (!isBase64Shape) {
    return trimmed;
  }

  try {
    let bytes: Uint8Array;
    if (typeof Buffer !== 'undefined') {
      bytes = Uint8Array.from(Buffer.from(normalized, 'base64'));
    } else if (typeof atob === 'function') {
      const binary = atob(normalized);
      bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
    } else {
      return trimmed;
    }

    const decoded = new TextDecoder('utf-8', { fatal: true })
      .decode(bytes)
      .trim();
    if (!decoded) return undefined;
    // Reject binary garbage containing control characters
    if (/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(decoded)) {
      return trimmed;
    }
    return decoded;
  } catch {
    return trimmed;
  }
}

interface XtreamRawEpgItem {
  title?: string;
  description?: string;
  start?: string;
  end?: string;
  start_timestamp?: string | number;
  stop_timestamp?: string | number;
}

function parseXtreamTimestampMs(
  epochSeconds?: string | number,
  dateStr?: string,
): number | null {
  if (epochSeconds !== undefined && epochSeconds !== null && epochSeconds !== '') {
    const num = Number(epochSeconds);
    if (Number.isFinite(num) && num > 0) {
      // Handle seconds vs milliseconds cleanly
      return num > 1_000_000_000_000 ? num : num * 1000;
    }
  }
  if (dateStr) {
    const trimmed = dateStr.trim();
    // Xtream format often looks like "2026-12-13 14:00:00"
    const normalized = trimmed.includes('T')
      ? trimmed
      : trimmed.replace(' ', 'T') + (/[zZ]|[+-]\d{2}:?\d{2}$/.test(trimmed) ? '' : 'Z');
    const parsed = Date.parse(normalized);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/**
 * Parses an Xtream Codes `get_short_epg` JSON payload into Third Tail's unified
 * `EpgEntry` (`now` + `next`) with safe Base64 UTF-8 decoding.
 */
export function parseXtreamShortEpg(
  rawPayload: unknown,
  nowMs: number = Date.now(),
): EpgEntry {
  if (!rawPayload || typeof rawPayload !== 'object') {
    return {};
  }

  const listings = (rawPayload as { epg_listings?: unknown }).epg_listings;
  if (!Array.isArray(listings) || listings.length === 0) {
    return {};
  }

  const parsedItems: Array<{
    title: string;
    description?: string;
    start: number;
    end: number;
  }> = [];

  for (const rawItem of listings) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const item = rawItem as XtreamRawEpgItem;
    const start = parseXtreamTimestampMs(item.start_timestamp, item.start);
    const end = parseXtreamTimestampMs(item.stop_timestamp, item.end);
    if (start === null || end === null || end <= start) continue;

    const title = safeDecodeBase64Utf8(item.title);
    if (!title) continue;

    const description = safeDecodeBase64Utf8(item.description);
    parsedItems.push({
      title: title.slice(0, 140),
      ...(description ? { description: description.slice(0, 220) } : {}),
      start,
      end,
    });
  }

  parsedItems.sort((a, b) => a.start - b.start);

  const entry: EpgEntry = {};
  for (const prog of parsedItems) {
    if (prog.end <= nowMs) continue;
    if (prog.start <= nowMs && nowMs < prog.end) {
      if (!entry.now) entry.now = prog;
    } else if (prog.start > nowMs) {
      if (!entry.next) {
        entry.next = {
          title: prog.title,
          start: prog.start,
          end: prog.end,
        };
      }
    }
  }

  return entry;
}
