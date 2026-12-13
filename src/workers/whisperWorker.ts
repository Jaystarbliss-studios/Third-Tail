import {
  env,
  pipeline,
  type AutomaticSpeechRecognitionPipeline,
} from '@huggingface/transformers';
import { cleanWhisperCaption } from '../lib/audioResampler';

// Never attempt local filesystem lookups in browser worker
env.allowLocalModels = false;
env.useBrowserCache = true;

const MODEL_ID = 'Xenova/whisper-tiny';

type WorkerIncomingMessage =
  | { type: 'load' }
  | { type: 'transcribe'; audio: Float32Array; seq: number };

type WorkerOutgoingMessage =
  | { type: 'status'; status: 'loading' | 'ready' | 'error'; backend?: 'webgpu' | 'wasm'; message?: string }
  | { type: 'progress'; progress: number; file?: string }
  | { type: 'caption'; text: string; seq: number };

let transcriber: AutomaticSpeechRecognitionPipeline | null = null;
let loadPromise: Promise<AutomaticSpeechRecognitionPipeline> | null = null;
let activeBackend: 'webgpu' | 'wasm' = 'wasm';
let isInferring = false;

function post(msg: WorkerOutgoingMessage) {
  self.postMessage(msg);
}

async function detectWebGpuSupport(): Promise<boolean> {
  try {
    const nav = self.navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown | null> };
    };
    if (!nav?.gpu) return false;
    const adapter = await nav.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function ensureModelLoaded(): Promise<AutomaticSpeechRecognitionPipeline> {
  if (transcriber) return transcriber;
  if (loadPromise) return loadPromise;

  post({ type: 'status', status: 'loading' });

  const fileProgress = new Map<string, number>();

  const progressCallback = (info: Record<string, unknown>) => {
    const file = typeof info.file === 'string' ? info.file : 'model';
    if (info.status === 'progress' && typeof info.progress === 'number') {
      fileProgress.set(file, Math.max(0, Math.min(100, info.progress)));
      let sum = 0;
      for (const val of fileProgress.values()) sum += val;
      const avg = Math.round(sum / Math.max(1, fileProgress.size));
      post({ type: 'progress', progress: avg, file });
    } else if (info.status === 'done') {
      fileProgress.set(file, 100);
      let sum = 0;
      for (const val of fileProgress.values()) sum += val;
      const avg = Math.round(sum / Math.max(1, fileProgress.size));
      post({ type: 'progress', progress: avg, file });
    }
  };

  loadPromise = (async () => {
    const canWebGpu = await detectWebGpuSupport();

    if (canWebGpu) {
      try {
        const instance = (await pipeline(
          'automatic-speech-recognition',
          MODEL_ID,
          {
            device: 'webgpu',
            dtype: 'fp16',
            progress_callback: progressCallback,
          },
        )) as unknown as AutomaticSpeechRecognitionPipeline;
        transcriber = instance;
        activeBackend = 'webgpu';
        post({ type: 'progress', progress: 100 });
        post({ type: 'status', status: 'ready', backend: 'webgpu' });
        return instance;
      } catch {
        // Fall through cleanly to quantized WASM backend
      }
    }

    const instance = (await pipeline(
      'automatic-speech-recognition',
      MODEL_ID,
      {
        device: 'wasm',
        dtype: 'q8',
        progress_callback: progressCallback,
      },
    )) as unknown as AutomaticSpeechRecognitionPipeline;

    transcriber = instance;
    activeBackend = 'wasm';
    post({ type: 'progress', progress: 100 });
    post({ type: 'status', status: 'ready', backend: 'wasm' });
    return instance;
  })().catch((err) => {
    loadPromise = null;
    const message =
      err instanceof Error ? err.message : 'Could not initialize Whisper model.';
    post({ type: 'status', status: 'error', message });
    throw err;
  });

  return loadPromise;
}

self.addEventListener('message', async (event: MessageEvent<WorkerIncomingMessage>) => {
  const data = event.data;
  if (!data) return;

  if (data.type === 'load') {
    try {
      await ensureModelLoaded();
    } catch {
      // Error already posted to main thread
    }
    return;
  }

  if (data.type === 'transcribe') {
    if (isInferring) {
      // Drop overlapping chunk so live stream captions never fall behind
      return;
    }

    isInferring = true;
    try {
      const model = await ensureModelLoaded();
      const output = await model(data.audio, {
        task: 'translate',
        return_timestamps: false,
      });

      const rawText = Array.isArray(output)
        ? output.map((o) => o?.text ?? '').join(' ')
        : (output as { text?: string })?.text ?? '';

      const cleaned = cleanWhisperCaption(rawText);
      if (cleaned) {
        post({ type: 'caption', text: cleaned, seq: data.seq });
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Whisper inference failed.';
      post({
        type: 'status',
        status: 'error',
        backend: activeBackend,
        message,
      });
    } finally {
      isInferring = false;
    }
  }
});
