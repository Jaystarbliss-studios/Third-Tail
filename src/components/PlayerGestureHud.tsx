import { useRef } from 'react';
import { Sun, Volume1, Volume2, VolumeX } from 'lucide-react';
import {
  brightnessToFillRatio,
  clampVolume,
  fillRatioToBrightness,
  type GestureControlKind,
} from '../lib/playerGestures';

interface PlayerGestureHudProps {
  activeKind: GestureControlKind | null;
  volume: number;
  isMuted: boolean;
  brightness: number;
  onChangeVolume: (nextVolume: number) => void;
  onChangeBrightness: (nextBrightness: number) => void;
  onDragStateChange?: (dragging: boolean) => void;
}

/**
 * Floating vertical media-player HUD widget for Volume (right side) and Brightness (left side).
 * Appears smoothly during screen-edge vertical swipes or direct slider interaction,
 * supports direct vertical dragging on the bar itself, and fades away automatically once idle.
 */
export function PlayerGestureHud({
  activeKind,
  volume,
  isMuted,
  brightness,
  onChangeVolume,
  onChangeBrightness,
  onDragStateChange,
}: PlayerGestureHudProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingPointerRef = useRef<number | null>(null);

  if (!activeKind) {
    return null;
  }

  const isVolume = activeKind === 'volume';
  const effectiveVolume = isMuted ? 0 : clampVolume(volume);
  const fillRatio = isVolume
    ? effectiveVolume
    : brightnessToFillRatio(brightness);
  const fillPercent = Math.round(fillRatio * 100);
  const displayPercent = isVolume
    ? Math.round(effectiveVolume * 100)
    : Math.round(brightness * 100);

  const updateFromClientY = (clientY: number) => {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    if (rect.height <= 0) return;
    const ratio = Math.max(
      0,
      Math.min(1, (rect.bottom - clientY) / rect.height),
    );
    if (isVolume) {
      onChangeVolume(clampVolume(ratio));
    } else {
      onChangeBrightness(fillRatioToBrightness(ratio));
    }
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    draggingPointerRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer capture error
    }
    onDragStateChange?.(true);
    updateFromClientY(e.clientY);
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingPointerRef.current !== e.pointerId) return;
    e.stopPropagation();
    updateFromClientY(e.clientY);
  };

  const handleTrackPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingPointerRef.current !== e.pointerId) return;
    e.stopPropagation();
    draggingPointerRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }
    onDragStateChange?.(false);
  };

  return (
    <div
      data-gesture-hud="true"
      data-testid={isVolume ? 'volume-gesture-hud' : 'brightness-gesture-hud'}
      role="status"
      aria-live="polite"
      className={`absolute top-[42%] z-30 flex -translate-y-1/2 flex-col items-center gap-1.5 rounded-xl border border-white/15 bg-[#0B0B0F]/86 px-2 py-2 text-[#F4F4F5] shadow-2xl shadow-black/70 backdrop-blur-md transition-opacity duration-200 select-none sm:top-1/2 sm:gap-2.5 sm:rounded-2xl sm:px-3 sm:py-3.5 ${
        isVolume ? 'right-2.5 sm:right-6' : 'left-2.5 sm:left-6'
      }`}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Top icon */}
      <div
        className={`flex h-4 w-4 items-center justify-center sm:h-6 sm:w-6 ${
          isVolume ? 'text-[#D51D45]' : 'text-amber-400'
        }`}
      >
        {isVolume ? (
          effectiveVolume === 0 ? (
            <VolumeX className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
          ) : effectiveVolume < 0.5 ? (
            <Volume1 className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
          ) : (
            <Volume2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
          )
        ) : (
          <Sun className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
        )}
      </div>

      {/* Interactive vertical slider track */}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={isVolume ? 'Volume slider' : 'Brightness slider'}
        aria-orientation="vertical"
        aria-valuemin={isVolume ? 0 : 20}
        aria-valuemax={isVolume ? 100 : 140}
        aria-valuenow={displayPercent}
        data-testid={isVolume ? 'volume-hud-slider' : 'brightness-hud-slider'}
        onPointerDown={handleTrackPointerDown}
        onPointerMove={handleTrackPointerMove}
        onPointerUp={handleTrackPointerEnd}
        onPointerCancel={handleTrackPointerEnd}
        className="relative flex h-20 w-6 cursor-ns-resize touch-none items-center justify-center sm:h-36 sm:w-7"
      >
        <div className="relative h-full w-1.5 overflow-hidden rounded-full bg-white/18">
          <div
            className={`absolute inset-x-0 bottom-0 rounded-full transition-[height] duration-75 ${
              isVolume
                ? 'bg-gradient-to-t from-[#D51D45] to-[#FF4772]'
                : 'bg-gradient-to-t from-amber-500 to-amber-300'
            }`}
            style={{ height: `${fillPercent}%` }}
          />
        </div>
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-1/2 h-3 w-3 -translate-x-1/2 translate-y-1/2 rounded-full border-2 border-[#0B0B0F] shadow-md transition-[bottom] duration-75 sm:h-3.5 sm:w-3.5 ${
            isVolume ? 'bg-white' : 'bg-amber-200'
          }`}
          style={{ bottom: `${fillPercent}%` }}
        />
      </div>

      {/* Percentage label */}
      <span
        data-testid={isVolume ? 'volume-hud-value' : 'brightness-hud-value'}
        className="font-mono text-[10px] font-semibold tabular-nums text-[#F4F4F5] sm:text-[11px]"
      >
        {displayPercent}%
      </span>
    </div>
  );
}
