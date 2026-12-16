import { useEffect, useRef, useState, useCallback } from 'react';
import Hls from 'hls.js';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FastForward,
  Hash,
  Maximize,
  Minimize,
  PanelRightOpen,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  Search,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Star,
  Subtitles,
  Sun,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  Channel,
  PlayerSourceMode,
  ProxyRelayKind,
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
  getReconnectDelayMs,
  onHlsError,
  onInitialLoadTimeout,
  onManifestParsed,
  onNativeVideoError,
  onPostStartStallTimeout,
  onVideoPlayable,
  resetPostStartRecoveries,
  shouldAutoFallbackToYouTube,
  type PlaybackDecision,
} from '../lib/playbackLifecycle';
import {
  buildProxiedHlsUrl,
  shouldPreferProxyFirst,
} from '../lib/proxyConfig';
import { sanitizeMediaUrl } from '../lib/urlSecurity';
import { findEnglishSubtitleTrackIndex } from '../lib/audioResampler';
import {
  computeLiveEdgeLagSeconds,
  formatChannelNumber,
  resolveChannelLanguage,
  searchGlobalChannels,
} from '../lib/channelGuide';
import { useLiveTranslate } from '../hooks/useLiveTranslate';
import {
  DEFAULT_BRIGHTNESS,
  GESTURE_ACTIVATION_PX,
  MAX_BRIGHTNESS,
  MIN_BRIGHTNESS,
  clampBrightness,
  clampVolume,
  computeGestureTargetValue,
  isMobileFullscreenDevice,
  lockLandscapeOrientation,
  resolveGestureSide,
  unlockScreenOrientation,
  type GestureControlKind,
} from '../lib/playerGestures';
import { PlayerGestureHud } from './PlayerGestureHud';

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
  variant?: 'default' | 'watch';
  channel: Channel;
  allChannels?: Channel[];
  proxyBaseUrl: string | null;
  relayKind: ProxyRelayKind;
  isFavorite: boolean;
  hasPrevChannel?: boolean;
  hasNextChannel?: boolean;
  sidebarOpen?: boolean;
  shortcutsDisabled?: boolean;
  onToggleSidebar?: () => void;
  onToggleFavorite: (channelId: string) => void;
  onPrevChannel?: () => void;
  onNextChannel?: () => void;
  onSelectChannel?: (channel: Channel) => void;
  onTuneChannelNumber?: (
    digits: string,
  ) => { ok: true; channel: Channel } | { ok: false; error: string };
  onSourceModeChange?: (mode: PlayerSourceMode) => void;
}

type PlaybackPhase = 'loading' | 'playing' | 'paused' | 'fallback' | 'error';

export function HybridPlayer({
  variant = 'default',
  channel,
  allChannels = [],
  proxyBaseUrl,
  relayKind,
  isFavorite,
  hasPrevChannel = false,
  hasNextChannel = false,
  sidebarOpen = false,
  shortcutsDisabled = false,
  onToggleSidebar,
  onToggleFavorite,
  onPrevChannel,
  onNextChannel,
  onSelectChannel,
  onTuneChannelNumber,
  onSourceModeChange,
}: HybridPlayerProps) {
  const isWatchMode = variant === 'watch';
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
        Boolean(channel.isGeoRestricted),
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
  const [lastFailure, setLastFailure] = useState<{
    category: string;
    httpStatus?: number;
  } | null>(null);
  const [signalLost, setSignalLost] = useState(false);
  const [isReconnectingNow, setIsReconnectingNow] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [showBufferBadge, setShowBufferBadge] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(0.85);
  const [brightness, setBrightness] = useState(DEFAULT_BRIGHTNESS);
  const [activeHud, setActiveHud] = useState<GestureControlKind | null>(null);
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

  // Live-edge catch-up state (detects when viewer paused or drifted behind live broadcast)
  const [isBehindLive, setIsBehindLive] = useState(false);
  const [behindLiveSeconds, setBehindLiveSeconds] = useState(0);
  const pausedAtRef = useRef<number | null>(null);
  const accumulatedPauseSecRef = useRef<number>(0);

  // 3-digit direct channel tuner + TV remote keypad OSD + quick global search
  const [dialInput, setDialInput] = useState('');
  const [dialFeedback, setDialFeedback] = useState<string | null>(null);
  const [osdDigits, setOsdDigits] = useState('');
  const osdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [quickSearch, setQuickSearch] = useState('');
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const loadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bufferBadgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hadPlayedRef = useRef(false);
  const signalLostRef = useRef(false);
  const reconnectAttemptRef = useRef(0);
  const attemptIdRef = useRef(0);
  const hudHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hudDraggingRef = useRef(false);
  const suppressNextVideoClickRef = useRef(false);
  const gestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    kind: GestureControlKind | null;
    startValue: number;
    activated: boolean;
  } | null>(null);

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const clearTimers = useCallback(() => {
    if (loadTimerRef.current) {
      clearTimeout(loadTimerRef.current);
      loadTimerRef.current = null;
    }
    if (stallTimerRef.current) {
      clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
    if (bufferBadgeTimerRef.current) {
      clearTimeout(bufferBadgeTimerRef.current);
      bufferBadgeTimerRef.current = null;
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
    clearReconnectTimer();
    teardownHls();
    hadPlayedRef.current = false;
    signalLostRef.current = false;
    reconnectAttemptRef.current = 0;
    setSignalLost(false);
    setIsReconnectingNow(false);
    setLevels([]);
    setCurrentLevel(-1);
    setQualityMenuOpen(false);
    setSubtitleTracks([]);
    setActiveSubtitleTrack(-1);
    setCcMenuOpen(false);
    setDiagnosticMsg(null);
    setLastFailure(null);
    setIsBuffering(false);
    setShowBufferBadge(false);
    setIsBehindLive(false);
    setBehindLiveSeconds(0);
    pausedAtRef.current = null;
    accumulatedPauseSecRef.current = 0;

    if (channel.streamUrl) {
      if (
        proxyBaseUrl &&
        shouldPreferProxyFirst(
          channel.streamUrl,
          undefined,
          Boolean(channel.streamReferer || channel.streamUserAgent),
          Boolean(channel.isGeoRestricted),
        )
      ) {
        setSourceMode('proxied');
        setPhase('loading');
        setDiagnosticMsg(null);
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
      signalLostRef.current = true;
      setSignalLost(true);
      setDiagnosticMsg(null);
    }
  }, [
    channel.id,
    channel.streamUrl,
    channel.streamReferer,
    channel.streamUserAgent,
    channel.isGeoRestricted,
    channel.fallback,
    proxyBaseUrl,
    clearReconnectTimer,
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

  // Track fullscreen state & automatically lock landscape on Android/mobile phones
  useEffect(() => {
    const getFullscreenElement = () =>
      document.fullscreenElement ||
      (
        document as unknown as {
          webkitFullscreenElement?: Element | null;
        }
      ).webkitFullscreenElement ||
      null;

    const onFullscreenChange = () => {
      const nowFullscreen = Boolean(getFullscreenElement());
      setIsFullscreen(nowFullscreen);
      if (nowFullscreen) {
        if (isMobileFullscreenDevice()) {
          void lockLandscapeOrientation();
        }
      } else {
        unlockScreenOrientation();
      }
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
      unlockScreenOrientation();
    };
  }, []);

  // Clean up HUD auto-hide timer on unmount
  useEffect(() => {
    return () => {
      if (hudHideTimerRef.current) {
        clearTimeout(hudHideTimerRef.current);
        hudHideTimerRef.current = null;
      }
    };
  }, []);

  const isHlsStage = sourceMode === 'direct' || sourceMode === 'proxied';

  useEffect(() => {
    onSourceModeChange?.(sourceMode);
  }, [sourceMode, onSourceModeChange]);

  const handleAutoSwitchToProxyForAudio = useCallback(() => {
    if (!proxyBaseUrl || !channel.streamUrl) return;
    clearReconnectTimer();
    signalLostRef.current = false;
    setSignalLost(false);
    setSourceMode('proxied');
    setPhase('loading');
    setDiagnosticMsg(
      'Switched to CORS relay to unlock browser audio capture for live captions.',
    );
    setRetryToken((n) => n + 1);
  }, [proxyBaseUrl, channel.streamUrl, clearReconnectTimer]);

  const liveTranslate = useLiveTranslate({
    videoRef,
    channelId: channel.id,
    isHlsStage,
    sourceMode,
    proxyBaseUrl,
    onSwitchToProxy: handleAutoSwitchToProxyForAudio,
  });

  // Live TV HLS Engine powered by playbackLifecycle.ts:
  // - Satellite/IPTV-tuned buffer & retry policies (lowLatencyMode: false, generous sliding-window cushion)
  // - Genuine `canplay`/`playing` settles playback; false Chromium `stalled` events when readyState >= 3 are ignored
  // - Transient mid-stream network/segment/media blips recover silently at the live edge without killing playback
  // - Persistent signal loss enters a calm TV "No Signal" state with automatic background reconnection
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

    if (!signalLostRef.current) {
      setPhase('loading');
    } else {
      setIsReconnectingNow(true);
    }
    setIsBuffering(false);
    setShowBufferBadge(false);
    setLevels([]);
    setCurrentLevel(-1);

    let smoothPlaybackSince: number | null = null;
    let lastObservedTime = 0;

    const clearStallTimer = () => {
      if (stallTimerRef.current) {
        clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      }
      if (bufferBadgeTimerRef.current) {
        clearTimeout(bufferBadgeTimerRef.current);
        bufferBadgeTimerRef.current = null;
      }
    };

    const scheduleBackgroundReconnect = () => {
      if (!channel.streamUrl) return;
      clearReconnectTimer();
      setIsReconnectingNow(false);
      const attemptIdx = reconnectAttemptRef.current;
      reconnectAttemptRef.current = attemptIdx + 1;
      const delayMs = getReconnectDelayMs(attemptIdx);
      reconnectTimerRef.current = setTimeout(() => {
        reconnectTimerRef.current = null;
        setIsReconnectingNow(true);
        // Alternate cleanly between proxy and direct if proxy is available and channel isn't proxy-only
        if (
          canUseProxy &&
          !shouldPreferProxyFirst(
            channel.streamUrl!,
            undefined,
            Boolean(channel.streamReferer || channel.streamUserAgent),
            Boolean(channel.isGeoRestricted),
          ) &&
          attemptIdx % 2 === 1
        ) {
          setSourceMode((mode) => (mode === 'direct' ? 'proxied' : 'direct'));
        } else {
          setRetryToken((n) => n + 1);
        }
      }, delayMs);
    };

    const applyDecision = (decision: PlaybackDecision) => {
      if (activeAttemptId !== attemptIdRef.current) return;

      switch (decision.action) {
        case 'ignore':
        case 'manifest-parsed':
          return;

        case 'playback-started':
          clearTimers();
          clearReconnectTimer();
          hadPlayedRef.current = true;
          signalLostRef.current = false;
          reconnectAttemptRef.current = 0;
          setSignalLost(false);
          setLastFailure(null);
          setIsReconnectingNow(false);
          setIsBuffering(false);
          setShowBufferBadge(false);
          setDiagnosticMsg(null);
          return;

        case 'recover-network':
        case 'recover-stall': {
          setIsBuffering(true);
          if (!bufferBadgeTimerRef.current) {
            bufferBadgeTimerRef.current = setTimeout(() => {
              bufferBadgeTimerRef.current = null;
              setShowBufferBadge(true);
            }, 900);
          }
          const hls = hlsRef.current;
          if (hls) {
            if (decision.stepDownQuality && hls.levels.length > 1) {
              hls.nextLevel = 0;
            }
            hls.startLoad(decision.jumpToLiveEdge ? -1 : undefined);
          }
          return;
        }

        case 'recover-media': {
          setIsBuffering(true);
          const hls = hlsRef.current;
          if (hls) {
            if (decision.swapAudioCodec) {
              hls.swapAudioCodec();
            }
            hls.recoverMediaError();
          }
          return;
        }

        case 'escalate-to-proxy':
          setIsBuffering(false);
          setShowBufferBadge(false);
          teardownHls();
          setSourceMode('proxied');
          if (!signalLostRef.current) {
            setPhase('loading');
          }
          return;

        case 'fail':
          setIsBuffering(false);
          setShowBufferBadge(false);
          teardownHls();
          setLastFailure({
            category: decision.diagnostic.category,
            httpStatus: decision.diagnostic.httpStatus,
          });
          if (
            shouldAutoFallbackToYouTube(
              hadPlayedRef.current,
              Boolean(channel.fallback),
            )
          ) {
            clearReconnectTimer();
            signalLostRef.current = false;
            setSignalLost(false);
            setSourceMode('fallback');
            setPhase('fallback');
            setDiagnosticMsg(null);
          } else {
            signalLostRef.current = true;
            setSignalLost(true);
            setPhase('error');
            setDiagnosticMsg(null);
            scheduleBackgroundReconnect();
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
      const now = Date.now();
      const current = video.currentTime;
      if (current > lastObservedTime + 0.05) {
        lastObservedTime = current;
        if (stallTimerRef.current || bufferBadgeTimerRef.current) {
          clearStallTimer();
        }
        setIsBuffering(false);
        setShowBufferBadge(false);

        if (smoothPlaybackSince === null) {
          smoothPlaybackSince = now;
        } else if (now - smoothPlaybackSince >= 6_000) {
          resetPostStartRecoveries(attemptState);
          smoothPlaybackSince = now;
        }
      }
    };

    const handlePause = () => {
      if (
        activeAttemptId === attemptIdRef.current &&
        !attemptState.cancelled &&
        attemptState.started
      ) {
        clearStallTimer();
        setIsBuffering(false);
        setShowBufferBadge(false);
        if (pausedAtRef.current === null) {
          pausedAtRef.current = Date.now();
        }
        setPhase('paused');
      }
    };

    const handleWaitingOrStalled = (event: Event) => {
      if (
        activeAttemptId !== attemptIdRef.current ||
        attemptState.cancelled ||
        attemptState.terminal
      ) {
        return;
      }
      // Chromium fires `stalled` routinely during healthy HLS playback when the buffer is full
      // and hls.js pauses fetching. Ignore unless playback is actually starved of frames.
      if (video.paused || (event.type === 'stalled' && video.readyState >= 3)) {
        return;
      }
      smoothPlaybackSince = null;
      setIsBuffering(true);
      if (attemptState.started && !bufferBadgeTimerRef.current) {
        bufferBadgeTimerRef.current = setTimeout(() => {
          bufferBadgeTimerRef.current = null;
          if (!video.paused && video.readyState < 3) {
            setShowBufferBadge(true);
          }
        }, 1_200);
      }
      if (attemptState.started && !stallTimerRef.current) {
        stallTimerRef.current = setTimeout(() => {
          stallTimerRef.current = null;
          if (video.paused || video.readyState >= 3) {
            setIsBuffering(false);
            setShowBufferBadge(false);
            return;
          }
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
        lowLatencyMode: false,
        liveSyncDurationCount: 3,
        liveMaxLatencyDurationCount: 10,
        maxBufferLength: 30,
        maxMaxBufferLength: 60,
        backBufferLength: 30,
        capLevelToPlayerSize: true,
        startLevel: -1,
        nudgeOffset: 0.2,
        nudgeMaxRetry: 8,
        maxFragLookUpTolerance: 0.25,
        manifestLoadPolicy: {
          default: {
            maxTimeToFirstByteMs: 15_000,
            maxLoadTimeMs: 20_000,
            timeoutRetry: {
              maxNumRetry: 2,
              retryDelayMs: 1_000,
              maxRetryDelayMs: 4_000,
            },
            errorRetry: {
              maxNumRetry: 3,
              retryDelayMs: 1_000,
              maxRetryDelayMs: 6_000,
            },
          },
        },
        playlistLoadPolicy: {
          default: {
            maxTimeToFirstByteMs: 15_000,
            maxLoadTimeMs: 20_000,
            timeoutRetry: {
              maxNumRetry: 4,
              retryDelayMs: 1_000,
              maxRetryDelayMs: 6_000,
            },
            errorRetry: {
              maxNumRetry: 5,
              retryDelayMs: 1_000,
              maxRetryDelayMs: 8_000,
            },
          },
        },
        fragLoadPolicy: {
          default: {
            maxTimeToFirstByteMs: 18_000,
            maxLoadTimeMs: 25_000,
            timeoutRetry: {
              maxNumRetry: 4,
              retryDelayMs: 1_000,
              maxRetryDelayMs: 6_000,
            },
            errorRetry: {
              maxNumRetry: 5,
              retryDelayMs: 1_000,
              maxRetryDelayMs: 8_000,
            },
          },
        },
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
    channel.isGeoRestricted,
    channel.fallback,
    isHlsStage,
    sourceMode,
    proxyBaseUrl,
    canUseProxy,
    retryToken,
    clearTimers,
    clearReconnectTimer,
    teardownHls,
  ]);

  // Trigger an instant reconnect whenever network connectivity returns or tab becomes active during No Signal
  useEffect(() => {
    if (!signalLost || !channel.streamUrl) return;
    const reconnectImmediately = () => {
      if (document.visibilityState === 'hidden') return;
      clearReconnectTimer();
      setIsReconnectingNow(true);
      setRetryToken((n) => n + 1);
    };
    window.addEventListener('online', reconnectImmediately);
    document.addEventListener('visibilitychange', reconnectImmediately);
    return () => {
      window.removeEventListener('online', reconnectImmediately);
      document.removeEventListener('visibilitychange', reconnectImmediately);
    };
  }, [signalLost, channel.streamUrl, clearReconnectTimer]);

  // Sync volume/mute without restarting HLS
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = isMuted;
  }, [volume, isMuted]);

  // Sync video brightness filter smoothly at 60fps without restarting HLS
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.style.filter =
      Math.abs(brightness - DEFAULT_BRIGHTNESS) < 0.005
        ? ''
        : `brightness(${brightness})`;
  }, [brightness]);

  const scheduleHudHide = useCallback((delayMs = 1150) => {
    if (hudHideTimerRef.current) {
      clearTimeout(hudHideTimerRef.current);
    }
    hudHideTimerRef.current = setTimeout(() => {
      if (!hudDraggingRef.current && !gestureRef.current?.activated) {
        setActiveHud(null);
      }
      hudHideTimerRef.current = null;
    }, delayMs);
  }, []);

  const revealHud = useCallback(
    (kind: GestureControlKind, autoHideMs?: number) => {
      setActiveHud(kind);
      if (hudHideTimerRef.current) {
        clearTimeout(hudHideTimerRef.current);
        hudHideTimerRef.current = null;
      }
      if (autoHideMs !== undefined) {
        scheduleHudHide(autoHideMs);
      }
    },
    [scheduleHudHide],
  );

  const applyVolumeValue = useCallback(
    (nextRaw: number, autoHideMs?: number) => {
      const next = clampVolume(nextRaw);
      setVolume(next);
      if (next > 0) {
        setIsMuted(false);
      } else {
        setIsMuted(true);
      }
      revealHud('volume', autoHideMs);
    },
    [revealHud],
  );

  const applyBrightnessValue = useCallback(
    (nextRaw: number, autoHideMs?: number) => {
      const next = clampBrightness(nextRaw);
      setBrightness(next);
      revealHud('brightness', autoHideMs);
    },
    [revealHud],
  );

  const handleHudDragStateChange = useCallback(
    (dragging: boolean) => {
      hudDraggingRef.current = dragging;
      if (dragging) {
        if (hudHideTimerRef.current) {
          clearTimeout(hudHideTimerRef.current);
          hudHideTimerRef.current = null;
        }
      } else {
        scheduleHudHide(1150);
      }
    },
    [scheduleHudHide],
  );

  // Media-player vertical slide gestures on the video canvas:
  // - Right half: slide up/down for Volume
  // - Left half: slide up/down for Brightness
  const handleStagePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isHlsStage) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          '[data-player-controls="true"], [data-gesture-hud="true"], button, input, a, select, [role="menu"]',
        )
      ) {
        return;
      }

      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const side = resolveGestureSide(e.clientX, rect);
      gestureRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        kind: side,
        startValue: side === 'volume' ? (isMuted ? 0 : volume) : brightness,
        activated: false,
      };
    },
    [isHlsStage, isMuted, volume, brightness],
  );

  const handleStagePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const g = gestureRef.current;
      if (!g || g.pointerId !== e.pointerId || !g.kind) return;

      const dx = Math.abs(e.clientX - g.startX);
      const dy = Math.abs(e.clientY - g.startY);

      if (!g.activated) {
        if (dy < GESTURE_ACTIVATION_PX && dx < GESTURE_ACTIVATION_PX) {
          return;
        }
        // Cancel gesture if user is swiping horizontally instead of vertically
        if (dx > dy * 0.9) {
          gestureRef.current = null;
          return;
        }
        g.activated = true;
        suppressNextVideoClickRef.current = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore synthetic pointer capture error
        }
      }

      const stage = stageRef.current;
      const stageHeight = stage ? stage.getBoundingClientRect().height : 360;
      const nextVal = computeGestureTargetValue({
        kind: g.kind,
        startValue: g.startValue,
        startY: g.startY,
        currentY: e.clientY,
        stageHeight,
      });

      if (g.kind === 'volume') {
        applyVolumeValue(nextVal);
      } else {
        applyBrightnessValue(nextVal);
      }
    },
    [applyVolumeValue, applyBrightnessValue],
  );

  const handleStagePointerEnd = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const g = gestureRef.current;
      if (!g || g.pointerId !== e.pointerId) return;
      const wasActivated = g.activated;
      gestureRef.current = null;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release errors
      }
      if (wasActivated) {
        scheduleHudHide(1150);
        window.setTimeout(() => {
          suppressNextVideoClickRef.current = false;
        }, 250);
      }
    },
    [scheduleHudHide],
  );

  // Monitor live-edge lag whenever playing or paused so the "Back to Live" button appears accurately
  useEffect(() => {
    if (!isHlsStage || (phase !== 'playing' && phase !== 'paused')) {
      setIsBehindLive(false);
      setBehindLiveSeconds(0);
      return;
    }

    const evaluateLag = () => {
      const video = videoRef.current;
      if (!video) return;

      let seekableEnd: number | null = null;
      try {
        if (video.seekable && video.seekable.length > 0) {
          seekableEnd = video.seekable.end(video.seekable.length - 1);
        }
      } catch {
        seekableEnd = null;
      }

      const activePauseSec =
        phase === 'paused' && pausedAtRef.current !== null
          ? (Date.now() - pausedAtRef.current) / 1000
          : 0;

      const { lagSeconds, isBehindLive: behind } = computeLiveEdgeLagSeconds({
        liveSyncPosition: hlsRef.current?.liveSyncPosition ?? null,
        seekableEnd,
        currentTime: video.currentTime,
        pausedSeconds: accumulatedPauseSecRef.current + activePauseSec,
      });

      setBehindLiveSeconds(lagSeconds);
      setIsBehindLive(behind);
    };

    evaluateLag();
    const timer = window.setInterval(evaluateLag, 1000);
    return () => window.clearInterval(timer);
  }, [isHlsStage, phase]);

  // Jump straight back to the live broadcast edge and resume playback
  const handleJumpToLive = useCallback(() => {
    const video = videoRef.current;
    if (!video || !isHlsStage) return;

    const hls = hlsRef.current;
    let targetTime: number | null = null;

    if (
      hls &&
      typeof hls.liveSyncPosition === 'number' &&
      Number.isFinite(hls.liveSyncPosition) &&
      hls.liveSyncPosition > 0
    ) {
      targetTime = hls.liveSyncPosition;
    } else if (video.seekable && video.seekable.length > 0) {
      const end = video.seekable.end(video.seekable.length - 1);
      if (Number.isFinite(end) && end > 0) {
        targetTime = Math.max(0, end - 0.5);
      }
    }

    const pauseGap =
      accumulatedPauseSecRef.current +
      (pausedAtRef.current !== null
        ? (Date.now() - pausedAtRef.current) / 1000
        : 0);

    pausedAtRef.current = null;
    accumulatedPauseSecRef.current = 0;
    setIsBehindLive(false);
    setBehindLiveSeconds(0);

    try {
      if (hls && pauseGap > 20) {
        hls.startLoad(-1);
      }
      if (targetTime !== null) {
        video.currentTime = targetTime;
      }
    } catch {
      // Ignore seek boundary errors and fall back to fresh live play
    }

    video.play().catch(() => {});
  }, [isHlsStage]);

  const handleTogglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || !isHlsStage) return;
    if (video.paused) {
      if (pausedAtRef.current !== null) {
        accumulatedPauseSecRef.current +=
          (Date.now() - pausedAtRef.current) / 1000;
        pausedAtRef.current = null;
      }
      video.play().catch(() => {});
    } else {
      if (pausedAtRef.current === null) {
        pausedAtRef.current = Date.now();
      }
      video.pause();
    }
  }, [isHlsStage]);

  const handleToggleMute = useCallback(() => {
    setIsMuted((m) => !m);
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    const container = stageRef.current as
      | (HTMLDivElement & {
          webkitRequestFullscreen?: () => Promise<void> | void;
        })
      | null;
    const video = videoRef.current as
      | (HTMLVideoElement & {
          webkitEnterFullscreen?: () => void;
          webkitExitFullscreen?: () => void;
        })
      | null;
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };

    if (!container) return;

    const currentFs = document.fullscreenElement || doc.webkitFullscreenElement;
    try {
      if (currentFs) {
        unlockScreenOrientation();
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      } else {
        if (container.requestFullscreen) {
          try {
            await container.requestFullscreen({ navigationUI: 'hide' });
          } catch {
            await container.requestFullscreen();
          }
        } else if (container.webkitRequestFullscreen) {
          await container.webkitRequestFullscreen();
        } else if (video?.webkitEnterFullscreen) {
          video.webkitEnterFullscreen();
        }
        // Immediately lock landscape orientation on Android/mobile phones inside the click gesture
        if (isMobileFullscreenDevice()) {
          await lockLandscapeOrientation();
        }
      }
    } catch {
      // Ignore fullscreen refusal
    }
  }, []);

  const submitChannelDial = useCallback(
    (digits: string) => {
      if (!onTuneChannelNumber) return;
      const cleaned = digits.replace(/\D/g, '').slice(0, 5);
      if (!cleaned) return;
      const result = onTuneChannelNumber(cleaned);
      if (result.ok) {
        setDialInput('');
        setDialFeedback(`Tuned to CH ${formatChannelNumber(result.channel.channelNumber)} · ${result.channel.name}`);
      } else {
        setDialFeedback(result.error);
      }
    },
    [onTuneChannelNumber],
  );

  // Auto-clear dial status feedback after 3.5 seconds
  useEffect(() => {
    if (!dialFeedback) return;
    const t = window.setTimeout(() => setDialFeedback(null), 3500);
    return () => window.clearTimeout(t);
  }, [dialFeedback]);

  // Keyboard shortcuts: Space (Play/Pause), M (Mute), F (Fullscreen), L (Back to Live),
  // P / [ (Prev Channel), N / ] (Next Channel), and 0-9 TV remote 3-5 digit channel dial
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

      // Direct 0-9 TV remote channel number entry (supports 3-, 4-, and 5-digit global/FAST numbers)
      if (/^[0-9]$/.test(e.key) && onTuneChannelNumber) {
        e.preventDefault();
        setOsdDigits((prev) => {
          const next = (prev + e.key).slice(0, 5);
          if (osdTimerRef.current) {
            clearTimeout(osdTimerRef.current);
          }
          if (next.length === 5) {
            osdTimerRef.current = setTimeout(() => {
              submitChannelDial(next);
              setOsdDigits('');
            }, 220);
          } else {
            osdTimerRef.current = setTimeout(() => {
              if (next.length > 0) {
                submitChannelDial(next);
              }
              setOsdDigits('');
            }, next.length >= 3 ? 850 : 1500);
          }
          return next;
        });
        return;
      }

      if (e.key === 'Enter' && osdDigits) {
        e.preventDefault();
        if (osdTimerRef.current) clearTimeout(osdTimerRef.current);
        submitChannelDial(osdDigits);
        setOsdDigits('');
        return;
      }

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
      } else if (e.key === 'ArrowUp' && isHlsStage) {
        e.preventDefault();
        applyVolumeValue((isMuted ? 0 : volume) + 0.05, 1150);
      } else if (e.key === 'ArrowDown' && isHlsStage) {
        e.preventDefault();
        applyVolumeValue((isMuted ? 0 : volume) - 0.05, 1150);
      } else if (key === 'f') {
        e.preventDefault();
        void handleToggleFullscreen();
      } else if (key === 'l' && isHlsStage && isBehindLive) {
        e.preventDefault();
        handleJumpToLive();
      } else if ((key === 'p' || e.key === '[') && hasPrevChannel && onPrevChannel) {
        e.preventDefault();
        onPrevChannel();
      } else if ((key === 'n' || e.key === ']') && hasNextChannel && onNextChannel) {
        e.preventDefault();
        onNextChannel();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    shortcutsDisabled,
    isHlsStage,
    isBehindLive,
    isMuted,
    volume,
    hasPrevChannel,
    hasNextChannel,
    osdDigits,
    onPrevChannel,
    onNextChannel,
    onTuneChannelNumber,
    submitChannelDial,
    handleTogglePlay,
    handleToggleMute,
    handleToggleFullscreen,
    handleJumpToLive,
    applyVolumeValue,
  ]);

  const handleManualSourceSwitch = (nextMode: PlayerSourceMode) => {
    if (nextMode === sourceMode) return;
    clearReconnectTimer();
    teardownHls();
    signalLostRef.current = false;
    reconnectAttemptRef.current = 0;
    setSignalLost(false);
    setIsReconnectingNow(false);
    setQualityMenuOpen(false);
    if (nextMode === 'fallback') {
      setSourceMode('fallback');
      setPhase('fallback');
      setDiagnosticMsg(null);
    } else if (nextMode === 'proxied') {
      setSourceMode('proxied');
      setPhase('loading');
      setDiagnosticMsg(null);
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
    clearReconnectTimer();
    setDiagnosticMsg(null);
    setLastFailure(null);
    reconnectAttemptRef.current = 0;
    setIsReconnectingNow(true);
    const preferredMode: PlayerSourceMode =
      proxyBaseUrl &&
      shouldPreferProxyFirst(
        channel.streamUrl,
        undefined,
        Boolean(channel.streamReferer || channel.streamUserAgent),
        Boolean(channel.isGeoRestricted),
      )
        ? 'proxied'
        : 'direct';
    if (!signalLostRef.current) {
      setPhase('loading');
    }
    if (sourceMode !== preferredMode) {
      setSourceMode(preferredMode);
    } else {
      setRetryToken((n) => n + 1);
    }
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

  const activeChannelNumberLabel = formatChannelNumber(channel.channelNumber);
  const activeChannelLanguage = resolveChannelLanguage(channel);
  const quickSearchResults = quickSearch.trim()
    ? searchGlobalChannels(allChannels, quickSearch, 7)
    : [];

  return (
    <section
      id="live-player"
      aria-label="Live player theater"
      className={
        isWatchMode
          ? 'w-full'
          : 'mx-auto w-full max-w-7xl scroll-mt-20 px-4 pt-8 sm:px-6 sm:pt-10 lg:px-10'
      }
    >
      {/* Unified Cinematic 16:9 TV Screen Frame */}
      <div className={isWatchMode ? 'w-full' : 'mx-auto w-full max-w-5xl'}>
        <div
          ref={stageRef}
          tabIndex={0}
          aria-label={`${channel.name} video player. Slide right side for volume, left side for brightness. Shortcuts: Space play or pause, M mute, Up/Down volume, F fullscreen, P previous channel, N next channel, L back to live, 0-9 tune 3-digit channel.`}
          data-testid="hybrid-player-stage"
          data-source-mode={sourceMode}
          data-player-phase={phase}
          data-behind-live={isBehindLive ? 'true' : 'false'}
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerEnd}
          onPointerCancel={handleStagePointerEnd}
          className={`group relative w-full overflow-hidden bg-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45] ${
            isHlsStage ? 'select-none touch-none' : ''
          } ${
            isFullscreen
              ? 'flex h-full min-h-screen items-center justify-center rounded-none border-0'
              : isWatchMode
                ? 'aspect-video max-h-[calc(100vh-13rem)] rounded-lg border border-[#292930] shadow-2xl shadow-black/70'
                : 'aspect-video rounded-lg border border-[#292930]'
          }`}
        >
          {/* TV Remote 3-Digit Keypad OSD Overlay */}
          {osdDigits && (
            <div
              role="status"
              aria-live="assertive"
              data-testid="channel-dial-osd"
              className="pointer-events-none absolute right-4 top-4 z-30 rounded-md border border-[#D51D45]/70 bg-[#0B0B0F]/92 px-4 py-2 font-mono text-lg font-bold tracking-[0.2em] text-[#F4F4F5] shadow-lg"
            >
              <span className="mr-2 text-xs font-medium tracking-widest text-[#D51D45]">
                CH
              </span>
              <span>{osdDigits.padEnd(3, '_')}</span>
            </div>
          )}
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
              className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#0B0B0F] via-[#13131A] to-[#1B1B23] px-6 text-center text-[#F4F4F5]"
            >
              <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#D51D45]">
                Official Channel
              </span>
              <h2 className="font-display mt-2.5 text-xl font-bold tracking-tight text-[#F4F4F5] sm:text-2xl">
                {channel.name}
              </h2>
              <p className="mt-2 max-w-md text-xs leading-relaxed text-[#A1A1AA] sm:text-sm">
                This network publishes programming directly on its official YouTube channel rather than an embeddable live stream.
              </p>
              {externalChannelUrl && (
                <a
                  href={externalChannelUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-6 inline-flex h-10 items-center gap-2 rounded-md bg-[#D51D45] px-5 text-xs font-semibold tracking-wide text-white transition-colors duration-200 hover:bg-[#F02D58] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45]"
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
                className="h-full w-full touch-none bg-black object-contain"
                onClick={() => {
                  if (suppressNextVideoClickRef.current) return;
                  handleTogglePlay();
                }}
              />

              {/* Floating Media-Player Vertical Volume (Right) & Brightness (Left) HUD Widget */}
              <PlayerGestureHud
                activeKind={activeHud}
                volume={volume}
                isMuted={isMuted}
                brightness={brightness}
                onChangeVolume={(next) => applyVolumeValue(next)}
                onChangeBrightness={(next) => applyBrightnessValue(next)}
                onDragStateChange={handleHudDragStateChange}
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
                    <div className="max-w-[90%] rounded-md border border-white/10 bg-[#0B0B0F]/85 px-4 py-1.5 text-center text-sm leading-snug text-[#F4F4F5] backdrop-blur-sm">
                      {liveTranslate.captionText ? (
                        <span>{liveTranslate.captionText}</span>
                      ) : (
                        <span className="font-mono text-xs text-[#F4F4F5]/85">
                          Loading local Whisper-tiny model · {liveTranslate.modelProgress}%
                        </span>
                      )}
                    </div>
                  </div>
                )}

              {/* Initial Channel Tune-In Loading Overlay (only before playback starts and not in No Signal mode) */}
              {phase === 'loading' && !signalLost && !hadPlayedRef.current && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-[#0B0B0F]/82 px-6 text-center text-[#F4F4F5] backdrop-blur-xs transition-opacity duration-300">
                  <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#292930] border-t-[#D51D45]" />
                  <p className="font-display mt-4 text-sm font-semibold tracking-wide text-[#F4F4F5]">
                    Tuning to {channel.name}
                  </p>
                  <p className="mt-1 font-mono text-[11px] uppercase tracking-widest text-[#71717A]">
                    CH {activeChannelNumberLabel}
                  </p>
                </div>
              )}

              {/* Subtle unobtrusive corner indicator during brief mid-broadcast rebuffering */}
              {showBufferBadge && isBuffering && !signalLost && phase !== 'loading' && (
                <div
                  role="status"
                  aria-live="polite"
                  data-testid="stream-buffering-indicator"
                  className="pointer-events-none absolute left-4 top-4 z-20 inline-flex items-center gap-2 rounded-md border border-white/10 bg-[#0B0B0F]/85 px-3 py-1.5 text-xs font-medium text-[#F4F4F5] backdrop-blur-sm"
                >
                  <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/25 border-t-[#D51D45]" />
                  <span>Reconnecting...</span>
                </div>
              )}

              {/* Authentic TV "No Signal" Screen with Seamless Automatic Background Reconnect */}
              {(signalLost || phase === 'error') && (
                <div
                  role="status"
                  aria-live="polite"
                  data-testid="no-signal-overlay"
                  className="absolute inset-0 z-20 flex flex-col items-center justify-center overflow-hidden bg-[#09090D] bg-[radial-gradient(circle_at_50%_42%,rgba(213,29,69,0.08),transparent_58%),repeating-linear-gradient(0deg,rgba(255,255,255,0.022)_0px,rgba(255,255,255,0.022)_1px,transparent_1px,transparent_3px)] px-6 py-8 text-center text-[#F4F4F5]"
                >
                  <div className="relative flex h-14 w-14 items-center justify-center rounded-full border border-[#292930] bg-[#14141B]">
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 animate-ping rounded-full border border-[#D51D45]/30 [animation-duration:2.6s]"
                    />
                    <WifiOff
                      className="h-6 w-6 text-[#D51D45]"
                      aria-hidden="true"
                    />
                  </div>

                  <p className="mt-4 font-mono text-[11px] font-medium uppercase tracking-[0.22em] text-[#71717A]">
                    CH {activeChannelNumberLabel} · {channel.name}
                  </p>

                  <h2 className="font-display mt-2 text-2xl font-bold tracking-tight text-[#F4F4F5] sm:text-3xl">
                    No Signal
                  </h2>

                  <div className="mt-2.5 inline-flex items-center gap-2 text-xs text-[#A1A1AA] sm:text-sm">
                    <span
                      className={`h-2 w-2 rounded-full bg-[#D51D45] ${
                        isReconnectingNow ? 'animate-ping' : 'animate-pulse'
                      }`}
                    />
                    <span>
                      {channel.streamUrl
                        ? isReconnectingNow
                          ? 'Searching for broadcast signal...'
                          : 'Reconnecting automatically...'
                        : 'Broadcast currently unavailable'}
                    </span>
                  </div>

                  {(channel.isGeoRestricted ||
                    lastFailure?.httpStatus === 401 ||
                    lastFailure?.httpStatus === 403 ||
                    lastFailure?.httpStatus === 451) && (
                    <p
                      data-testid="no-signal-vpn-hint"
                      className="mt-2 max-w-md text-[11px] leading-relaxed text-[#71717A] sm:text-xs"
                    >
                      {sourceMode === 'proxied'
                        ? `Region-specific broadcast (${channel.originCountryName || channel.countryName || 'regional'}) · Connect your VPN to that region and try Direct VPN or Reconnect.`
                        : `Region-specific broadcast (${channel.originCountryName || channel.countryName || 'regional'}) · Verify your VPN is set to that region, or try the CORS Relay.`}
                    </p>
                  )}

                  <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                    {channel.streamUrl && (
                      <button
                        type="button"
                        onClick={handleRetryStream}
                        data-testid="reconnect-now-button"
                        className="inline-flex h-10 items-center gap-2 rounded-md border border-[#292930] bg-[#17171E] px-4 text-xs font-medium text-[#F4F4F5] transition-colors duration-200 hover:border-[#3F3F4A] hover:bg-[#1E1E28] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45]"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${isReconnectingNow ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        <span>Reconnect Now</span>
                      </button>
                    )}

                    {hasHls && sourceMode === 'proxied' && (
                      <button
                        type="button"
                        onClick={() => handleManualSourceSwitch('direct')}
                        data-testid="no-signal-direct-vpn-button"
                        className="inline-flex h-10 items-center gap-2 rounded-md border border-[#292930] bg-[#17171E] px-4 text-xs font-medium text-[#F4F4F5] transition-colors duration-200 hover:border-[#D51D45]/70 hover:bg-[#1E1E28] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45]"
                      >
                        <span>Use My VPN (Direct)</span>
                      </button>
                    )}

                    {canUseProxy && sourceMode === 'direct' && (
                      <button
                        type="button"
                        onClick={() => handleManualSourceSwitch('proxied')}
                        data-testid="no-signal-relay-button"
                        className="inline-flex h-10 items-center gap-2 rounded-md border border-[#292930] bg-[#17171E] px-4 text-xs font-medium text-[#F4F4F5] transition-colors duration-200 hover:border-[#D51D45]/70 hover:bg-[#1E1E28] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45]"
                      >
                        <span>Try Relay</span>
                      </button>
                    )}

                    {hasNextChannel && onNextChannel && (
                      <button
                        type="button"
                        onClick={onNextChannel}
                        data-testid="no-signal-next-channel"
                        className="inline-flex h-10 items-center gap-2 rounded-md bg-[#D51D45] px-4 text-xs font-semibold text-white transition-colors duration-200 hover:bg-[#F02D58] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45]"
                      >
                        <span>Next Channel</span>
                        <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}

                    {channel.fallback && (
                      <button
                        type="button"
                        onClick={() => handleManualSourceSwitch('fallback')}
                        className="inline-flex h-10 items-center gap-2 rounded-md border border-[#292930] bg-transparent px-4 text-xs font-medium text-[#A1A1AA] transition-colors duration-200 hover:border-[#3F3F4A] hover:text-[#F4F4F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45]"
                      >
                        <span>
                          {channel.fallback.type === 'youtube-channel-link'
                            ? 'Official Channel'
                            : 'Watch on YouTube'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Minimalist Cinematic HLS Controls Bar */}
              {!signalLost && phase !== 'error' && (
                <div
                  data-player-controls="true"
                  className={`absolute inset-x-0 bottom-0 flex flex-col justify-end bg-gradient-to-t from-black/92 via-black/50 to-transparent px-2.5 pb-2 pt-8 transition-opacity duration-200 sm:px-4 sm:pb-3.5 sm:pt-12 ${
                    ccMenuOpen || qualityMenuOpen || phase === 'paused' || isBehindLive
                      ? 'opacity-100'
                      : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 text-[#F4F4F5] sm:gap-3">
                    <div className="flex min-w-0 items-center gap-1 sm:gap-2.5">
                      {hasPrevChannel && onPrevChannel && (
                        <button
                          type="button"
                          onClick={onPrevChannel}
                          aria-label="Previous channel"
                          title="Previous channel (P)"
                          className="hidden h-9 w-9 items-center justify-center rounded-md border border-white/15 bg-[#101014]/75 text-[#F4F4F5] backdrop-blur-sm transition-colors duration-200 hover:border-white/35 hover:bg-[#1B1B23] focus-visible:outline-2 focus-visible:outline-[#D51D45] sm:flex"
                        >
                          <SkipBack className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={handleTogglePlay}
                        aria-label={
                          phase === 'playing' ? 'Pause stream' : 'Play stream'
                        }
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-white/15 bg-[#101014]/75 text-[#F4F4F5] backdrop-blur-sm transition-colors duration-200 hover:border-white/35 hover:bg-[#1B1B23] focus-visible:outline-2 focus-visible:outline-[#D51D45] sm:h-9 sm:w-9"
                      >
                        {phase === 'playing' ? (
                          <Pause className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                        ) : (
                          <Play className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                        )}
                      </button>

                      {hasNextChannel && onNextChannel && (
                        <button
                          type="button"
                          onClick={onNextChannel}
                          aria-label="Next channel"
                          title="Next channel (N)"
                          className="hidden h-9 w-9 items-center justify-center rounded-md border border-white/15 bg-[#101014]/75 text-[#F4F4F5] backdrop-blur-sm transition-colors duration-200 hover:border-white/35 hover:bg-[#1B1B23] focus-visible:outline-2 focus-visible:outline-[#D51D45] sm:flex"
                        >
                          <SkipForward className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          handleToggleMute();
                          revealHud('volume', 1150);
                        }}
                        aria-label={isMuted ? 'Unmute stream' : 'Mute stream'}
                        title="Mute / Volume (slide right side of screen)"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-white/15 bg-[#101014]/75 text-[#F4F4F5] backdrop-blur-sm transition-colors duration-200 hover:border-white/35 hover:bg-[#1B1B23] focus-visible:outline-2 focus-visible:outline-[#D51D45] sm:h-9 sm:w-9"
                      >
                        {isMuted || volume === 0 ? (
                          <VolumeX className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                        )}
                      </button>

                      <label className="hidden items-center gap-2 md:flex">
                        <span className="sr-only">Volume</span>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.02}
                          value={isMuted ? 0 : volume}
                          onChange={(e) => {
                            applyVolumeValue(Number(e.target.value), 1200);
                          }}
                          aria-label="Volume level"
                          data-testid="control-volume-slider"
                          className="h-1 w-20 cursor-pointer accent-[#D51D45]"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() => {
                          if (activeHud === 'brightness') {
                            setActiveHud(null);
                          } else {
                            revealHud('brightness', 2600);
                          }
                        }}
                        onDoubleClick={() =>
                          applyBrightnessValue(DEFAULT_BRIGHTNESS, 1150)
                        }
                        aria-label={`Brightness ${Math.round(brightness * 100)}%`}
                        title="Brightness (slide left side of screen · double-click to reset)"
                        data-testid="brightness-control-button"
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border backdrop-blur-sm transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-[#D51D45] sm:h-9 sm:w-9 ${
                          activeHud === 'brightness' ||
                          Math.abs(brightness - DEFAULT_BRIGHTNESS) > 0.01
                            ? 'border-amber-400/70 bg-amber-500/20 text-amber-300'
                            : 'border-white/15 bg-[#101014]/75 text-[#F4F4F5] hover:border-white/35 hover:bg-[#1B1B23]'
                        }`}
                      >
                        <Sun className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                      </button>

                      <label className="hidden items-center gap-2 lg:flex">
                        <span className="sr-only">Brightness</span>
                        <input
                          type="range"
                          min={MIN_BRIGHTNESS}
                          max={MAX_BRIGHTNESS}
                          step={0.02}
                          value={brightness}
                          onChange={(e) => {
                            applyBrightnessValue(Number(e.target.value), 1200);
                          }}
                          aria-label="Brightness level"
                          data-testid="control-brightness-slider"
                          className="h-1 w-16 cursor-pointer accent-amber-400"
                        />
                      </label>

                      {/* Dynamic "Back to Live" Catch-Up Button (appears only when behind live) */}
                      {isBehindLive && (
                        <button
                          type="button"
                          onClick={handleJumpToLive}
                          data-testid="jump-to-live-button"
                          title="Jump forward to the live broadcast (L)"
                          className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-[#D51D45] px-2 text-[11px] font-semibold text-white transition-colors duration-200 hover:bg-[#F02D58] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:h-9 sm:gap-1.5 sm:px-3 sm:text-xs"
                        >
                          <FastForward className="h-3 w-3 fill-current sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                          <span className="sm:hidden">Live</span>
                          <span className="hidden sm:inline">Back to Live</span>
                          {behindLiveSeconds > 0 && (
                            <span className="hidden font-mono text-[11px] tabular-nums text-white/85 sm:inline">
                              -{behindLiveSeconds}s
                            </span>
                          )}
                        </button>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1 sm:gap-2">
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
                          className={`inline-flex h-8 items-center gap-1 rounded-md border px-2 font-mono text-xs backdrop-blur-sm transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-[#D51D45] sm:h-9 sm:gap-1.5 sm:px-2.5 ${
                            liveTranslate.enabled || activeSubtitleTrack >= 0
                              ? 'border-[#D51D45] bg-[#D51D45] text-white'
                              : 'border-white/15 bg-[#101014]/75 text-[#F4F4F5] hover:border-white/35 hover:bg-[#1B1B23]'
                          }`}
                        >
                          <Subtitles className="h-3.5 w-3.5" aria-hidden="true" />
                          <span className="hidden sm:inline">CC</span>
                        </button>

                        {ccMenuOpen && (
                          <div
                            role="menu"
                            data-testid="cc-menu-popover"
                            className="absolute bottom-11 right-0 z-30 max-h-[340px] w-[290px] overflow-y-auto rounded-lg border border-[#292930] bg-[#101014]/96 p-3.5 text-left text-[#F4F4F5] backdrop-blur-md sm:w-[320px]"
                          >
                            {/* Layer 1: Native Broadcaster HLS Captions */}
                            <div>
                              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#71717A]">
                                Stream Captions
                              </p>
                              <div className="mt-1.5 space-y-0.5">
                                <button
                                  type="button"
                                  role="menuitemradio"
                                  aria-checked={activeSubtitleTrack === -1}
                                  onClick={() => handleSelectSubtitleTrack(-1)}
                                  className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs transition-colors ${
                                    activeSubtitleTrack === -1
                                      ? 'bg-[#D51D45]/20 text-[#F4F4F5]'
                                      : 'text-[#A1A1AA] hover:bg-[#1B1B23] hover:text-[#F4F4F5]'
                                  }`}
                                >
                                  <span>Off</span>
                                  {activeSubtitleTrack === -1 && (
                                    <span className="font-mono text-[11px] text-[#D51D45]">·</span>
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
                                    className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs transition-colors ${
                                      activeSubtitleTrack === track.index
                                        ? 'bg-[#D51D45]/20 text-[#F4F4F5]'
                                        : 'text-[#A1A1AA] hover:bg-[#1B1B23] hover:text-[#F4F4F5]'
                                    }`}
                                  >
                                    <span className="truncate">{track.name}</span>
                                    <span className="font-mono text-[10px] uppercase text-[#71717A]">
                                      {track.lang || ''}
                                    </span>
                                  </button>
                                ))}
                                {subtitleTracks.length === 0 && (
                                  <p className="px-2.5 py-1 text-[11px] text-[#71717A]">
                                    No native subtitle tracks on this stream
                                  </p>
                                )}
                              </div>
                            </div>

                            {/* Layer 2: Local In-Browser Whisper AI Live Translate (Beta) */}
                            <div className="mt-3 border-t border-[#292930] pt-3">
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="flex items-center gap-1.5 text-xs font-medium text-[#F4F4F5]">
                                    <Sparkles
                                      className="h-3.5 w-3.5 text-[#D51D45]"
                                      aria-hidden="true"
                                    />
                                    <span>AI Live Translate (Beta)</span>
                                  </p>
                                  <p className="mt-0.5 text-[11px] text-[#71717A]">
                                    Whisper-tiny · 100% local in browser
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={liveTranslate.enabled}
                                  data-testid="ai-translate-toggle"
                                  onClick={liveTranslate.toggle}
                                  className={`h-7 shrink-0 rounded-md border px-2.5 font-mono text-[11px] font-medium transition-colors ${
                                    liveTranslate.enabled
                                      ? 'border-[#D51D45] bg-[#D51D45] text-white'
                                      : 'border-[#292930] bg-[#17171E] text-[#A1A1AA] hover:border-[#3F3F4A] hover:text-[#F4F4F5]'
                                  }`}
                                >
                                  {liveTranslate.enabled ? 'ON' : 'OFF'}
                                </button>
                              </div>

                              {liveTranslate.enabled &&
                                liveTranslate.status === 'loading-model' && (
                                  <div className="mt-2.5">
                                    <div className="flex items-center justify-between font-mono text-[10px] text-[#A1A1AA]">
                                      <span>Downloading Whisper-tiny</span>
                                      <span>{liveTranslate.modelProgress}%</span>
                                    </div>
                                    <div className="mt-1 h-[2px] w-full rounded-full bg-[#292930]">
                                      <div
                                        className="h-full bg-[#D51D45] transition-all duration-300"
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
                                  <p className="mt-2 font-mono text-[10px] text-[#A1A1AA]">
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
                                  className="mt-2 rounded-md border border-[#292930] bg-[#17171E] px-2.5 py-2 text-[11px] leading-relaxed text-[#F4F4F5]/90"
                                >
                                  {liveTranslate.notice}
                                </p>
                              )}
                            </div>

                            {/* Layer 3: Zero-Code Instant Browser Live Translate Tip */}
                            <div className="mt-3 border-t border-[#292930] pt-2.5">
                              <button
                                type="button"
                                aria-expanded={browserTipOpen}
                                data-testid="browser-live-translate-toggle"
                                onClick={() => setBrowserTipOpen((open) => !open)}
                                className="flex w-full items-center justify-between gap-2 py-0.5 text-left text-[11px] font-medium text-[#A1A1AA] transition-colors hover:text-[#F4F4F5]"
                              >
                                <span>
                                  Instant Browser Live Translate (Chrome / Android)
                                </span>
                                {browserTipOpen ? (
                                  <ChevronDown
                                    className="h-3.5 w-3.5 shrink-0 text-[#71717A]"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <ChevronRight
                                    className="h-3.5 w-3.5 shrink-0 text-[#71717A]"
                                    aria-hidden="true"
                                  />
                                )}
                              </button>
                              {browserTipOpen && (
                                <div
                                  data-testid="browser-live-translate-tip"
                                  className="mt-2 space-y-1.5 rounded-md border border-[#292930] bg-[#17171E] p-2.5 text-[11px] leading-relaxed text-[#A1A1AA]"
                                >
                                  <p>
                                    <span className="font-medium text-[#F4F4F5]">
                                      Desktop (Chrome):
                                    </span>{' '}
                                    Settings → Accessibility → Live Caption → Turn on Live Translate (English)
                                  </p>
                                  <p>
                                    <span className="font-medium text-[#F4F4F5]">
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
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-white/15 bg-[#101014]/75 px-2 font-mono text-xs tabular-nums text-[#F4F4F5] backdrop-blur-sm transition-colors duration-200 hover:border-white/35 hover:bg-[#1B1B23] focus-visible:outline-2 focus-visible:outline-[#D51D45] sm:h-9 sm:gap-1.5 sm:px-2.5"
                        >
                          <SlidersHorizontal
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          <span className="hidden sm:inline">{activeQualityLabel}</span>
                        </button>

                        {qualityMenuOpen && (
                          <div
                            role="menu"
                            className="absolute bottom-11 right-0 z-20 min-w-[128px] rounded-lg border border-[#292930] bg-[#101014]/96 p-1 text-left backdrop-blur-md"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => handleSelectLevel(-1)}
                              className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 font-mono text-xs transition-colors ${
                                currentLevel === -1
                                  ? 'bg-[#D51D45]/20 text-[#F4F4F5]'
                                  : 'text-[#A1A1AA] hover:bg-[#1B1B23] hover:text-[#F4F4F5]'
                              }`}
                            >
                              <span>Auto</span>
                              {currentLevel === -1 && (
                                <span className="text-[#D51D45]">·</span>
                              )}
                            </button>
                            {levels.map((lvl) => (
                              <button
                                key={lvl.index}
                                type="button"
                                role="menuitem"
                                onClick={() => handleSelectLevel(lvl.index)}
                                className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 font-mono text-xs tabular-nums transition-colors ${
                                  currentLevel === lvl.index
                                    ? 'bg-[#D51D45]/20 text-[#F4F4F5]'
                                    : 'text-[#A1A1AA] hover:bg-[#1B1B23] hover:text-[#F4F4F5]'
                                }`}
                              >
                                <span>{lvl.label}</span>
                                {currentLevel === lvl.index && (
                                  <span className="text-[#D51D45]">·</span>
                                )}
                              </button>
                            ))}
                            {levels.length === 0 && (
                              <span className="block px-2.5 py-1.5 text-[11px] text-[#71717A]">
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
                          className="hidden h-9 w-9 items-center justify-center rounded-md border border-white/15 bg-[#101014]/75 text-[#F4F4F5] backdrop-blur-sm transition-colors duration-200 hover:border-white/35 hover:bg-[#1B1B23] focus-visible:outline-2 focus-visible:outline-[#D51D45] sm:flex"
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
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-white/15 bg-[#101014]/75 text-[#F4F4F5] backdrop-blur-sm transition-colors duration-200 hover:border-white/35 hover:bg-[#1B1B23] focus-visible:outline-2 focus-visible:outline-[#D51D45] sm:h-9 sm:w-9"
                      >
                        {isFullscreen ? (
                          <Minimize className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                        ) : (
                          <Maximize className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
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

      {/* TV Channel Tuner Bar: Prev / 3-Digit Direct Dial / Next + Guide or Quick Search */}
      <div
        data-testid="channel-tuner-bar"
        className={`${
          isWatchMode ? 'mt-3.5 w-full' : 'mx-auto mt-4 max-w-5xl'
        } flex flex-col gap-3 rounded-lg border border-[#292930] bg-[#17171E]/85 p-3 sm:flex-row sm:items-center sm:justify-between`}
      >
        {/* Left: Prev Channel + 3-Digit Channel Number Direct Input + Next Channel */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onPrevChannel}
            disabled={!hasPrevChannel || !onPrevChannel}
            data-testid="prev-channel-button"
            aria-label="Previous channel"
            className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-md border border-[#292930] bg-[#101014] px-2.5 text-xs font-medium text-[#F4F4F5] transition-colors duration-200 hover:border-[#3F3F4A] hover:bg-[#1B1B23] disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45]"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Prev</span>
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitChannelDial(dialInput);
            }}
            className="flex items-center overflow-hidden rounded-md border border-[#292930] bg-[#101014] transition-colors focus-within:border-[#D51D45]"
          >
            <span className="flex h-9 items-center border-r border-[#292930] px-2 font-mono text-[11px] font-semibold text-[#D51D45]">
              <Hash className="mr-0.5 h-3 w-3" aria-hidden="true" />
              CH
            </span>
            <label htmlFor="channel-number-tuner" className="sr-only">
              Enter channel number
            </label>
            <input
              id="channel-number-tuner"
              data-testid="channel-number-input"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={5}
              value={dialInput}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '').slice(0, 5);
                setDialInput(digits);
                setDialFeedback(null);
                if (digits.length === 5) {
                  submitChannelDial(digits);
                }
              }}
              placeholder={activeChannelNumberLabel}
              className="h-9 w-20 bg-transparent px-2 text-center font-mono text-xs font-semibold tracking-widest tabular-nums text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!dialInput}
              className="h-9 border-l border-[#292930] px-2.5 text-[11px] font-semibold text-[#A1A1AA] transition-colors hover:bg-[#1B1B23] hover:text-[#F4F4F5] disabled:opacity-40"
            >
              Go
            </button>
          </form>

          <button
            type="button"
            onClick={onNextChannel}
            disabled={!hasNextChannel || !onNextChannel}
            data-testid="next-channel-button"
            aria-label="Next channel"
            className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-md border border-[#292930] bg-[#101014] px-2.5 text-xs font-medium text-[#F4F4F5] transition-colors duration-200 hover:border-[#3F3F4A] hover:bg-[#1B1B23] disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45]"
          >
            <span>Next</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          {dialFeedback && (
            <span
              role="status"
              data-testid="channel-dial-feedback"
              className="text-xs text-[#A1A1AA]"
            >
              {dialFeedback}
            </span>
          )}
        </div>

        {/* Right: Channel Guide & Language/Country Sidebar Toggle in Watch Mode, or Inline Search in Default Mode */}
        {isWatchMode && onToggleSidebar ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onToggleSidebar}
              data-testid="tuner-open-sidebar-button"
              className={`inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-md border px-3 text-xs font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45] ${
                sidebarOpen
                  ? 'border-[#D51D45]/70 bg-[#D51D45]/15 text-[#F4F4F5]'
                  : 'border-[#292930] bg-[#101014] text-[#F4F4F5] hover:border-[#D51D45]/70 hover:bg-[#1B1B23]'
              }`}
            >
              <PanelRightOpen
                className="h-3.5 w-3.5 text-[#D51D45]"
                aria-hidden="true"
              />
              <span>
                {sidebarOpen
                  ? 'Hide Channel Guide'
                  : 'Browse Channels · Languages · Countries'}
              </span>
            </button>
          </div>
        ) : (
          <div className="relative w-full sm:w-80">
            <div className="flex items-center rounded-md border border-[#292930] bg-[#101014] px-2.5 transition-colors focus-within:border-[#D51D45]">
              <Search
                className="pointer-events-none h-3.5 w-3.5 shrink-0 text-[#71717A]"
                aria-hidden="true"
              />
              <label htmlFor="player-quick-search" className="sr-only">
                Search any channel by name, language, or 3-digit number
              </label>
              <input
                id="player-quick-search"
                data-testid="player-quick-search"
                type="search"
                value={quickSearch}
                onFocus={() => setQuickSearchOpen(true)}
                onBlur={() => {
                  window.setTimeout(() => setQuickSearchOpen(false), 160);
                }}
                onChange={(e) => {
                  setQuickSearch(e.target.value);
                  setQuickSearchOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && quickSearchResults.length > 0 && onSelectChannel) {
                    e.preventDefault();
                    onSelectChannel(quickSearchResults[0]);
                    setQuickSearch('');
                    setQuickSearchOpen(false);
                  } else if (e.key === 'Escape') {
                    setQuickSearchOpen(false);
                  }
                }}
                placeholder="Find channel, language, or #101..."
                className="h-9 w-full bg-transparent px-2 text-xs text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none"
              />
              {quickSearch && (
                <button
                  type="button"
                  onClick={() => setQuickSearch('')}
                  aria-label="Clear quick channel search"
                  className="flex h-6 w-6 items-center justify-center rounded text-[#71717A] hover:text-[#F4F4F5]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {quickSearchOpen && quickSearch.trim().length > 0 && (
              <div
                role="listbox"
                aria-label="Quick channel matches"
                data-testid="player-quick-search-results"
                className="absolute left-0 right-0 top-11 z-40 max-h-72 overflow-y-auto rounded-lg border border-[#292930] bg-[#101014] p-1 shadow-2xl shadow-black/80"
              >
                {quickSearchResults.length === 0 ? (
                  <p className="px-3 py-2.5 text-xs text-[#71717A]">
                    No channels match &ldquo;{quickSearch.trim()}&rdquo;
                  </p>
                ) : (
                  quickSearchResults.map((item) => {
                    const itemNum = formatChannelNumber(item.channelNumber);
                    const itemLang = resolveChannelLanguage(item);
                    const isCurrent = item.id === channel.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={isCurrent}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          onSelectChannel?.(item);
                          setQuickSearch('');
                          setQuickSearchOpen(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors ${
                          isCurrent
                            ? 'bg-[#D51D45]/15 text-white'
                            : 'text-[#F4F4F5] hover:bg-[#1B1B23]'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="font-mono text-xs font-semibold tabular-nums text-[#D51D45]">
                            {itemNum}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-[#F4F4F5]">
                              {item.name}
                            </p>
                            <p className="truncate text-[11px] text-[#71717A]">
                              {item.category} · {itemLang}
                            </p>
                          </div>
                        </div>
                        {isCurrent && (
                          <span className="font-mono shrink-0 text-[10px] uppercase text-[#D51D45]">
                            Live
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Cinematic Stage Info & 3-Stage Manual Source Switcher Row */}
      <div
        className={`${
          isWatchMode ? 'mt-4 w-full' : 'mx-auto mt-5 max-w-5xl'
        } flex flex-col justify-between gap-4 border-b border-[#292930] pb-4 sm:flex-row sm:items-end`}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA]">
            <span className="font-mono font-semibold tabular-nums text-[#F4F4F5]">
              CH {activeChannelNumberLabel}
            </span>
            <span aria-hidden="true" className="text-[#71717A]">·</span>
            <span>{channel.category}</span>
            <span aria-hidden="true" className="text-[#71717A]">·</span>
            <span>{activeChannelLanguage}</span>
            {channel.network && (
              <>
                <span aria-hidden="true" className="text-[#71717A]">·</span>
                <span className="truncate">{channel.network}</span>
              </>
            )}
            <span aria-hidden="true" className="text-[#71717A]">·</span>
            {isBehindLive ? (
              <button
                type="button"
                onClick={handleJumpToLive}
                className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#D51D45] underline-offset-2 hover:text-[#F02D58] hover:underline"
              >
                <FastForward className="h-3 w-3 fill-current" aria-hidden="true" />
                <span>Jump to Live (-{behindLiveSeconds}s)</span>
              </button>
            ) : (
              <span
                className={`font-mono text-[11px] font-medium uppercase tracking-wider ${
                  phase === 'playing' || phase === 'fallback'
                    ? 'text-[#D51D45]'
                    : 'text-[#A1A1AA]'
                }`}
              >
                {signalLost || phase === 'error'
                  ? 'No Signal'
                  : phase === 'loading'
                    ? 'Tuning'
                    : 'Live'}
              </span>
            )}
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-3">
            <h2
              data-testid="player-channel-title"
              className="font-display text-2xl font-bold tracking-[-0.015em] text-[#F4F4F5] sm:text-3xl"
            >
              {channel.name}
            </h2>
            <span
              data-testid="active-source-tag"
              className="inline-block rounded-md border border-[#292930] bg-[#17171E] px-2.5 py-0.5 font-mono text-[11px] font-medium tracking-wide text-[#A1A1AA]"
            >
              {activeSourceLabel}
            </span>
          </div>

          {channel.description && (
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[#A1A1AA]">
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
              className="flex items-center gap-2.5 border-r border-[#292930] pr-4 text-xs sm:gap-3 sm:pr-5"
            >
              {switcherModes.map((item, idx) => (
                <div key={item.mode} className="flex items-center gap-2.5 sm:gap-3">
                  {idx > 0 && (
                    <span aria-hidden="true" className="text-[#292930]">
                      |
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleManualSourceSwitch(item.mode)}
                    aria-pressed={sourceMode === item.mode}
                    className={`relative whitespace-nowrap py-1 font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D51D45] ${
                      sourceMode === item.mode
                        ? 'text-[#F4F4F5]'
                        : 'text-[#71717A] hover:text-[#F4F4F5]'
                    }`}
                  >
                    {item.label}
                    <span
                      className={`absolute bottom-0 left-0 right-0 h-[2px] bg-[#D51D45] transition-transform duration-200 ${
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
            className={`inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-md border px-3.5 text-xs font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45] ${
              isFavorite
                ? 'border-[#D51D45]/60 bg-[#D51D45]/15 text-[#F4F4F5]'
                : 'border-[#292930] bg-[#17171E] text-[#F4F4F5] hover:border-[#3F3F4A] hover:bg-[#1B1B23]'
            }`}
          >
            <Star
              className={`h-3.5 w-3.5 ${isFavorite ? 'fill-[#D51D45] text-[#D51D45]' : 'text-[#A1A1AA]'}`}
              aria-hidden="true"
            />
            <span>{isFavorite ? 'Favorited' : 'Save Channel'}</span>
          </button>
        </div>
      </div>

      {/* Connection Mode + Diagnostic Status Line + Quick Retry + Shortcut Legend */}
      <div
        className={`${
          isWatchMode ? 'mt-3 w-full' : 'mx-auto mt-3 max-w-5xl'
        } flex flex-wrap items-center justify-between gap-2 text-xs text-[#71717A]`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <span
            data-testid="player-connection-mode"
            className="font-mono text-[11px] text-[#A1A1AA]"
          >
            {getPlayerModeDescription(sourceMode, relayKind, channel.fallback)}
          </span>
          {diagnosticMsg && (
            <p
              role="status"
              aria-live="polite"
              data-testid="player-status-notice"
              className="text-xs text-[#A1A1AA]"
            >
              {diagnosticMsg}
            </p>
          )}
          {diagnosticMsg && hasHls && sourceMode === 'fallback' && (
            <button
              type="button"
              onClick={handleRetryStream}
              className="inline-flex items-center gap-1 font-medium text-[#D51D45] underline-offset-4 transition-colors hover:text-[#F02D58] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45]"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Retry Stream</span>
            </button>
          )}
        </div>

        <span className="hidden font-mono text-[11px] text-[#71717A] lg:inline">
          {isWatchMode
            ? '0-9 dial · P/N prev/next · G guide · Space pause · L live · F fullscreen'
            : '0-9 dial · P/N prev/next · Space pause · L live · F fullscreen'}
        </span>
      </div>
    </section>
  );
}
