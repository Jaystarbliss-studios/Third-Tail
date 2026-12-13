export const WHISPER_TARGET_SAMPLE_RATE = 16_000;

/**
 * Downsamples mono PCM audio from `sourceSampleRate` (typically 44.1kHz or 48kHz)
 * to 16kHz mono Float32Array via linear interpolation for Whisper inference.
 */
export function resampleTo16kMono(
  input: Float32Array,
  sourceSampleRate: number,
  targetSampleRate: number = WHISPER_TARGET_SAMPLE_RATE,
): Float32Array {
  if (input.length === 0 || sourceSampleRate <= 0) {
    return new Float32Array(0);
  }
  if (sourceSampleRate === targetSampleRate) {
    return new Float32Array(input);
  }

  const ratio = sourceSampleRate / targetSampleRate;
  const outputLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(outputLength);

  for (let i = 0; i < outputLength; i++) {
    const srcIndex = i * ratio;
    const low = Math.floor(srcIndex);
    const high = Math.min(low + 1, input.length - 1);
    const weight = srcIndex - low;
    output[i] = input[low] * (1 - weight) + input[high] * weight;
  }

  return output;
}

/**
 * Computes root-mean-square energy of a PCM buffer so silent windows
 * are skipped instead of triggering Whisper hallucinations.
 */
export function computeRmsEnergy(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSquares = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    sumSquares += v * v;
  }
  return Math.sqrt(sumSquares / samples.length);
}

/**
 * Detects strictly zeroed PCM output emitted by browsers when a cross-origin
 * media stream lacks CORS headers and Web Audio API silences capture.
 */
export function isAllZeroPcm(samples: Float32Array): boolean {
  if (samples.length === 0) return true;
  for (let i = 0; i < samples.length; i++) {
    if (samples[i] !== 0) return false;
  }
  return true;
}

const NOISE_ARTIFACT_PATTERN =
  /^\s*(\[[^\]]*\]|\([^)]*\)|♪+|music|applause|silence|blank_audio)\s*$/i;

/**
 * Strips common Whisper silence/noise tokens and collapses whitespace
 * so live captions stay clean and readable.
 */
export function cleanWhisperCaption(rawText: string): string {
  if (!rawText) return '';
  const cleaned = rawText
    .replace(/\[BLANK_AUDIO\]/gi, '')
    .replace(/\[MUSIC\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || NOISE_ARTIFACT_PATTERN.test(cleaned)) {
    return '';
  }
  return cleaned;
}

/**
 * Finds the best English native HLS subtitle track index (`en` / `eng` / `english`),
 * returning -1 when no English subtitle track is present.
 */
export function findEnglishSubtitleTrackIndex(
  tracks: Array<{ lang?: string; name?: string }>,
): number {
  if (!Array.isArray(tracks) || tracks.length === 0) return -1;

  for (let i = 0; i < tracks.length; i++) {
    const lang = (tracks[i]?.lang ?? '').trim().toLowerCase();
    if (
      lang === 'en' ||
      lang === 'eng' ||
      lang.startsWith('en-') ||
      lang.startsWith('en_')
    ) {
      return i;
    }
  }

  for (let i = 0; i < tracks.length; i++) {
    const name = (tracks[i]?.name ?? '').trim().toLowerCase();
    if (/\benglish\b|\beng\b/.test(name)) {
      return i;
    }
  }

  return -1;
}
