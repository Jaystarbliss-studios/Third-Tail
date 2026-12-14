import type {
  ChannelSourceLabel,
  FailureCategory,
  FailureResource,
  FailureStage,
  FallbackSource,
  PlayerSourceMode,
  ProxyRelayKind,
  StreamFailureDiagnostic,
} from '../types/channel';

/**
 * Builds the exact embed URL for a typed FallbackSource.
 * Returns null for `youtube-channel-link` so callers render an external link state instead of an iframe.
 */
export function getYouTubeEmbedUrl(fallback: FallbackSource): string | null {
  switch (fallback.type) {
    case 'youtube-video': {
      const id = encodeURIComponent(fallback.videoId.trim());
      return `https://www.youtube.com/embed/${id}?autoplay=1&mute=1&rel=0&cc_load_policy=1&cc_lang_pref=en`;
    }
    case 'youtube-playlist': {
      const listId = encodeURIComponent(fallback.playlistId.trim());
      return `https://www.youtube.com/embed?listType=playlist&list=${listId}&autoplay=1&mute=1&rel=0&cc_load_policy=1&cc_lang_pref=en`;
    }
    case 'youtube-channel-link':
      return null;
  }
}

/**
 * Returns the honest UI source label for the active 3-stage playback mode.
 */
export function getActiveSourceLabel(
  mode: PlayerSourceMode,
  fallback?: FallbackSource,
): ChannelSourceLabel {
  if (mode === 'direct') {
    return 'Live HLS';
  }
  if (mode === 'proxied') {
    return 'Proxied HLS';
  }
  if (!fallback) {
    return 'Live HLS';
  }
  switch (fallback.type) {
    case 'youtube-video':
      return 'Official YouTube';
    case 'youtube-playlist':
      return 'YouTube Playlist';
    case 'youtube-channel-link':
      return 'Official Channel';
  }
}

/**
 * Returns an accurate connection-path description for the active playback mode.
 */
export function getPlayerModeDescription(
  mode: PlayerSourceMode,
  relayKind: ProxyRelayKind = 'none',
  fallback?: FallbackSource,
): string {
  if (mode === 'direct') {
    return 'Direct HLS — browser-to-provider connection.';
  }
  if (mode === 'proxied') {
    if (relayKind === 'cloudflare-worker') {
      return 'Proxied HLS — browser-to-Cloudflare-to-provider CORS relay.';
    }
    return 'Proxied HLS — built-in same-origin CORS relay active.';
  }
  if (fallback?.type === 'youtube-channel-link') {
    return 'Official Channel — external broadcaster link.';
  }
  return 'Official YouTube — embedded official content.';
}

/**
 * Redacts embedded credentials, full authenticated URLs, and query tokens
 * so diagnostics never leak private provider secrets.
 */
export function sanitizeDiagnosticText(raw: string): string {
  if (!raw) return '';
  let text = raw.replace(/https?:\/\/[^\s"'<>]+/gi, (match) => {
    try {
      const parsed = new URL(match);
      return `${parsed.protocol}//${parsed.hostname}/[redacted]`;
    } catch {
      return '[redacted-url]';
    }
  });
  text = text.replace(
    /\b(token|auth|api_?key|key|password|pass|sig|signature)=[^\s&;,]+/gi,
    '$1=[redacted]',
  );
  return text.trim();
}

export interface HlsDiagnosticInput {
  errorType?:
    | 'networkError'
    | 'mediaError'
    | 'otherError'
    | 'timeout'
    | 'unsupported'
    | 'mixedContent';
  details?: string;
  responseCode?: number;
  resource?: FailureResource;
}

export function inferFailureResource(
  details?: string,
  explicit?: FailureResource,
): FailureResource {
  if (explicit && explicit !== 'unknown') return explicit;
  const d = (details ?? '').toLowerCase();
  if (
    d.includes('manifest') ||
    d.includes('levelload') ||
    d.includes('levelparsing') ||
    d.includes('audiotrackload') ||
    d.includes('subtitletrackload')
  ) {
    return 'manifest';
  }
  if (d.includes('frag') || d.includes('keyload') || d.includes('segment')) {
    return 'segment';
  }
  if (
    d.includes('buffer') ||
    d.includes('codec') ||
    d.includes('media') ||
    d.includes('mux') ||
    d.includes('remux')
  ) {
    return 'media';
  }
  return 'unknown';
}

export function classifyFailureCategory(
  input: HlsDiagnosticInput,
): FailureCategory {
  const details = (input.details ?? '').toLowerCase();
  const code = input.responseCode;

  if (input.errorType === 'mixedContent') return 'mixed-content';
  if (input.errorType === 'unsupported') return 'unsupported';
  if (input.errorType === 'timeout' || details.includes('timeout')) {
    return 'network-timeout';
  }
  if (
    input.errorType === 'mediaError' ||
    details.includes('codec') ||
    details.includes('incompat') ||
    details.includes('parsing') ||
    details.includes('buffer')
  ) {
    return 'media-decode';
  }
  if (typeof code === 'number' && code >= 400) {
    if (code === 401 || code === 403 || code === 451) {
      return 'access-restricted';
    }
    if (code === 404 || code === 410 || code >= 500) {
      return 'expired-or-offline';
    }
    return 'network-error';
  }
  if (code === 0 || details.includes('cors')) {
    return 'cors';
  }
  if (input.errorType === 'networkError') {
    return 'network-error';
  }
  return 'unknown';
}

export function formatDiagnosticSummary(params: {
  category: FailureCategory;
  resource: FailureResource;
  failureStage: FailureStage;
  httpStatus?: number;
}): string {
  const { category, resource, failureStage, httpStatus } = params;
  const resourceLabel =
    resource === 'manifest'
      ? 'playlist manifest'
      : resource === 'segment'
        ? 'media segment'
        : resource === 'media'
          ? 'media decoder'
          : 'stream';

  switch (category) {
    case 'access-restricted':
      if (httpStatus === 451) {
        return `Broadcaster access restriction (HTTP 451) while loading the ${resourceLabel}.`;
      }
      if (httpStatus === 403) {
        return `Broadcaster denied access (HTTP 403) while loading the ${resourceLabel}. The stream may be region-locked or require a broadcaster token.`;
      }
      return `Access denied${httpStatus ? ` (HTTP ${httpStatus})` : ''} by the upstream broadcaster.`;

    case 'cors':
      return `Cross-origin (CORS) restriction blocked reading the ${resourceLabel} directly in the browser.`;

    case 'mixed-content':
      return 'Mixed-content restriction: HTTP stream requires an HTTPS CORS relay on this page.';

    case 'expired-or-offline':
      return `Upstream broadcaster returned ${httpStatus ? `HTTP ${httpStatus}` : 'an offline response'} while loading the ${resourceLabel}.`;

    case 'network-timeout':
      if (failureStage === 'manifest-parsed-awaiting-media') {
        return 'Playlist loaded, but initial video segments timed out before playback began.';
      }
      if (failureStage === 'post-start-playback') {
        return 'Live stream stalled after playback started and segments stopped arriving.';
      }
      return 'Connection timed out before the stream became playable.';

    case 'media-decode':
      return `Unsupported video codec or media decoding error while processing the ${resourceLabel}.`;

    case 'unsupported':
      return 'This browser does not support HLS playback for this stream.';

    case 'network-error':
      if (failureStage === 'post-start-playback') {
        return `Live playback was interrupted while fetching the ${resourceLabel}.`;
      }
      return `Network error encountered while loading the ${resourceLabel}.`;

    default:
      return 'Stream unavailable due to an unexpected playback error.';
  }
}

/**
 * Concise human-readable classifier for diagnostics & unit tests.
 */
export function classifyHlsDiagnostic(input: HlsDiagnosticInput): string {
  const category = classifyFailureCategory(input);
  switch (category) {
    case 'network-timeout':
      return 'Connection timed out';
    case 'unsupported':
    case 'media-decode':
      return 'Unsupported video codec';
    case 'access-restricted':
      return input.responseCode
        ? `Stream geo-restricted or access denied (HTTP ${input.responseCode})`
        : 'Stream geo-restricted or access denied';
    case 'cors':
      return 'Blocked by stream CORS policy';
    case 'mixed-content':
      return 'Blocked by browser mixed-content policy';
    case 'expired-or-offline':
      return input.responseCode
        ? `Stream offline or expired (HTTP ${input.responseCode})`
        : 'Stream offline or expired';
    case 'network-error':
      return 'Stream offline or expired';
    default:
      return 'Stream unavailable';
  }
}

export function buildStreamFailureDiagnostic(params: {
  channelId: string;
  channelName: string;
  playerMode: PlayerSourceMode;
  failureStage: FailureStage;
  hlsErrorType: string;
  hlsErrorDetail: string;
  httpStatus?: number;
  resource?: FailureResource;
  errorTypeHint?: HlsDiagnosticInput['errorType'];
}): StreamFailureDiagnostic {
  const cleanDetail = sanitizeDiagnosticText(params.hlsErrorDetail || 'unknown');
  const cleanType = sanitizeDiagnosticText(params.hlsErrorType || 'otherError');
  const resource = inferFailureResource(cleanDetail, params.resource);
  const category = classifyFailureCategory({
    errorType: params.errorTypeHint,
    details: cleanDetail,
    responseCode: params.httpStatus,
    resource,
  });
  const summary = formatDiagnosticSummary({
    category,
    resource,
    failureStage: params.failureStage,
    httpStatus: params.httpStatus,
  });

  return {
    channelId: params.channelId,
    channelName: params.channelName,
    playerMode: params.playerMode,
    failureStage: params.failureStage,
    hlsErrorType: cleanType,
    hlsErrorDetail: cleanDetail,
    httpStatus:
      typeof params.httpStatus === 'number' && params.httpStatus > 0
        ? params.httpStatus
        : undefined,
    resource,
    category,
    summary,
    timestamp: new Date().toISOString(),
  };
}
