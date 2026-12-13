import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { PlayerSourceMode } from '../types/channel';
import {
  computeRmsEnergy,
  isAllZeroPcm,
  resampleTo16kMono,
} from '../lib/audioResampler';

const CAPTURE_WINDOW_SECONDS = 5;
const MIN_RMS_SPEECH_THRESHOLD = 0.0025;
const CORS_BLOCKED_NOTICE =
  'This stream blocks audio capture. Enable the Cloudflare Worker proxy or use Browser Live Translate below.';

export type LiveTranslateStatus =
  | 'idle'
  | 'loading-model'
  | 'listening'
  | 'translating'
  | 'cors-blocked'
  | 'error';

interface AudioNodeCacheEntry {
  ctx: AudioContext;
  source: MediaElementAudioSourceNode;
}

// Per-element WeakMap so toggling AI Live Translate ON/OFF or switching channels
// never throws InvalidStateError from calling createMediaElementSource twice.
const mediaSourceCache = new WeakMap<HTMLVideoElement, AudioNodeCacheEntry>();

interface UseLiveTranslateParams {
  videoRef: RefObject<HTMLVideoElement | null>;
  channelId: string;
  isHlsStage: boolean;
  sourceMode: PlayerSourceMode;
  proxyBaseUrl: string | null;
  onSwitchToProxy: () => void;
}

export interface UseLiveTranslateResult {
  enabled: boolean;
  status: LiveTranslateStatus;
  modelProgress: number;
  backend: 'webgpu' | 'wasm' | null;
  captionText: string;
  notice: string | null;
  toggle: () => void;
  disable: () => void;
}

export function useLiveTranslate({
  videoRef,
  channelId,
  isHlsStage,
  sourceMode,
  proxyBaseUrl,
  onSwitchToProxy,
}: UseLiveTranslateParams): UseLiveTranslateResult {
  const [enabled, setEnabled] = useState(false);
  const [status, setStatus] = useState<LiveTranslateStatus>('idle');
  const [modelProgress, setModelProgress] = useState(0);
  const [backend, setBackend] = useState<'webgpu' | 'wasm' | null>(null);
  const [captionText, setCaptionText] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const modelReadyRef = useRef(false);
  const seqRef = useRef(0);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const corsProxyAttemptedRef = useRef<string | null>(null);
  const captionClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearCaptionTimer = useCallback(() => {
    if (captionClearTimerRef.current) {
      clearTimeout(captionClearTimerRef.current);
      captionClearTimerRef.current = null;
    }
  }, []);

  const disconnectAudioGraph = useCallback(() => {
    if (processorRef.current) {
      try {
        processorRef.current.onaudioprocess = null;
        processorRef.current.disconnect();
      } catch {
        // Ignore teardown errors
      }
      processorRef.current = null;
    }
    if (silentGainRef.current) {
      try {
        silentGainRef.current.disconnect();
      } catch {
        // Ignore teardown errors
      }
      silentGainRef.current = null;
    }
  }, []);

  const disable = useCallback(() => {
    setEnabled(false);
    setStatus('idle');
    setCaptionText('');
    setNotice(null);
    clearCaptionTimer();
    disconnectAudioGraph();
  }, [clearCaptionTimer, disconnectAudioGraph]);

  const toggle = useCallback(() => {
    setEnabled((prev) => {
      if (prev) {
        setStatus('idle');
        setCaptionText('');
        setNotice(null);
        clearCaptionTimer();
        disconnectAudioGraph();
        return false;
      }
      setNotice(null);
      setCaptionText('');
      return true;
    });
  }, [clearCaptionTimer, disconnectAudioGraph]);

  // Reset capture & captions cleanly when switching channels or leaving HLS mode
  useEffect(() => {
    corsProxyAttemptedRef.current = null;
    disable();
  }, [channelId, isHlsStage, disable]);

  // Terminate Whisper Web Worker cleanly on unmount
  useEffect(() => {
    return () => {
      clearCaptionTimer();
      disconnectAudioGraph();
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, [clearCaptionTimer, disconnectAudioGraph]);

  // Main Web Audio capture + Whisper Worker effect
  useEffect(() => {
    if (!enabled || !isHlsStage) {
      disconnectAudioGraph();
      return;
    }

    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    seqRef.current += 1;
    const activeSeq = seqRef.current;

    // Spin up dedicated Whisper Web Worker lazily on first toggle
    if (!workerRef.current) {
      try {
        workerRef.current = new Worker(
          new URL('../workers/whisperWorker.ts', import.meta.url),
          { type: 'module' },
        );
      } catch {
        setStatus('error');
        setNotice('Web Workers are unavailable in this browser environment.');
        setEnabled(false);
        return;
      }
    }

    const worker = workerRef.current;

    const handleWorkerMessage = (
      event: MessageEvent<{
        type: 'status' | 'progress' | 'caption';
        status?: 'loading' | 'ready' | 'error';
        backend?: 'webgpu' | 'wasm';
        progress?: number;
        text?: string;
        seq?: number;
        message?: string;
      }>,
    ) => {
      if (cancelled) return;
      const msg = event.data;
      if (!msg) return;

      if (msg.type === 'progress' && typeof msg.progress === 'number') {
        setModelProgress(msg.progress);
      } else if (msg.type === 'status') {
        if (msg.status === 'loading') {
          modelReadyRef.current = false;
          setStatus('loading-model');
        } else if (msg.status === 'ready') {
          modelReadyRef.current = true;
          if (msg.backend) setBackend(msg.backend);
          setModelProgress(100);
          setStatus('listening');
        } else if (msg.status === 'error') {
          setStatus('error');
          setNotice(msg.message || 'Unable to run local Whisper translation.');
        }
      } else if (msg.type === 'caption' && msg.text && msg.seq === activeSeq) {
        setStatus('translating');
        setCaptionText(msg.text);
        clearCaptionTimer();
        captionClearTimerRef.current = setTimeout(() => {
          if (!cancelled) setCaptionText('');
        }, 10_000);
      }
    };

    worker.addEventListener('message', handleWorkerMessage);

    if (!modelReadyRef.current) {
      setStatus('loading-model');
      worker.postMessage({ type: 'load' });
    } else {
      setStatus('listening');
    }

    // Set up (or reuse) Web Audio graph for this <video> element
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;

    if (!AudioCtx) {
      setStatus('error');
      setNotice('Web Audio API is not supported in this browser.');
      return () => {
        cancelled = true;
        worker.removeEventListener('message', handleWorkerMessage);
      };
    }

    let entry = mediaSourceCache.get(video);
    if (!entry) {
      try {
        const ctx = new AudioCtx();
        const source = ctx.createMediaElementSource(video);
        // Always keep audible playback routed cleanly to speakers
        source.connect(ctx.destination);
        entry = { ctx, source };
        mediaSourceCache.set(video, entry);
      } catch {
        setStatus('cors-blocked');
        setNotice(CORS_BLOCKED_NOTICE);
        return () => {
          cancelled = true;
          worker.removeEventListener('message', handleWorkerMessage);
        };
      }
    }

    const { ctx, source } = entry;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const bufferSize = 4096;
    const processor = ctx.createScriptProcessor(bufferSize, 2, 1);
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(ctx.destination);

    processorRef.current = processor;
    silentGainRef.current = silentGain;

    const sampleRate = ctx.sampleRate || 48_000;
    const targetSamples = Math.round(sampleRate * CAPTURE_WINDOW_SECONDS);
    let pcmChunks: Float32Array[] = [];
    let collectedSamples = 0;
    let silentCorsWindows = 0;

    processor.onaudioprocess = (audioEvent) => {
      if (cancelled) return;
      if (video.paused || video.readyState < 2) return;

      const inputBuffer = audioEvent.inputBuffer;
      const ch0 = inputBuffer.getChannelData(0);
      const ch1 =
        inputBuffer.numberOfChannels > 1 ? inputBuffer.getChannelData(1) : null;

      // Downmix stereo to mono cleanly
      const mono = new Float32Array(ch0.length);
      if (ch1) {
        for (let i = 0; i < ch0.length; i++) {
          mono[i] = (ch0[i] + ch1[i]) * 0.5;
        }
      } else {
        mono.set(ch0);
      }

      pcmChunks.push(mono);
      collectedSamples += mono.length;

      if (collectedSamples < targetSamples) return;

      // Combine the 5-second window
      const windowPcm = new Float32Array(collectedSamples);
      let offset = 0;
      for (const chunk of pcmChunks) {
        windowPcm.set(chunk, offset);
        offset += chunk.length;
      }
      pcmChunks = [];
      collectedSamples = 0;

      // CORS-tainted stream check: browsers zero out Web Audio PCM when a
      // cross-origin video plays without valid CORS headers.
      if (isAllZeroPcm(windowPcm)) {
        if (!video.muted && video.volume > 0) {
          silentCorsWindows += 1;
          if (silentCorsWindows >= 1) {
            if (
              sourceMode === 'direct' &&
              proxyBaseUrl &&
              corsProxyAttemptedRef.current !== channelId
            ) {
              corsProxyAttemptedRef.current = channelId;
              setNotice(
                'Direct stream blocked audio capture — switching to Cloudflare CORS relay...',
              );
              onSwitchToProxy();
            } else {
              setStatus('cors-blocked');
              setNotice(CORS_BLOCKED_NOTICE);
              disconnectAudioGraph();
            }
          }
        }
        return;
      }

      silentCorsWindows = 0;

      if (!modelReadyRef.current) return;

      const rms = computeRmsEnergy(windowPcm);
      if (rms < MIN_RMS_SPEECH_THRESHOLD) {
        return;
      }

      const resampled = resampleTo16kMono(windowPcm, sampleRate);
      if (resampled.length > 0 && workerRef.current) {
        workerRef.current.postMessage(
          { type: 'transcribe', audio: resampled, seq: activeSeq },
          [resampled.buffer],
        );
      }
    };

    return () => {
      cancelled = true;
      worker.removeEventListener('message', handleWorkerMessage);
      disconnectAudioGraph();
    };
  }, [
    enabled,
    isHlsStage,
    sourceMode,
    proxyBaseUrl,
    channelId,
    videoRef,
    onSwitchToProxy,
    clearCaptionTimer,
    disconnectAudioGraph,
  ]);

  return {
    enabled,
    status,
    modelProgress,
    backend,
    captionText,
    notice,
    toggle,
    disable,
  };
}
