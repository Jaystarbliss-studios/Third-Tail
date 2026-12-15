/**
 * Pure media-player gesture math and mobile landscape orientation lock utilities.
 * Decoupled from React/DOM so swipe sensitivity, clamping, and orientation lock fallbacks
 * can be deterministically unit-tested.
 */

export type GestureControlKind = 'brightness' | 'volume';

export const MIN_BRIGHTNESS = 0.2; // 20% minimum dim (still legible, never black-locked)
export const MAX_BRIGHTNESS = 1.4; // 140% brightness boost for dark broadcasts
export const DEFAULT_BRIGHTNESS = 1.0; // 100% normal
export const GESTURE_ACTIVATION_PX = 12;

export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0.85;
  return Math.max(0, Math.min(1, Math.round(value * 100) / 100));
}

export function clampBrightness(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_BRIGHTNESS;
  return Math.max(
    MIN_BRIGHTNESS,
    Math.min(MAX_BRIGHTNESS, Math.round(value * 100) / 100),
  );
}

/**
 * Determines whether a vertical drag gesture started on the left (brightness)
 * or right (volume) half of the video stage.
 */
export function resolveGestureSide(
  clientX: number,
  rect: { left: number; width: number },
): GestureControlKind {
  if (rect.width <= 0) return 'volume';
  const relativeX = (clientX - rect.left) / rect.width;
  return relativeX < 0.5 ? 'brightness' : 'volume';
}

/**
 * Converts a vertical drag offset (startY - currentY, positive when sliding UP)
 * into a new clamped volume or brightness value.
 * Full 0->100% sweep takes ~65% of the player stage height (min 150px) so one comfortable
 * thumb swipe covers the full range smoothly.
 */
export function computeGestureTargetValue(params: {
  kind: GestureControlKind;
  startValue: number;
  startY: number;
  currentY: number;
  stageHeight: number;
}): number {
  const { kind, startValue, startY, currentY, stageHeight } = params;
  const travelPx = Math.max(150, stageHeight * 0.65);
  const deltaRatio = (startY - currentY) / travelPx;

  if (kind === 'volume') {
    return clampVolume(startValue + deltaRatio);
  }
  const range = MAX_BRIGHTNESS - MIN_BRIGHTNESS;
  return clampBrightness(startValue + deltaRatio * range);
}

/**
 * Maps brightness [MIN_BRIGHTNESS..MAX_BRIGHTNESS] into a 0..1 fill ratio for vertical bars.
 */
export function brightnessToFillRatio(brightness: number): number {
  const clamped = clampBrightness(brightness);
  return (clamped - MIN_BRIGHTNESS) / (MAX_BRIGHTNESS - MIN_BRIGHTNESS);
}

/**
 * Maps a normalized 0..1 vertical bar ratio back into a clamped brightness value.
 */
export function fillRatioToBrightness(ratio: number): number {
  const clampedRatio = Math.max(0, Math.min(1, ratio));
  return clampBrightness(
    MIN_BRIGHTNESS + clampedRatio * (MAX_BRIGHTNESS - MIN_BRIGHTNESS),
  );
}

export interface ScreenOrientationLike {
  lock?: (orientation: string) => Promise<void>;
  unlock?: () => void;
}

export interface OrientationHostLike {
  orientation?: ScreenOrientationLike;
}

/**
 * Detects whether the active device is a mobile/Android phone or touch handset
 * where fullscreen video should auto-rotate to landscape.
 */
export function isMobileFullscreenDevice(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  maxTouchPoints: number = typeof navigator !== 'undefined'
    ? navigator.maxTouchPoints || 0
    : 0,
  viewportShortSide: number = typeof window !== 'undefined'
    ? Math.min(window.innerWidth, window.innerHeight)
    : 1024,
): boolean {
  const ua = userAgent.toLowerCase();
  if (/android|mobile|iphone|ipod|ipad|silk|kindle|opera mini/i.test(ua)) {
    return true;
  }
  return maxTouchPoints > 0 && viewportShortSide <= 900;
}

/**
 * Locks screen orientation to landscape on Android / supported mobile browsers.
 * Tries 'landscape' first, then 'landscape-primary' as fallback.
 * Never throws on desktop browsers or iOS where Screen Orientation lock is unsupported.
 */
export async function lockLandscapeOrientation(
  screenObj: OrientationHostLike | undefined = typeof screen !== 'undefined'
    ? (screen as unknown as OrientationHostLike)
    : undefined,
): Promise<boolean> {
  const orientation = screenObj?.orientation;
  const lockFn = orientation?.lock;
  if (!orientation || typeof lockFn !== 'function') return false;

  try {
    await lockFn.call(orientation, 'landscape');
    return true;
  } catch {
    try {
      await lockFn.call(orientation, 'landscape-primary');
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * Releases screen orientation lock cleanly when exiting fullscreen.
 */
export function unlockScreenOrientation(
  screenObj: OrientationHostLike | undefined = typeof screen !== 'undefined'
    ? (screen as unknown as OrientationHostLike)
    : undefined,
): boolean {
  const orientation = screenObj?.orientation;
  const unlockFn = orientation?.unlock;
  if (!orientation || typeof unlockFn !== 'function') return false;
  try {
    unlockFn.call(orientation);
    return true;
  } catch {
    return false;
  }
}
