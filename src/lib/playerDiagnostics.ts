import type { ChannelSourceLabel, FallbackSource } from '../types/channel';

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
  mode: 'direct' | 'proxied' | 'fallback',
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

export interface HlsDiagnosticInput {
  errorType?: 'networkError' | 'mediaError' | 'otherError' | 'timeout' | 'unsupported';
  details?: string;
  responseCode?: number;
}

/**
 * Maps hls.js / native video failure details into concise, human-readable stream diagnostics.
 */
export function classifyHlsDiagnostic(input: HlsDiagnosticInput): string {
  const details = (input.details ?? '').toLowerCase();
  const code = input.responseCode;

  if (input.errorType === 'timeout' || details.includes('timeout')) {
    return 'Connection timed out';
  }

  if (input.errorType === 'unsupported') {
    return 'Unsupported video codec';
  }

  if (
    input.errorType === 'mediaError' ||
    details.includes('codec') ||
    details.includes('incompat') ||
    details.includes('parsing')
  ) {
    return 'Unsupported video codec';
  }

  if (typeof code === 'number' && code >= 400) {
    if (code === 403 || code === 451) {
      return 'Stream geo-restricted or access denied';
    }
    return 'Stream offline or expired';
  }

  if (code === 0 || details.includes('manifestloaderror') || details.includes('cors')) {
    return 'Blocked by stream CORS policy';
  }

  if (input.errorType === 'networkError') {
    return 'Stream offline or expired';
  }

  return 'Stream unavailable';
}
