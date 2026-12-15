import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BRIGHTNESS,
  MAX_BRIGHTNESS,
  MIN_BRIGHTNESS,
  brightnessToFillRatio,
  clampBrightness,
  clampVolume,
  computeGestureTargetValue,
  fillRatioToBrightness,
  isMobileFullscreenDevice,
  lockLandscapeOrientation,
  resolveGestureSide,
  unlockScreenOrientation,
} from './playerGestures';

test('resolveGestureSide maps left half to brightness and right half to volume', () => {
  const rect = { left: 100, width: 800 };
  assert.equal(resolveGestureSide(250, rect), 'brightness');
  assert.equal(resolveGestureSide(499, rect), 'brightness');
  assert.equal(resolveGestureSide(500, rect), 'volume');
  assert.equal(resolveGestureSide(820, rect), 'volume');
});

test('computeGestureTargetValue increases on upward swipe, decreases on downward swipe, and clamps safely', () => {
  const volUp = computeGestureTargetValue({
    kind: 'volume',
    startValue: 0.5,
    startY: 300,
    currentY: 200,
    stageHeight: 400,
  });
  assert.ok(volUp > 0.5 && volUp <= 1);

  const volDownClamped = computeGestureTargetValue({
    kind: 'volume',
    startValue: 0.2,
    startY: 100,
    currentY: 500,
    stageHeight: 400,
  });
  assert.equal(volDownClamped, 0);

  const brightUpClamped = computeGestureTargetValue({
    kind: 'brightness',
    startValue: DEFAULT_BRIGHTNESS,
    startY: 400,
    currentY: 0,
    stageHeight: 400,
  });
  assert.equal(brightUpClamped, MAX_BRIGHTNESS);

  const brightDownClamped = computeGestureTargetValue({
    kind: 'brightness',
    startValue: 0.4,
    startY: 50,
    currentY: 450,
    stageHeight: 400,
  });
  assert.equal(brightDownClamped, MIN_BRIGHTNESS);

  assert.equal(clampVolume(1.4), 1);
  assert.equal(clampVolume(-0.2), 0);
  assert.equal(clampBrightness(0.05), MIN_BRIGHTNESS);
  assert.equal(clampBrightness(2.5), MAX_BRIGHTNESS);
  assert.equal(brightnessToFillRatio(MIN_BRIGHTNESS), 0);
  assert.equal(brightnessToFillRatio(MAX_BRIGHTNESS), 1);
  assert.equal(fillRatioToBrightness(0), MIN_BRIGHTNESS);
  assert.equal(fillRatioToBrightness(1), MAX_BRIGHTNESS);
});

test('Android / mobile orientation lock requests landscape with landscape-primary fallback and unlocks cleanly', async () => {
  assert.equal(
    isMobileFullscreenDevice(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36',
      5,
      412,
    ),
    true,
  );
  assert.equal(
    isMobileFullscreenDevice(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36',
      0,
      900,
    ),
    false,
  );

  const calls: string[] = [];
  let unlocked = false;
  const okPrimary = await lockLandscapeOrientation({
    orientation: {
      lock: async (mode: string) => {
        calls.push(mode);
      },
      unlock: () => {
        unlocked = true;
      },
    },
  });
  assert.equal(okPrimary, true);
  assert.deepEqual(calls, ['landscape']);

  // Fallback when 'landscape' rejects but 'landscape-primary' succeeds
  const fallbackCalls: string[] = [];
  const okFallback = await lockLandscapeOrientation({
    orientation: {
      lock: async (mode: string) => {
        fallbackCalls.push(mode);
        if (mode === 'landscape') throw new Error('unsupported generic landscape');
      },
    },
  });
  assert.equal(okFallback, true);
  assert.deepEqual(fallbackCalls, ['landscape', 'landscape-primary']);

  assert.equal(
    unlockScreenOrientation({
      orientation: {
        unlock: () => {
          unlocked = true;
        },
      },
    }),
    true,
  );
  assert.equal(unlocked, true);

  // Desktop without lock API resolves false without throwing
  assert.equal(await lockLandscapeOrientation({}), false);
  assert.equal(unlockScreenOrientation({}), false);
});
