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
 * Formats a start–end timestamp range cleanly in local 24h/12h short format (e.g. "14:00 – 15:00").
 */
export function formatEpgTimeRange(start: number, end: number): string {
  try {
    const fmt = new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    return `${fmt.format(new Date(start))} – ${fmt.format(new Date(end))}`;
  } catch {
    return '';
  }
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
