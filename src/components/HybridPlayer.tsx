import { useEffect, useRef, useState, useCallback } from 'react';
import Hls from 'hls.js';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Star,
  Subtitles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  Channel,
  FailureCategory,
  FailureResource,
  FailureStage,
  PlayerSourceMode,
  ProxyRelayKind,
  StreamFailureDiagnostic,
} from '../types/channel';
import {
  buildStreamFailureDiagnostic,
  getActiveSourceLabel,
  getPlayerModeDescription,
  getYouTubeEmbedUrl,
} from '../lib/playerDiagnostics';
import {
  INITIAL_LOAD_TIMEOUT_MS,
  POST_START_STALL_TIMEOUT_MS,
  cancelPlaybackAttempt,
  createPlaybackAttemptState,
  onHlsError,
  onInitialLoadTimeout,
  onManifestParsed,
  onNativeVideoError,
  onPostStartStallTimeout,
  onVideoPlayable,
  type PlaybackDecision,
} from '../lib/playbackLifecycle';
import {
  buildProxiedHlsUrl,
  shouldPreferProxyFirst,
} from '../lib/proxyConfig';
import { sanitizeMediaUrl } from '../lib/urlSecurity';
import { findEnglishSubtitleTrackIndex } from '../lib/audioResampler';
import { useLiveTranslate } from '../hooks/useLiveTranslate';

const FAILURE_CATEGORY_HEADINGS: Record<FailureCategory, string> = {
  cors: 'Stream blocked by broadcaster CORS policy',
  'mixed-content': 'Mixed-content HTTP stream restriction',
  'access-restricted': 'Broadcaster access or geographic restriction',
  'expired-or-offline': 'Stream offline or upstream server unavailable',
  'network-timeout': 'Stream connection timed out',
  'network-error': 'Network interruption while loading stream',
  'media-decode': 'Media decoding or codec error',
  unsupported: 'HLS playback not supported in this browser',
  unknown: 'Stream unavailable',
};

const FAILURE_STAGE_LABELS: Record<FailureStage, string> = {
  'initial-load': 'Initial load',
  'manifest-parsed-awaiting-media': 'Manifest parsed (awaiting media)',
  'post-start-playback': 'During playback',
};

const FAILURE_RESOURCE_LABELS: Record<FailureResource, string> = {
  manifest: 'Manifest (.m3u8)',
  segment: 'Media segment',
  media: 'Video/Audio decoder',
  unknown: 'Stream resource',
};

interface QualityLevel {
  index: number;
  label: string;
}

interface NativeSubtitleTrack {
  index: number;
  name: string;
  lang?: string;
}

interface HybridPlayerProps {
  channel: Channel;
  proxyBaseUrl: string | null;
  relayKind: ProxyRelayKind;
  isFavorite: boolean;
  hasNextChannel?: boolean;
  shortcutsDisabled?: boolean;
  onToggleFavorite: (channelId: string) => void;
  onNextChannel?: () => void;
}

type PlaybackPhase = 'loading' | 'playing' | 'paused' | 'fallback' | 'error';

export function HybridPlayer({
  channel,
  proxyBaseUrl,
  relayKind,
  isFavorite,
  hasNextChannel = false,
  shortcutsDisabled = false,
  onToggleFavorite,
  onNextChannel,
}: HybridPlayerProps) {
  const hasHls = Boolean(channel.streamUrl);
  const hasFallback = Boolean(channel.fallback);
  const canUseProxy = Boolean(hasHls && proxyBaseUrl);

  const [sourceMode, setSourceMode] = useState<PlayerSourceMode>(() => {
    if (!channel.streamUrl) return 'fallback';
    if (
      proxyBaseUrl &&
      shouldPreferProxyFirst(
        channel.streamUrl,
        undefined,
        Boolean(channel.streamReferer || channel.streamUserAgent),
      )
    ) {
      return 'proxied';
    }
    return 'direct';
  });
  const [phase, setPhase] = useState<PlaybackPhase>(
    hasHls ? 'loading' : 'fallback',
  );
  const [diagnosticMsg, setDiagnosticMsg] = useState<string | null>(null);
  const [failureDiagnostic, setFailureDiagnostic] =
    useState<StreamFailureDiagnostic | null>(null);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(0.85);
  const [levels, setLevels] = useState<QualityLevel[]>([]);
  const [currentLevel, setCurrentLevel] = useState<number>(-1);
  const [qualityMenuOpen, setQualityMenuOpen] = useState(false);
  const [subtitleTracks, setSubtitleTracks] = useState<NativeSubtitleTrack[]>([]);
  const [activeSubtitleTrack, setActiveSubtitleTrack] = useState<number>(-1);
  const [ccMenuOpen, setCcMenuOpen] = useState(false);
  const [browserTipOpen, setBrowserTipOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pipSupported, setPipSupported] = useState(false);
  const [retryToken, setRetryToken] = useState(0);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const loadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attemptIdRef = useRef(0);

  const clearTimers = useCallback(() => {
    if (loadTimerRef.current) {
      clearTimeout(loadTimerRef.current);
      loadTimerRef.current = null;
    }
    if (stallTimerRef.current) {
      clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  }, []);

  const teardownHls = useCallback(() => {
    clearTimers();
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
  }, [clearTimers]);

  // Reset cleanly whenever channel switches
  useEffect(() => {
    attemptIdRef.current += 1;
    teardownHls();
    setLevels([]);
    setCurrentLevel(-1);
    setQualityMenuOpen(false);
    setSubtitleTracks([]);
    setActiveSubtitleTrack(-1);
    setCcMenuOpen(false);
    setDiagnosticMsg(null);
    setFailureDiagnostic(null);
    setIsBuffering(false);

    if (channel.streamUrl) {
      if (
        proxyBaseUrl &&
        shouldPreferProxyFirst(
          channel.streamUrl,
          undefined,
          Boolean(channel.streamReferer || channel.streamUserAgent),
        )
      ) {
        setSourceMode('proxied');
        setPhase('loading');
        setDiagnosticMsg('Routing stream through CORS relay...');
      } else {
        setSourceMode('direct');
        setPhase('loading');
      }
    } else if (channel.fallback) {
      setSourceMode('fallback');
      setPhase('fallback');
    } else {
      setSourceMode('direct');
      setPhase('error');
      setDiagnosticMsg('No playable stream source is configured for this channel.');
    }
  }, [
    channel.id,
    channel.streamUrl,
    channel.streamReferer,
    channel.streamUserAgent,
    channel.fallback,
    proxyBaseUrl,
    teardownHls,
  ]);

  // Check PiP availability
  useEffect(() => {
    setPipSupported(
      typeof document !== 'undefined' &&
        'pictureInPictureEnabled' in document &&
        Boolean(document.pictureInPictureEnabled),
    );
  }, []);

  // Track fullscreen state
  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () =>
      document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const isHlsStage = sourceMode === 'direct' || sourceMode === 'proxied';

  const handleAutoSwitchToProxyForAudio = useCallback(() => {
    if (!proxyBaseUrl || !channel.streamUrl) return;
    setSourceMode('proxied');
    setPhase('loading');
    setFailureDiagnostic(null);
    setDiagnosticMsg(
      'Switched to CORS relay to unlock browser audio capture for live captions.',
    );
    setRetryToken((n) => n + 1);
  }, [proxyBaseUrl, channel.streamUrl]);

  const liveTranslate = useLiveTranslate({
    videoRef,
    channelId: channel.id,
    isHlsStage,
    sourceMode,
    proxyBaseUrl,
    onSwitchToProxy: handleAutoSwitchToProxyForAudio,
  });

  // 3-Stage HLS Lifecycle powered by playbackLifecycle.ts:
  // - MANIFEST_PARSED only populates quality levels (never prematurely settles or clears load watchdog)
  // - Only genuine video `canplay` / `playing` marks playback as started
  // - Direct CORS/mixed-content/network/403 errors escalate cleanly once to active CORS relay
  // - Post-start stalls run bounded startLoad() recovery; fatal media errors run bounded recoverMediaError()
  useEffect(() => {
    if (!isHlsStage || !channel.streamUrl) {
      teardownHls();
      return;
    }

    const video = videoRef.current;
    if (!video) return;

    const activeAttemptId = attemptIdRef.current + 1;
    attemptIdRef.current = activeAttemptId;
    const attemptState = createPlaybackAttemptState(activeAttemptId);
    const attemptContext = {
      attemptId: activeAttemptId,
      channelId: channel.id,
      channelName: channel.name,
      streamUrl: channel.streamUrl,
      sourceMode,
      proxyBaseUrl,
      hasFallback: Boolean(channel.fallback),
    };

    const effectiveUrl =
      sourceMode === 'proxied' && proxyBaseUrl
        ? buildProxiedHlsUrl(
            proxyBaseUrl,
            channel.streamUrl,
            channel.streamReferer,
            channel.streamUserAgent,
          )
        : channel.streamUrl;

    setPhase('loading');
    setIsBuffering(false);
    setFailureDiagnostic(null);
    setLevels([]);
    setCurrentLevel(-1);
    if (sourceMode === 'proxied') {
      setDiagnosticMsg(
        relayKind === 'cloudflare-worker'
          ? 'Connecting via Cloudflare CORS relay...'
          : 'Connecting via built-in CORS relay...',
      );
    }

    const clearStallTimer = () => {
      if (stallTimerRef.current) {
        clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      }
    };

    const applyDecision = (decision: PlaybackDecision) => {
      if (activeAttemptId !== attemptIdRef.current) return;

      switch (decision.action) {
        case 'ignore':
        case 'manifest-parsed':
          return;

        case 'playback-started':
          clearTimers();
          setIsBuffering(false);
          setFailureDiagnostic(null);
          setDiagnosticMsg(
            sourceMode === 'proxied'
              ? relayKind === 'cloudflare-worker'
                ? 'Live stream active via Cloudflare CORS relay.'
                : 'Live stream active via built-in CORS relay.'
              : null,
          );
          return;

        case 'recover-network':
        case 'recover-stall':
          setIsBuffering(true);
          setDiagnosticMsg(decision.message);
          hlsRef.current?.startLoad();
          return;

        case 'recover-media':
          setIsBuffering(true);
          setDiagnosticMsg(decision.message);
          hlsRef.current?.recoverMediaError();
          return;

        case 'escalate-to-proxy':
          setIsBuffering(false);
          teardownHls();
          setSourceMode('proxied');
          setPhase('loading');
          setFailureDiagnostic(null);
          setDiagnosticMsg(decision.transitionReason);
          return;

        case 'fail':
          setIsBuffering(false);
          teardownHls();
          if (channel.fallback) {
            setSourceMode('fallback');
            setPhase('fallback');
            setFailureDiagnostic(decision.diagnostic);
            const targetLabel =
              channel.fallback.type === 'youtube-channel-link'
                ? 'official channel link'
                : 'YouTube fallback';
            setDiagnosticMsg(`${decision.diagnostic.summary} Switched to ${targetLabel}.`);
          } else {
            setPhase('error');
            setFailureDiagnostic(decision.diagnostic);
            setDiagnosticMsg(decision.diagnostic.summary);
          }
          return;
      }
    };

    // Initial startup watchdog: remains armed through MANIFEST_PARSED until genuine canplay/playing
    clearTimers();
    loadTimerRef.current = setTimeout(() => {
      applyDecision(
        onInitialLoadTimeout(attemptState, attemptIdRef.current, attemptContext),
      );
    }, INITIAL_LOAD_TIMEOUT_MS);

    const handleCanPlay = () => {
      const decision = onVideoPlayable(attemptState, attemptIdRef.current);
      if (decision.action !== 'playback-started') return;
      applyDecision(decision);
      video
        .play()
        .then(() => {
          if (activeAttemptId === attemptIdRef.current && !attemptState.cancelled) {
            setPhase('playing');
          }
        })
        .catch(() => {
          video.muted = true;
          setIsMuted(true);
          video
            .play()
            .then(() => {
              if (activeAttemptId === attemptIdRef.current && !attemptState.cancelled) {
                setPhase('playing');
              }
            })
            .catch(() => {
              if (activeAttemptId === attemptIdRef.current && !attemptState.cancelled) {
                setPhase('paused');
              }
            });
        });
    };

    const handlePlaying = () => {
      const decision = onVideoPlayable(attemptState, attemptIdRef.current);
      if (decision.action !== 'playback-started') return;
      applyDecision(decision);
      setPhase('playing');
    };

    const handleTimeUpdate = () => {
      if (
        activeAttemptId !== attemptIdRef.current ||
        attemptState.cancelled ||
        !attemptState.started
      ) {
        return;
      }
      if (stallTimerRef.current) {
        clearStallTimer();
        setIsBuffering(false);
      }
    };

    const handlePause = () => {
      if (
        activeAttemptId === attemptIdRef.current &&
        !attemptState.cancelled &&
        attemptState.started
      ) {
        clearStallTimer();
        setPhase('paused');
      }
    };

    const handleWaitingOrStalled = () => {
      if (
        activeAttemptId !== attemptIdRef.current ||
        attemptState.cancelled ||
        attemptState.terminal
      ) {
        return;
      }
      setIsBuffering(true);
      if (attemptState.started && !stallTimerRef.current) {
        stallTimerRef.current = setTimeout(() => {
          stallTimerRef.current = null;
          applyDecision(
            onPostStartStallTimeout(
              attemptState,
              attemptIdRef.current,
              attemptContext,
            ),
          );
        }, POST_START_STALL_TIMEOUT_MS);
      }
    };

    const handleNativeVideoError = () => {
      if (activeAttemptId !== attemptIdRef.current || attemptState.cancelled) {
        return;
      }
      applyDecision(
        onNativeVideoError(
          attemptState,
          attemptIdRef.current,
          attemptContext,
          video.error?.code,
        ),
      );
    };

    video.addEventListener('canplay', handleCanPlay);
    video.addEventListener('playing', handlePlaying);
    video.addEventListener('timeupdate', handleTimeUpdate);
    video.addEventListener('pause', handlePause);
    video.addEventListener('waiting', handleWaitingOrStalled);
    video.addEventListener('stalled', handleWaitingOrStalled);
    video.addEventListener('error', handleNativeVideoError);

    video.volume = volume;
    video.muted = isMuted;

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
        manifestLoadingTimeOut: 10_000,
        manifestLoadingMaxRetry: 0,
        levelLoadingTimeOut: 10_000,
        levelLoadingMaxRetry: 0,
        fragLoadingTimeOut: 12_000,
        fragLoadingMaxRetry: 1,
      });
      hlsRef.current = hls;

      // MANIFEST_PARSED only populates quality metadata — does NOT mark playback started or clear watchdog
      hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
        const decision = onManifestParsed(attemptState, attemptIdRef.current);
        if (decision.action !== 'manifest-parsed') return;
        const parsedLevels: QualityLevel[] = data.levels.map((lvl, idx) => {
          const heightLabel = lvl.height ? `${lvl.height}p` : '';
          const bitrateLabel = lvl.bitrate
            ? `${Math.round(lvl.bitrate / 1000)}k`
            : '';
          const label = heightLabel || bitrateLabel || `Level ${idx + 1}`;
          return { index: idx, label };
        });
        setLevels(parsedLevels);
        setCurrentLevel(-1);
      });

      // Layer 1: Native HLS subtitle tracks — populate CC menu & auto-enable English if available
      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_event, data) => {
        if (activeAttemptId !== attemptIdRef.current || attemptState.cancelled) {
          return;
        }
        const tracks: NativeSubtitleTrack[] = (data.subtitleTracks ?? []).map(
          (track, idx) => ({
            index: idx,
            name: track.name || track.lang || `Track ${idx + 1}`,
            lang: track.lang,
          }),
        );
        setSubtitleTracks(tracks);
        const englishIdx = findEnglishSubtitleTrackIndex(tracks);
        if (englishIdx >= 0) {
          hls.subtitleTrack = englishIdx;
          hls.subtitleDisplay = true;
          setActiveSubtitleTrack(englishIdx);
        } else {
          setActiveSubtitleTrack(hls.subtitleTrack ?? -1);
        }
      });

      hls.on(Hls.Events.SUBTITLE_TRACK_SWITCH, (_event, data) => {
        if (activeAttemptId !== attemptIdRef.current || attemptState.cancelled) {
          return;
        }
        setActiveSubtitleTrack(typeof data.id === 'number' ? data.id : -1);
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (activeAttemptId !== attemptIdRef.current || attemptState.cancelled) {
          return;
        }
        const responseCode =
          typeof data.response?.code === 'number'
            ? data.response.code
            : undefined;
        const mappedType: 'networkError' | 'mediaError' | 'otherError' =
          data.type === Hls.ErrorTypes.NETWORK_ERROR
            ? 'networkError'
            : data.type === Hls.ErrorTypes.MEDIA_ERROR
              ? 'mediaError'
              : 'otherError';
        const resource = data.frag ? 'segment' : undefined;

        applyDecision(
          onHlsError(attemptState, attemptIdRef.current, attemptContext, {
            fatal: Boolean(data.fatal),
            type: mappedType,
            details: String(data.details ?? 'unknown'),
            responseCode,
            resource,
          }),
        );
      });

      hls.loadSource(effectiveUrl);
      hls.attachMedia(video);
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = effectiveUrl;
      video.load();
    } else {
      const unsupportedDiag = buildStreamFailureDiagnostic({
        channelId: channel.id,
        channelName: channel.name,
        playerMode: sourceMode,
        failureStage: 'initial-load',
        hlsErrorType: 'unsupported',
        hlsErrorDetail: 'browserHlsUnsupported',
        errorTypeHint: 'unsupported',
      });
      applyDecision({ action: 'fail', diagnostic: unsupportedDiag });
    }

    return () => {
      cancelPlaybackAttempt(attemptState);
      video.removeEventListener('canplay', handleCanPlay);
      video.removeEventListener('playing', handlePlaying);
      video.removeEventListener('timeupdate', handleTimeUpdate);
      video.removeEventListener('pause', handlePause);
      video.removeEventListener('waiting', handleWaitingOrStalled);
      video.removeEventListener('stalled', handleWaitingOrStalled);
      video.removeEventListener('error', handleNativeVideoError);
      teardownHls();
    };
  }, [
    channel.id,
    channel.name,
    channel.streamUrl,
    channel.streamReferer,
    channel.streamUserAgent,
    channel.fallback,
    isHlsStage,
    sourceMode,
    proxyBaseUrl,
    relayKind,
    retryToken,
    clearTimers,
    teardownHls,
  ]);

  // Sync volume/mute without restarting HLS
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = isMuted;
  }, [volume, isMuted]);

  const handleTogglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || !isHlsStage) return;
    if (video.paused) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, [isHlsStage]);

  const handleToggleMute = useCallback(() => {
    setIsMuted((m) => !m);
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    const container = stageRef.current;
    if (!container) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await container.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen refusal
    }
  }, []);

  // Keyboard shortcuts: Space (Play/Pause), M (Mute/Unmute), F (Fullscreen)
  useEffect(() => {
    if (shortcutsDisabled) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === ' ' && isHlsStage) {
        if (
          target &&
          (target.tagName === 'BUTTON' || target.tagName === 'A') &&
          !stageRef.current?.contains(target)
        ) {
          return;
        }
        e.preventDefault();
        handleTogglePlay();
      } else if (key === 'm' && isHlsStage) {
        e.preventDefault();
        handleToggleMute();
      } else if (key === 'f') {
        e.preventDefault();
        void handleToggleFullscreen();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    shortcutsDisabled,
    isHlsStage,
    handleTogglePlay,
    handleToggleMute,
    handleToggleFullscreen,
  ]);

  const handleManualSourceSwitch = (nextMode: PlayerSourceMode) => {
    if (nextMode === sourceMode) return;
    teardownHls();
    setQualityMenuOpen(false);
    if (nextMode === 'fallback') {
      setSourceMode('fallback');
      setPhase('fallback');
      setDiagnosticMsg(
        channel.fallback?.type === 'youtube-channel-link'
          ? 'Switched to official channel link.'
          : 'Switched manually to YouTube fallback.',
      );
    } else if (nextMode === 'proxied') {
      setSourceMode('proxied');
      setPhase('loading');
      setDiagnosticMsg('Retrying live stream via CORS relay...');
      setRetryToken((n) => n + 1);
    } else {
      setSourceMode('direct');
      setPhase('loading');
      setDiagnosticMsg(null);
      setRetryToken((n) => n + 1);
    }
  };

  const handleSelectLevel = (levelIndex: number) => {
    setCurrentLevel(levelIndex);
    setQualityMenuOpen(false);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = levelIndex;
    }
  };

  const handleSelectSubtitleTrack = (trackIndex: number) => {
    setActiveSubtitleTrack(trackIndex);
    if (hlsRef.current) {
      hlsRef.current.subtitleTrack = trackIndex;
      hlsRef.current.subtitleDisplay = trackIndex >= 0;
    }
  };

  const handleTogglePiP = async () => {
    const video = videoRef.current;
    if (!video || !pipSupported) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      // Ignore browser PiP refusal
    }
  };

  const handleRetryStream = () => {
    if (!channel.streamUrl) return;
    setDiagnosticMsg(null);
    setSourceMode('direct');
    setPhase('loading');
    setRetryToken((n) => n + 1);
  };

  const activeQualityLabel =
    currentLevel === -1
      ? 'Auto'
      : levels.find((l) => l.index === currentLevel)?.label || 'Auto';

  const activeSourceLabel = getActiveSourceLabel(sourceMode, channel.fallback);
  const embedUrl =
    sourceMode === 'fallback' && channel.fallback
      ? getYouTubeEmbedUrl(channel.fallback)
      : null;
  const externalChannelUrl =
    sourceMode === 'fallback' &&
    channel.fallback?.type === 'youtube-channel-link'
      ? sanitizeMediaUrl(channel.fallback.channelUrl)
      : undefined;

  const switcherModes: Array<{ mode: PlayerSourceMode; label: string }> = [];
  if (hasHls) {
    switcherModes.push({ mode: 'direct', label: 'Direct HLS' });
  }
  if (canUseProxy) {
    switcherModes.push({ mode: 'proxied', label: 'Proxied HLS' });
  }
  if (hasFallback) {
    switcherModes.push({
      mode: 'fallback',
      label:
        channel.fallback?.type === 'youtube-channel-link'
          ? 'Official Channel'
          : 'YouTube',
    });
  }

  return (
    <section
      aria-label="Live player theater"
      className="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 sm:pt-7 lg:px-8"
    >
      {/* Unified 16:9 Theater Frame */}
      <div className="mx-auto w-full max-w-[900px]">
        <div
          ref={stageRef}
          tabIndex={0}
          aria-label={`${channel.name} video player. Shortcuts: Space play or pause, M mute, F fullscreen.`}
          data-testid="hybrid-player-stage"
          data-source-mode={sourceMode}
          data-player-phase={phase}
          className="group relative aspect-video w-full overflow-hidden rounded-[2px] border border-purple-900/15 bg-[#151320] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7C69EF]"
        >
          {sourceMode === 'fallback' && embedUrl ? (
            <iframe
              key={`${channel.id}-yt`}
              src={embedUrl}
              title={`${channel.name} — ${activeSourceLabel}`}
              className="h-full w-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          ) : sourceMode === 'fallback' &&
            channel.fallback?.type === 'youtube-channel-link' ? (
            <div
              data-testid="channel-link-fallback"
              className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#1B1829] via-[#221D35] to-[#2C2246] px-6 text-center text-white"
            >
              <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#C4B5FD]">
                Official Channel
              </span>
              <h2 className="font-display mt-2.5 text-xl font-semibold tracking-tight text-white sm:text-2xl">
                {channel.name}
              </h2>
              <p className="mt-2 max-w-md text-xs leading-relaxed text-white/70 sm:text-sm">
                This network publishes programming directly on its official YouTube channel rather than an embeddable live stream.
              </p>
              {externalChannelUrl && (
                <a
                  href={externalChannelUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-6 inline-flex h-10 items-center gap-2 rounded-[2px] border border-white/25 bg-white/10 px-5 text-xs font-medium tracking-wide text-white transition-colors duration-200 hover:border-[#C4B5FD] hover:bg-[#7C69EF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C4B5FD]"
                >
                  <span>
                    {channel.fallback.label || `Open ${channel.name} on YouTube`}
                  </span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                crossOrigin="anonymous"
                playsInline
                className="h-full w-full bg-[#151320] object-contain"
                onClick={handleTogglePlay}
              />

              {/* Layer 2: In-Browser Whisper AI Live Translate Caption Overlay */}
              {phase !== 'error' &&
                (liveTranslate.captionText ||
                  (liveTranslate.enabled &&
                    liveTranslate.status === 'loading-model')) && (
                  <div
                    role="status"
                    aria-live="polite"
                    data-testid="ai-caption-overlay"
                    className="pointer-events-none absolute inset-x-4 bottom-16 z-10 flex justify-center sm:bottom-14"
                  >
                    <div className="max-w-[90%] rounded-[2px] bg-[#1F1D2B]/75 px-4 py-1.5 text-center text-sm leading-snug text-white backdrop-blur-sm">
                      {liveTranslate.captionText ? (
                        <span>{liveTranslate.captionText}</span>
                      ) : (
                        <span className="font-mono text-xs text-[#C4B5FD]">
                          Loading local Whisper-tiny model · {liveTranslate.modelProgress}%
                        </span>
                      )}
                    </div>
                  </div>
                )}

              {/* Loading / Buffering overlay */}
              {(phase === 'loading' || isBuffering) && phase !== 'error' && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-[#151320]/75 px-6 text-center text-white backdrop-blur-xs transition-opacity duration-300">
                  <div className="h-7 w-7 animate-spin rounded-[2px] border border-white/25 border-t-[#C4B5FD]" />
                  <p className="font-display mt-4 text-sm font-medium tracking-wide text-white/95">
                    {sourceMode === 'proxied'
                      ? `Connecting to ${channel.name} via CORS relay`
                      : phase === 'loading'
                        ? `Connecting to ${channel.name}`
                        : 'Buffering live stream'}
                  </p>
                  <p className="mt-1 text-xs text-white/60">
                    {sourceMode === 'proxied'
                      ? relayKind === 'cloudflare-worker'
                        ? 'Stage 2 · Cloudflare Worker CORS relay'
                        : 'Stage 2 · Built-in same-origin CORS relay'
                      : canUseProxy
                        ? 'Stage 1 · Direct HLS (automatic CORS relay armed)'
                        : 'Stage 1 · Direct browser HLS stream'}
                  </p>
                </div>
              )}

              {/* Structured Stream Error State with Credential-Safe Diagnostics */}
              {phase === 'error' && (
                <div
                  data-testid="player-error-overlay"
                  className="absolute inset-0 flex flex-col items-center justify-center overflow-y-auto bg-[#151320]/95 px-5 py-5 text-center text-white"
                >
                  <p className="font-display text-base font-medium text-white">
                    {failureDiagnostic
                      ? FAILURE_CATEGORY_HEADINGS[failureDiagnostic.category]
                      : 'Stream unavailable'}
                  </p>
                  {diagnosticMsg && (
                    <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-white/75">
                      {diagnosticMsg}
                    </p>
                  )}

                  {failureDiagnostic && (
                    <dl
                      data-testid="stream-diagnostic-details"
                      className="mt-4 grid w-full max-w-2xl grid-cols-2 gap-x-5 gap-y-2 border border-white/15 bg-white/[0.04] px-4 py-3 text-left font-mono text-[11px] sm:grid-cols-3"
                    >
                      <div className="min-w-0">
                        <dt className="text-[10px] uppercase tracking-wider text-white/45">
                          Channel
                        </dt>
                        <dd
                          title={failureDiagnostic.channelName}
                          className="truncate text-white/90"
                        >
                          {failureDiagnostic.channelName}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[10px] uppercase tracking-wider text-white/45">
                          Mode
                        </dt>
                        <dd className="text-[#C4B5FD]">
                          {failureDiagnostic.playerMode === 'proxied'
                            ? 'Proxied HLS'
                            : 'Direct HLS'}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[10px] uppercase tracking-wider text-white/45">
                          Stage
                        </dt>
                        <dd className="break-words text-white/85">
                          {FAILURE_STAGE_LABELS[failureDiagnostic.failureStage]}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[10px] uppercase tracking-wider text-white/45">
                          Resource
                        </dt>
                        <dd className="text-white/85">
                          {FAILURE_RESOURCE_LABELS[failureDiagnostic.resource]}
                        </dd>
                      </div>
                      <div className="col-span-2 min-w-0">
                        <dt className="text-[10px] uppercase tracking-wider text-white/45">
                          HLS / HTTP
                        </dt>
                        <dd className="break-words text-white/90">
                          {failureDiagnostic.hlsErrorDetail}
                          {failureDiagnostic.httpStatus
                            ? ` (HTTP ${failureDiagnostic.httpStatus})`
                            : ''}
                        </dd>
                      </div>
                    </dl>
                  )}

                  <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={handleRetryStream}
                      className="inline-flex h-10 items-center gap-2 rounded-[2px] border border-white/25 bg-white/10 px-4 text-xs font-medium tracking-wide text-white transition-colors duration-200 hover:border-[#C4B5FD] hover:bg-[#7C69EF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C4B5FD]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Retry Stream</span>
                    </button>

                    {hasNextChannel && onNextChannel && (
                      <button
                        type="button"
                        onClick={onNextChannel}
                        className="inline-flex h-10 items-center gap-2 rounded-[2px] bg-[#7C69EF] px-4 text-xs font-medium tracking-wide text-white transition-colors duration-200 hover:bg-[#6B8AFD] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C4B5FD]"
                      >
                        <span>Next Channel</span>
                        <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Minimalist HLS Controls Bar */}
              {phase !== 'error' && (
                <div
                  className={`absolute inset-x-0 bottom-0 flex flex-col justify-end bg-gradient-to-t from-[#12101B]/90 via-[#12101B]/45 to-transparent px-4 pb-3.5 pt-10 transition-opacity duration-300 ${
                    ccMenuOpen || qualityMenuOpen
                      ? 'opacity-100'
                      : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 text-white">
                    <div className="flex items-center gap-2 sm:gap-3">
                      <button
                        type="button"
                        onClick={handleTogglePlay}
                        aria-label={
                          phase === 'playing' ? 'Pause stream' : 'Play stream'
                        }
                        className="flex h-9 w-9 items-center justify-center rounded-[2px] border border-white/15 bg-white/10 text-white backdrop-blur-sm transition-colors duration-200 hover:border-white/40 hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-[#C4B5FD]"
                      >
                        {phase === 'playing' ? (
                          <Pause className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Play className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={handleToggleMute}
                        aria-label={isMuted ? 'Unmute stream' : 'Mute stream'}
                        className="flex h-9 w-9 items-center justify-center rounded-[2px] border border-white/15 bg-white/10 text-white backdrop-blur-sm transition-colors duration-200 hover:border-white/40 hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-[#C4B5FD]"
                      >
                        {isMuted || volume === 0 ? (
                          <VolumeX className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Volume2 className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>

                      <label className="hidden items-center gap-2 sm:flex">
                        <span className="sr-only">Volume</span>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={isMuted ? 0 : volume}
                          onChange={(e) => {
                            const next = Number(e.target.value);
                            setVolume(next);
                            if (next > 0 && isMuted) setIsMuted(false);
                          }}
                          aria-label="Volume level"
                          className="h-1 w-20 cursor-pointer accent-[#C4B5FD]"
                        />
                      </label>
                    </div>

                    <div className="flex items-center gap-2">
                      {/* 3-Layer Captions & Live Translation (CC) Menu */}
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => {
                            setCcMenuOpen((open) => !open);
                            setQualityMenuOpen(false);
                          }}
                          aria-expanded={ccMenuOpen}
                          aria-label="Captions and live translation"
                          data-testid="cc-menu-button"
                          className={`inline-flex h-9 items-center gap-1.5 rounded-[2px] border px-2.5 font-mono text-xs backdrop-blur-sm transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-[#C4B5FD] ${
                            liveTranslate.enabled || activeSubtitleTrack >= 0
                              ? 'border-[#C4B5FD]/70 bg-[#7C69EF]/75 text-white'
                              : 'border-white/15 bg-white/10 text-white hover:border-white/40 hover:bg-white/20'
                          }`}
                        >
                          <Subtitles className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>CC</span>
                        </button>

                        {ccMenuOpen && (
                          <div
                            role="menu"
                            data-testid="cc-menu-popover"
                            className="absolute bottom-11 right-0 z-30 max-h-[340px] w-[290px] overflow-y-auto rounded-[2px] border border-white/15 bg-[#151320]/96 p-3 text-left text-white backdrop-blur-md sm:w-[320px]"
                          >
                            {/* Layer 1: Native Broadcaster HLS Captions */}
                            <div>
                              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/55">
                                Stream Captions
                              </p>
                              <div className="mt-1.5 space-y-0.5">
                                <button
                                  type="button"
                                  role="menuitemradio"
                                  aria-checked={activeSubtitleTrack === -1}
                                  onClick={() => handleSelectSubtitleTrack(-1)}
                                  className={`flex w-full items-center justify-between rounded-[2px] px-2.5 py-1.5 text-xs transition-colors ${
                                    activeSubtitleTrack === -1
                                      ? 'bg-[#7C69EF]/35 text-white'
                                      : 'text-white/75 hover:bg-white/10 hover:text-white'
                                  }`}
                                >
                                  <span>Off</span>
                                  {activeSubtitleTrack === -1 && (
                                    <span className="font-mono text-[11px]">·</span>
                                  )}
                                </button>
                                {subtitleTracks.map((track) => (
                                  <button
                                    key={track.index}
                                    type="button"
                                    role="menuitemradio"
                                    aria-checked={activeSubtitleTrack === track.index}
                                    onClick={() =>
                                      handleSelectSubtitleTrack(track.index)
                                    }
                                    className={`flex w-full items-center justify-between rounded-[2px] px-2.5 py-1.5 text-xs transition-colors ${
                                      activeSubtitleTrack === track.index
                                        ? 'bg-[#7C69EF]/35 text-white'
                                        : 'text-white/75 hover:bg-white/10 hover:text-white'
                                    }`}
                                  >
                                    <span className="truncate">{track.name}</span>
                                    <span className="font-mono text-[10px] uppercase text-white/60">
                                      {track.lang || ''}
                                    </span>
                                  </button>
                                ))}
                                {subtitleTracks.length === 0 && (
                                  <p className="px-2.5 py-1 text-[11px] text-white/45">
                                    No native subtitle tracks on this stream
                                  </p>
                                )}
                              </div>
                            </div>

                            {/* Layer 2: Local In-Browser Whisper AI Live Translate (Beta) */}
                            <div className="mt-3 border-t border-white/10 pt-3">
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="flex items-center gap-1.5 text-xs font-medium text-white">
                                    <Sparkles
                                      className="h-3.5 w-3.5 text-[#C4B5FD]"
                                      aria-hidden="true"
                                    />
                                    <span>AI Live Translate (Beta)</span>
                                  </p>
                                  <p className="mt-0.5 text-[11px] text-white/55">
                                    Whisper-tiny · 100% local in browser
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={liveTranslate.enabled}
                                  data-testid="ai-translate-toggle"
                                  onClick={liveTranslate.toggle}
                                  className={`h-7 shrink-0 rounded-[2px] border px-2.5 font-mono text-[11px] font-medium transition-colors ${
                                    liveTranslate.enabled
                                      ? 'border-[#C4B5FD] bg-[#7C69EF] text-white'
                                      : 'border-white/20 bg-white/10 text-white/80 hover:border-white/40 hover:text-white'
                                  }`}
                                >
                                  {liveTranslate.enabled ? 'ON' : 'OFF'}
                                </button>
                              </div>

                              {liveTranslate.enabled &&
                                liveTranslate.status === 'loading-model' && (
                                  <div className="mt-2.5">
                                    <div className="flex items-center justify-between font-mono text-[10px] text-[#C4B5FD]">
                                      <span>Downloading Whisper-tiny</span>
                                      <span>{liveTranslate.modelProgress}%</span>
                                    </div>
                                    <div className="mt-1 h-[2px] w-full bg-white/15">
                                      <div
                                        className="h-full bg-[#C4B5FD] transition-all duration-300"
                                        style={{
                                          width: `${Math.max(4, liveTranslate.modelProgress)}%`,
                                        }}
                                      />
                                    </div>
                                  </div>
                                )}

                              {liveTranslate.enabled &&
                                (liveTranslate.status === 'listening' ||
                                  liveTranslate.status === 'translating') && (
                                  <p className="mt-2 font-mono text-[10px] text-[#C4B5FD]">
                                    Listening in 5s windows ·{' '}
                                    {liveTranslate.backend === 'webgpu'
                                      ? 'WebGPU'
                                      : 'WASM'}
                                  </p>
                                )}

                              {liveTranslate.notice && (
                                <p
                                  role="status"
                                  data-testid="ai-translate-notice"
                                  className="mt-2 border border-white/15 bg-white/5 px-2.5 py-2 text-[11px] leading-relaxed text-[#F8C8DC]"
                                >
                                  {liveTranslate.notice}
                                </p>
                              )}
                            </div>

                            {/* Layer 3: Zero-Code Instant Browser Live Translate Tip */}
                            <div className="mt-3 border-t border-white/10 pt-2.5">
                              <button
                                type="button"
                                aria-expanded={browserTipOpen}
                                data-testid="browser-live-translate-toggle"
                                onClick={() => setBrowserTipOpen((open) => !open)}
                                className="flex w-full items-center justify-between gap-2 py-0.5 text-left text-[11px] font-medium text-white/80 transition-colors hover:text-white"
                              >
                                <span>
                                  Instant Browser Live Translate (Chrome / Android)
                                </span>
                                {browserTipOpen ? (
                                  <ChevronDown
                                    className="h-3.5 w-3.5 shrink-0 text-white/60"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <ChevronRight
                                    className="h-3.5 w-3.5 shrink-0 text-white/60"
                                    aria-hidden="true"
                                  />
                                )}
                              </button>
                              {browserTipOpen && (
                                <div
                                  data-testid="browser-live-translate-tip"
                                  className="mt-2 space-y-1.5 border-l border-[#C4B5FD]/40 pl-2.5 text-[11px] leading-relaxed text-white/70"
                                >
                                  <p>
                                    <span className="font-medium text-white">
                                      Desktop (Chrome):
                                    </span>{' '}
                                    Settings → Accessibility → Live Caption → Turn on Live Translate (English)
                                  </p>
                                  <p>
                                    <span className="font-medium text-white">
                                      Android:
                                    </span>{' '}
                                    Volume Button → Tap Live Caption icon → Enable Live Translate
                                  </p>
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* HLS Quality Selector */}
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => {
                            setQualityMenuOpen((open) => !open);
                            setCcMenuOpen(false);
                          }}
                          aria-expanded={qualityMenuOpen}
                          aria-label="Stream quality"
                          className="inline-flex h-9 items-center gap-1.5 rounded-[2px] border border-white/15 bg-white/10 px-2.5 font-mono text-xs tabular-nums text-white backdrop-blur-sm transition-colors duration-200 hover:border-white/40 hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-[#C4B5FD]"
                        >
                          <SlidersHorizontal
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          <span>{activeQualityLabel}</span>
                        </button>

                        {qualityMenuOpen && (
                          <div
                            role="menu"
                            className="absolute bottom-11 right-0 z-20 min-w-[120px] rounded-[2px] border border-white/15 bg-[#151320]/95 py-1 text-left backdrop-blur-md"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => handleSelectLevel(-1)}
                              className={`flex w-full items-center justify-between px-3 py-1.5 font-mono text-xs transition-colors ${
                                currentLevel === -1
                                  ? 'bg-[#7C69EF]/30 text-white'
                                  : 'text-white/75 hover:bg-white/10 hover:text-white'
                              }`}
                            >
                              <span>Auto</span>
                              {currentLevel === -1 && <span>·</span>}
                            </button>
                            {levels.map((lvl) => (
                              <button
                                key={lvl.index}
                                type="button"
                                role="menuitem"
                                onClick={() => handleSelectLevel(lvl.index)}
                                className={`flex w-full items-center justify-between px-3 py-1.5 font-mono text-xs tabular-nums transition-colors ${
                                  currentLevel === lvl.index
                                    ? 'bg-[#7C69EF]/30 text-white'
                                    : 'text-white/75 hover:bg-white/10 hover:text-white'
                                }`}
                              >
                                <span>{lvl.label}</span>
                                {currentLevel === lvl.index && <span>·</span>}
                              </button>
                            ))}
                            {levels.length === 0 && (
                              <span className="block px-3 py-1.5 text-[11px] text-white/50">
                                Single stream
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {pipSupported && (
                        <button
                          type="button"
                          onClick={handleTogglePiP}
                          aria-label="Picture in Picture"
                          className="flex h-9 w-9 items-center justify-center rounded-[2px] border border-white/15 bg-white/10 text-white backdrop-blur-sm transition-colors duration-200 hover:border-white/40 hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-[#C4B5FD]"
                        >
                          <PictureInPicture2
                            className="h-4 w-4"
                            aria-hidden="true"
                          />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={handleToggleFullscreen}
                        aria-label={
                          isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'
                        }
                        className="flex h-9 w-9 items-center justify-center rounded-[2px] border border-white/15 bg-white/10 text-white backdrop-blur-sm transition-colors duration-200 hover:border-white/40 hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-[#C4B5FD]"
                      >
                        {isFullscreen ? (
                          <Minimize className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Maximize className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Editorial Stage Info & 3-Stage Manual Source Switcher Row */}
      <div className="mx-auto mt-4 flex max-w-[900px] flex-col justify-between gap-4 border-b border-purple-900/10 pb-5 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E6B7B]">
            <span>{channel.category}</span>
            {channel.network && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{channel.network}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[11px] uppercase tracking-wider text-[#1F1D2B]/70">
              {phase === 'loading'
                ? 'Connecting'
                : phase === 'error'
                  ? 'Offline'
                  : 'Live'}
            </span>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-3">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[#1F1D2B] sm:text-3xl">
              {channel.name}
            </h1>
            <span
              data-testid="active-source-tag"
              className="inline-block rounded-[2px] border border-[#7C69EF]/25 bg-[#EDE6FA]/65 px-2 py-0.5 font-mono text-[11px] font-medium tracking-wide text-[#5B48D1]"
            >
              {activeSourceLabel}
            </span>
          </div>

          {channel.description && (
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[#6E6B7B]">
              {channel.description}
            </p>
          )}
        </div>

        {/* Manual Source Switcher (Direct HLS | Proxied HLS | YouTube) + Favorite */}
        <div className="flex shrink-0 flex-wrap items-center gap-4 sm:gap-5">
          {switcherModes.length > 1 && (
            <div
              role="group"
              aria-label="Stream source"
              className="flex items-center gap-2.5 border-r border-purple-900/10 pr-4 text-xs sm:gap-3 sm:pr-5"
            >
              {switcherModes.map((item, idx) => (
                <div key={item.mode} className="flex items-center gap-2.5 sm:gap-3">
                  {idx > 0 && (
                    <span aria-hidden="true" className="text-purple-900/20">
                      |
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleManualSourceSwitch(item.mode)}
                    aria-pressed={sourceMode === item.mode}
                    className={`relative whitespace-nowrap py-1 font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#7C69EF] ${
                      sourceMode === item.mode
                        ? 'text-[#7C69EF]'
                        : 'text-[#6E6B7B] hover:text-[#1F1D2B]'
                    }`}
                  >
                    {item.label}
                    <span
                      className={`absolute bottom-0 left-0 right-0 h-[1.5px] bg-[#7C69EF] transition-transform duration-200 ${
                        sourceMode === item.mode ? 'scale-x-100' : 'scale-x-0'
                      }`}
                    />
                  </button>
                </div>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => onToggleFavorite(channel.id)}
            aria-pressed={isFavorite}
            aria-label={
              isFavorite
                ? `Remove ${channel.name} from favorites`
                : `Add ${channel.name} to favorites`
            }
            className={`inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-[2px] border px-3.5 text-xs font-medium transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7C69EF] ${
              isFavorite
                ? 'border-[#7C69EF]/40 bg-[#7C69EF]/10 text-[#7C69EF]'
                : 'border-purple-900/15 bg-white/60 text-[#1F1D2B] backdrop-blur-md hover:border-[#6B8AFD] hover:text-[#6B8AFD]'
            }`}
          >
            <Star
              className={`h-3.5 w-3.5 ${isFavorite ? 'fill-[#7C69EF]' : ''}`}
              aria-hidden="true"
            />
            <span>{isFavorite ? 'Favorited' : 'Save Channel'}</span>
          </button>
        </div>
      </div>

      {/* Connection Mode + Diagnostic Status Line + Quick Retry + Shortcut Legend */}
      <div className="mx-auto mt-2.5 flex max-w-[900px] flex-wrap items-center justify-between gap-2 text-xs text-[#6E6B7B]">
        <div className="flex flex-wrap items-center gap-3">
          <span
            data-testid="player-connection-mode"
            className="font-mono text-[11px] text-[#1F1D2B]/75"
          >
            {getPlayerModeDescription(sourceMode, relayKind, channel.fallback)}
          </span>
          {diagnosticMsg && (
            <p
              role="status"
              aria-live="polite"
              data-testid="player-status-notice"
              className="text-xs text-[#6E6B7B]"
            >
              {diagnosticMsg}
            </p>
          )}
          {diagnosticMsg && hasHls && sourceMode === 'fallback' && (
            <button
              type="button"
              onClick={handleRetryStream}
              className="inline-flex items-center gap-1 font-medium text-[#7C69EF] underline-offset-4 transition-colors hover:text-[#6B8AFD] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7C69EF]"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Retry Stream</span>
            </button>
          )}
        </div>

        <span className="hidden font-mono text-[11px] text-[#6E6B7B]/70 sm:inline">
          Space play · M mute · F fullscreen
        </span>
      </div>
    </section>
  );
}
