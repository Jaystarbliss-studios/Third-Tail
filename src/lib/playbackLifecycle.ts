import type {
  FailureResource,
  FailureStage,
  PlayerSourceMode,
  StreamFailureDiagnostic,
} from '../types/channel';
import { buildStreamFailureDiagnostic } from './playerDiagnostics';

export const INITIAL_LOAD_TIMEOUT_MS = 12_000;
export const POST_START_STALL_TIMEOUT_MS = 10_000;
export const MAX_PRE_START_NETWORK_RETRIES = 1;
export const MAX_FATAL_MEDIA_RECOVERIES = 1;
export const MAX_POST_START_STALL_RECOVERIES = 2;

export interface PlaybackAttemptContext {
  attemptId: number;
  channelId: string;
  channelName: string;
  streamUrl: string;
  sourceMode: PlayerSourceMode;
  proxyBaseUrl: string | null;
  hasFallback: boolean;
}

export interface PlaybackAttemptState {
  attemptId: number;
  manifestParsed: boolean;
  started: boolean;
  terminal: boolean;
  cancelled: boolean;
  preStartNetworkRetries: number;
  mediaRecoveryAttempts: number;
  postStartStallRecoveries: number;
}

export type PlaybackDecision =
  | { action: 'ignore' }
  | { action: 'manifest-parsed' }
  | { action: 'playback-started' }
  | { action: 'recover-network'; retryCount: number; message: string }
  | { action: 'recover-media'; retryCount: number; message: string }
  | { action: 'recover-stall'; retryCount: number; message: string }
  | {
      action: 'escalate-to-proxy';
      diagnostic: StreamFailureDiagnostic;
      transitionReason: string;
    }
  | {
      action: 'fail';
      diagnostic: StreamFailureDiagnostic;
    };

export function createPlaybackAttemptState(
  attemptId: number,
): PlaybackAttemptState {
  return {
    attemptId,
    manifestParsed: false,
    started: false,
    terminal: false,
    cancelled: false,
    preStartNetworkRetries: 0,
    mediaRecoveryAttempts: 0,
    postStartStallRecoveries: 0,
  };
}

export function getCurrentFailureStage(
  state: PlaybackAttemptState,
): FailureStage {
  if (state.started) return 'post-start-playback';
  if (state.manifestParsed) return 'manifest-parsed-awaiting-media';
  return 'initial-load';
}

/**
 * Hls.Events.MANIFEST_PARSED handler:
 * Records manifest metadata only — NEVER marks playback as started or clears the startup watchdog.
 */
export function onManifestParsed(
  state: PlaybackAttemptState,
  activeAttemptId: number,
): PlaybackDecision {
  if (state.cancelled || state.terminal || state.attemptId !== activeAttemptId) {
    return { action: 'ignore' };
  }
  state.manifestParsed = true;
  return { action: 'manifest-parsed' };
}

/**
 * Genuine HTMLVideoElement `canplay` / `playing` handler:
 * Marks playback as genuinely started and resets stall recovery counters.
 */
export function onVideoPlayable(
  state: PlaybackAttemptState,
  activeAttemptId: number,
): PlaybackDecision {
  if (state.cancelled || state.terminal || state.attemptId !== activeAttemptId) {
    return { action: 'ignore' };
  }
  state.started = true;
  state.postStartStallRecoveries = 0;
  return { action: 'playback-started' };
}

export function cancelPlaybackAttempt(state: PlaybackAttemptState): void {
  state.cancelled = true;
  state.terminal = true;
}

/**
 * Determines whether a direct HLS failure should seamlessly escalate once to the active CORS relay.
 * - Always escalates on CORS (`code === 0`), mixed-content, or network-timeout/network-error.
 * - Also escalates once on direct HTTP 403 (many broadcasters reject browser Origin/Referer headers
 *   on direct XHR while serving fine through a clean server/Worker relay); if the relay also receives 403,
 *   the attempt fails cleanly with the real HTTP 403 diagnostic.
 * - Never escalates media decode errors or 404/410/504 offline responses.
 */
function shouldEscalateDirectFailureToRelay(
  ctx: PlaybackAttemptContext,
  diagnostic: StreamFailureDiagnostic,
): boolean {
  if (ctx.sourceMode !== 'direct' || !ctx.proxyBaseUrl) {
    return false;
  }
  if (
    diagnostic.category === 'cors' ||
    diagnostic.category === 'mixed-content' ||
    diagnostic.category === 'network-timeout' ||
    diagnostic.category === 'network-error'
  ) {
    return true;
  }
  if (
    diagnostic.category === 'access-restricted' &&
    diagnostic.httpStatus === 403
  ) {
    return true;
  }
  return false;
}

function resolveTerminalOrRelay(
  state: PlaybackAttemptState,
  ctx: PlaybackAttemptContext,
  diagnostic: StreamFailureDiagnostic,
): PlaybackDecision {
  state.terminal = true;

  if (shouldEscalateDirectFailureToRelay(ctx, diagnostic)) {
    const reason =
      diagnostic.category === 'cors'
        ? 'Direct HLS blocked by CORS — switching to CORS relay'
        : diagnostic.category === 'mixed-content'
          ? 'HTTP stream on HTTPS page — switching to CORS relay'
          : diagnostic.httpStatus === 403
            ? 'Direct stream denied browser origin (HTTP 403) — retrying via CORS relay'
            : 'Direct stream unreachable — retrying via CORS relay';
    return {
      action: 'escalate-to-proxy',
      diagnostic,
      transitionReason: reason,
    };
  }

  return {
    action: 'fail',
    diagnostic,
  };
}

export interface HlsErrorEventInput {
  fatal: boolean;
  type: 'networkError' | 'mediaError' | 'otherError';
  details: string;
  responseCode?: number;
  resource?: FailureResource;
}

export function onHlsError(
  state: PlaybackAttemptState,
  activeAttemptId: number,
  ctx: PlaybackAttemptContext,
  error: HlsErrorEventInput,
): PlaybackDecision {
  if (state.cancelled || state.terminal || state.attemptId !== activeAttemptId) {
    return { action: 'ignore' };
  }

  const failureStage = getCurrentFailureStage(state);

  // Immediately escalate CORS (status 0) in direct mode without wasting redundant retries
  if (
    error.type === 'networkError' &&
    error.responseCode === 0 &&
    ctx.sourceMode === 'direct' &&
    Boolean(ctx.proxyBaseUrl)
  ) {
    const diagnostic = buildStreamFailureDiagnostic({
      channelId: ctx.channelId,
      channelName: ctx.channelName,
      playerMode: ctx.sourceMode,
      failureStage,
      hlsErrorType: error.type,
      hlsErrorDetail: error.details,
      httpStatus: 0,
      resource: error.resource,
      errorTypeHint: 'networkError',
    });
    return resolveTerminalOrRelay(state, ctx, diagnostic);
  }

  // Non-fatal network error: short-circuit hard HTTP errors; allow 1 retry on transient blips
  if (!error.fatal && error.type === 'networkError') {
    if (
      typeof error.responseCode === 'number' &&
      (error.responseCode === 403 ||
        error.responseCode === 451 ||
        error.responseCode === 404 ||
        error.responseCode === 410 ||
        error.responseCode >= 500)
    ) {
      const diagnostic = buildStreamFailureDiagnostic({
        channelId: ctx.channelId,
        channelName: ctx.channelName,
        playerMode: ctx.sourceMode,
        failureStage,
        hlsErrorType: error.type,
        hlsErrorDetail: error.details,
        httpStatus: error.responseCode,
        resource: error.resource,
        errorTypeHint: 'networkError',
      });
      return resolveTerminalOrRelay(state, ctx, diagnostic);
    }

    if (!state.started) {
      if (state.preStartNetworkRetries < MAX_PRE_START_NETWORK_RETRIES) {
        state.preStartNetworkRetries += 1;
        return {
          action: 'recover-network',
          retryCount: state.preStartNetworkRetries,
          message: 'Retrying live stream connection...',
        };
      }
      const diagnostic = buildStreamFailureDiagnostic({
        channelId: ctx.channelId,
        channelName: ctx.channelName,
        playerMode: ctx.sourceMode,
        failureStage,
        hlsErrorType: error.type,
        hlsErrorDetail: error.details,
        httpStatus: error.responseCode,
        resource: error.resource,
        errorTypeHint: 'networkError',
      });
      return resolveTerminalOrRelay(state, ctx, diagnostic);
    }

    if (state.postStartStallRecoveries < MAX_POST_START_STALL_RECOVERIES) {
      state.postStartStallRecoveries += 1;
      return {
        action: 'recover-network',
        retryCount: state.postStartStallRecoveries,
        message: 'Live stream interrupted — reconnecting...',
      };
    }

    const diagnostic = buildStreamFailureDiagnostic({
      channelId: ctx.channelId,
      channelName: ctx.channelName,
      playerMode: ctx.sourceMode,
      failureStage,
      hlsErrorType: error.type,
      hlsErrorDetail: error.details,
      httpStatus: error.responseCode,
      resource: error.resource,
      errorTypeHint: 'networkError',
    });
    return resolveTerminalOrRelay(state, ctx, diagnostic);
  }

  if (!error.fatal) {
    return { action: 'ignore' };
  }

  // Fatal media error: bounded recoverMediaError() once before failing
  if (error.type === 'mediaError') {
    if (state.mediaRecoveryAttempts < MAX_FATAL_MEDIA_RECOVERIES) {
      state.mediaRecoveryAttempts += 1;
      return {
        action: 'recover-media',
        retryCount: state.mediaRecoveryAttempts,
        message: 'Recovering media decoder...',
      };
    }
    const diagnostic = buildStreamFailureDiagnostic({
      channelId: ctx.channelId,
      channelName: ctx.channelName,
      playerMode: ctx.sourceMode,
      failureStage,
      hlsErrorType: error.type,
      hlsErrorDetail: error.details,
      httpStatus: error.responseCode,
      resource: error.resource ?? 'media',
      errorTypeHint: 'mediaError',
    });
    return resolveTerminalOrRelay(state, ctx, diagnostic);
  }

  const diagnostic = buildStreamFailureDiagnostic({
    channelId: ctx.channelId,
    channelName: ctx.channelName,
    playerMode: ctx.sourceMode,
    failureStage,
    hlsErrorType: error.type,
    hlsErrorDetail: error.details,
    httpStatus: error.responseCode,
    resource: error.resource,
    errorTypeHint: error.type,
  });
  return resolveTerminalOrRelay(state, ctx, diagnostic);
}

export function onInitialLoadTimeout(
  state: PlaybackAttemptState,
  activeAttemptId: number,
  ctx: PlaybackAttemptContext,
): PlaybackDecision {
  if (
    state.cancelled ||
    state.terminal ||
    state.started ||
    state.attemptId !== activeAttemptId
  ) {
    return { action: 'ignore' };
  }
  const failureStage = getCurrentFailureStage(state);
  const diagnostic = buildStreamFailureDiagnostic({
    channelId: ctx.channelId,
    channelName: ctx.channelName,
    playerMode: ctx.sourceMode,
    failureStage,
    hlsErrorType: 'timeout',
    hlsErrorDetail: state.manifestParsed
      ? 'initialMediaSegmentTimeout'
      : 'initialConnectionTimeout',
    resource: state.manifestParsed ? 'segment' : 'manifest',
    errorTypeHint: 'timeout',
  });
  return resolveTerminalOrRelay(state, ctx, diagnostic);
}

export function onPostStartStallTimeout(
  state: PlaybackAttemptState,
  activeAttemptId: number,
  ctx: PlaybackAttemptContext,
): PlaybackDecision {
  if (
    state.cancelled ||
    state.terminal ||
    !state.started ||
    state.attemptId !== activeAttemptId
  ) {
    return { action: 'ignore' };
  }
  if (state.postStartStallRecoveries < MAX_POST_START_STALL_RECOVERIES) {
    state.postStartStallRecoveries += 1;
    return {
      action: 'recover-stall',
      retryCount: state.postStartStallRecoveries,
      message: `Stream stalled — recovery attempt ${state.postStartStallRecoveries} of ${MAX_POST_START_STALL_RECOVERIES}...`,
    };
  }
  const diagnostic = buildStreamFailureDiagnostic({
    channelId: ctx.channelId,
    channelName: ctx.channelName,
    playerMode: ctx.sourceMode,
    failureStage: 'post-start-playback',
    hlsErrorType: 'stallTimeout',
    hlsErrorDetail: 'postStartBufferingExhausted',
    resource: 'segment',
    errorTypeHint: 'timeout',
  });
  return resolveTerminalOrRelay(state, ctx, diagnostic);
}

export function onNativeVideoError(
  state: PlaybackAttemptState,
  activeAttemptId: number,
  ctx: PlaybackAttemptContext,
  mediaErrorCode?: number,
): PlaybackDecision {
  if (state.cancelled || state.terminal || state.attemptId !== activeAttemptId) {
    return { action: 'ignore' };
  }
  const failureStage = getCurrentFailureStage(state);
  const isMediaDecode = mediaErrorCode === 3 || mediaErrorCode === 4;
  const detailMap: Record<number, string> = {
    1: 'MEDIA_ERR_ABORTED',
    2: 'MEDIA_ERR_NETWORK',
    3: 'MEDIA_ERR_DECODE',
    4: 'MEDIA_ERR_SRC_NOT_SUPPORTED',
  };
  const hlsErrorDetail =
    (mediaErrorCode && detailMap[mediaErrorCode]) || 'NATIVE_VIDEO_ERROR';

  const diagnostic = buildStreamFailureDiagnostic({
    channelId: ctx.channelId,
    channelName: ctx.channelName,
    playerMode: ctx.sourceMode,
    failureStage,
    hlsErrorType: isMediaDecode ? 'mediaError' : 'networkError',
    hlsErrorDetail,
    resource: isMediaDecode ? 'media' : 'unknown',
    errorTypeHint: isMediaDecode ? 'mediaError' : 'networkError',
  });
  return resolveTerminalOrRelay(state, ctx, diagnostic);
}
