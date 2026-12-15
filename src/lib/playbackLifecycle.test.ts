import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRelayTargetUrl,
  isHlsManifestResponse,
  rewriteHlsManifest,
} from './hlsRewrite';
import {
  SAME_ORIGIN_HLS_RELAY_PATH,
  buildProxiedHlsUrl,
  isKnownCorsBlockedHost,
  isSameOriginProxyBase,
  normalizeProxyBaseUrl,
  shouldPreferProxyFirst,
} from './proxyConfig';
import {
  cancelPlaybackAttempt,
  createPlaybackAttemptState,
  onHlsError,
  onInitialLoadTimeout,
  onManifestParsed,
  onNativeVideoError,
  onPostStartStallTimeout,
  onVideoPlayable,
  type PlaybackAttemptContext,
} from './playbackLifecycle';
import {
  buildStreamFailureDiagnostic,
  getPlayerModeDescription,
  sanitizeDiagnosticText,
} from './playerDiagnostics';

function makeContext(
  overrides: Partial<PlaybackAttemptContext> = {},
): PlaybackAttemptContext {
  return {
    attemptId: 1,
    channelId: 'ch-test',
    channelName: 'Test Live TV',
    streamUrl: 'https://cdn.example.com/live/master.m3u8',
    sourceMode: 'direct',
    proxyBaseUrl: SAME_ORIGIN_HLS_RELAY_PATH,
    hasFallback: false,
    ...overrides,
  };
}

test('hlsRewrite rewrites relative paths, absolute URLs, and URI attributes cleanly while blocking SSRF entries', () => {
  const baseUrl = new URL(
    'https://ipv4.pluto.tv/api/tn/video/playout/v2/stitch/hls/channel/123/master.m3u8',
  );
  assert.equal(isHlsManifestResponse(baseUrl, 'application/x-mpegURL'), true);
  assert.equal(
    isHlsManifestResponse(new URL('https://cdn.example.com/seg01.ts'), 'video/mp2t'),
    false,
  );

  const sample = [
    '#EXTM3U',
    '#EXT-X-KEY:METHOD=AES-128,URI="keys/enc.key"',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="EN",URI="../audio/en.m3u8"',
    '#EXTINF:6.0,',
    'variant_720p/index.m3u8',
    '#EXTINF:6.0,',
    'https://siloh-ns1.plutotv.net/290_Nickelodeon/seg01.ts',
    '#EXTINF:6.0,',
    'http://169.254.169.254/latest/meta-data',
  ].join('\n');

  const rewritten = rewriteHlsManifest(sample, baseUrl, SAME_ORIGIN_HLS_RELAY_PATH);

  assert.ok(
    rewritten.includes(
      'URI="/api/hls-proxy?url=' +
        encodeURIComponent(
          'https://ipv4.pluto.tv/api/tn/video/playout/v2/stitch/hls/channel/123/keys/enc.key',
        ),
    ),
  );
  assert.ok(
    rewritten.includes(
      '/api/hls-proxy?url=' +
        encodeURIComponent(
          'https://siloh-ns1.plutotv.net/290_Nickelodeon/seg01.ts',
        ),
    ),
  );
  // Private cloud metadata IP inside an untrusted manifest must NEVER be rewritten to the relay
  assert.equal(
    rewritten.includes('/api/hls-proxy?url=http%3A%2F%2F169.254.169.254'),
    false,
  );

  assert.equal(
    buildRelayTargetUrl('https://proxy.example.workers.dev/', 'https://cdn.example.com/a.m3u8'),
    'https://proxy.example.workers.dev/?url=https%3A%2F%2Fcdn.example.com%2Fa.m3u8',
  );
});

test('proxyConfig supports both built-in same-origin relay and external Cloudflare Worker URLs + smart pre-routing', () => {
  assert.equal(
    normalizeProxyBaseUrl('/api/hls-proxy'),
    SAME_ORIGIN_HLS_RELAY_PATH,
  );
  assert.equal(isSameOriginProxyBase('/api/hls-proxy'), true);
  assert.equal(isSameOriginProxyBase('https://proxy.workers.dev'), false);

  assert.equal(
    buildProxiedHlsUrl('/api/hls-proxy', 'https://jmp2.uk/plu-123.m3u8'),
    '/api/hls-proxy?url=https%3A%2F%2Fjmp2.uk%2Fplu-123.m3u8',
  );

  // Known CORS-blocking hosts route directly through CORS relay on first load
  assert.equal(isKnownCorsBlockedHost('https://jmp2.uk/plu-656df599c0fc8800089c75ab.m3u8'), true);
  assert.equal(isKnownCorsBlockedHost('https://ipv4.pluto.tv/stitch/master.m3u8'), true);
  assert.equal(isKnownCorsBlockedHost('https://i.mjh.nz/.r/10shake-nsw.m3u8'), true);
  assert.equal(isKnownCorsBlockedHost('https://dwamdstream102.akamaized.net/hls/live/index.m3u8'), false);

  assert.equal(shouldPreferProxyFirst('https://jmp2.uk/plu-123.m3u8', 'https:'), true);
  assert.equal(shouldPreferProxyFirst('http://legacy.example.com/live.m3u8', 'https:'), true);
  assert.equal(shouldPreferProxyFirst('https://dwamdstream102.akamaized.net/hls/live/index.m3u8', 'https:'), false);
});

test('MANIFEST_PARSED never marks playback started; post-manifest segment failure is properly handled', () => {
  const state = createPlaybackAttemptState(1);
  const ctx = makeContext({ proxyBaseUrl: null });

  assert.equal(onManifestParsed(state, 1).action, 'manifest-parsed');
  assert.equal(state.manifestParsed, true);
  assert.equal(state.started, false);

  const segFail = onHlsError(state, 1, ctx, {
    fatal: true,
    type: 'networkError',
    details: 'fragLoadError',
    responseCode: 404,
  });
  assert.equal(segFail.action, 'fail');
  if (segFail.action === 'fail') {
    assert.equal(segFail.diagnostic.failureStage, 'manifest-parsed-awaiting-media');
    assert.equal(segFail.diagnostic.resource, 'segment');
    assert.equal(segFail.diagnostic.httpStatus, 404);
  }
});

test('Direct HLS CORS error escalates immediately to CORS relay without wasting retries', () => {
  const state = createPlaybackAttemptState(1);
  const ctx = makeContext({ sourceMode: 'direct', proxyBaseUrl: '/api/hls-proxy' });

  const decision = onHlsError(state, 1, ctx, {
    fatal: false,
    type: 'networkError',
    details: 'manifestLoadError',
    responseCode: 0,
  });
  assert.equal(decision.action, 'escalate-to-proxy');
  if (decision.action === 'escalate-to-proxy') {
    assert.equal(decision.diagnostic.category, 'cors');
  }
});

test('Direct HTTP 403 retries once via relay, and a proxied HTTP 403 fails cleanly with real status', () => {
  const directState = createPlaybackAttemptState(1);
  const directDecision = onHlsError(
    directState,
    1,
    makeContext({ sourceMode: 'direct', proxyBaseUrl: '/api/hls-proxy' }),
    {
      fatal: true,
      type: 'networkError',
      details: 'manifestLoadError',
      responseCode: 403,
    },
  );
  assert.equal(directDecision.action, 'escalate-to-proxy');

  const proxiedState = createPlaybackAttemptState(2);
  const proxiedDecision = onHlsError(
    proxiedState,
    2,
    makeContext({ attemptId: 2, sourceMode: 'proxied', proxyBaseUrl: '/api/hls-proxy' }),
    {
      fatal: true,
      type: 'networkError',
      details: 'manifestLoadError',
      responseCode: 403,
    },
  );
  assert.equal(proxiedDecision.action, 'fail');
  if (proxiedDecision.action === 'fail') {
    assert.equal(proxiedDecision.diagnostic.httpStatus, 403);
    assert.equal(proxiedDecision.diagnostic.category, 'access-restricted');
  }
});

test('Fatal media errors, post-start stalls, channel switches, native errors, and credential redaction behave cleanly', () => {
  // Fatal media error: bounded 3x recovery (with audio codec swap on attempt 2)
  const mediaState = createPlaybackAttemptState(1);
  const mediaCtx = makeContext();
  const m1 = onHlsError(mediaState, 1, mediaCtx, {
    fatal: true,
    type: 'mediaError',
    details: 'bufferAppendError',
  });
  assert.equal(m1.action, 'recover-media');
  const m2 = onHlsError(mediaState, 1, mediaCtx, {
    fatal: true,
    type: 'mediaError',
    details: 'bufferAppendError',
  });
  assert.equal(m2.action, 'recover-media');
  if (m2.action === 'recover-media') {
    assert.equal(m2.swapAudioCodec, true);
  }
  assert.equal(
    onHlsError(mediaState, 1, mediaCtx, {
      fatal: true,
      type: 'mediaError',
      details: 'bufferAppendError',
    }).action,
    'recover-media',
  );
  const fourthMedia = onHlsError(mediaState, 1, mediaCtx, {
    fatal: true,
    type: 'mediaError',
    details: 'bufferAppendError',
  });
  assert.equal(fourthMedia.action, 'fail');

  // Post-start stall recovery resets on genuine playback resume
  const stallState = createPlaybackAttemptState(2);
  const stallCtx = makeContext({ attemptId: 2, proxyBaseUrl: null });
  onManifestParsed(stallState, 2);
  onVideoPlayable(stallState, 2);
  assert.equal(onInitialLoadTimeout(stallState, 2, stallCtx).action, 'ignore');
  const s1 = onPostStartStallTimeout(stallState, 2, stallCtx);
  assert.equal(s1.action, 'recover-stall');
  if (s1.action === 'recover-stall') {
    assert.equal(s1.jumpToLiveEdge, true);
  }
  onVideoPlayable(stallState, 2);
  assert.equal(stallState.postStartStallRecoveries, 0);

  // Channel switch cancels prior attempt so stale events are ignored
  cancelPlaybackAttempt(stallState);
  assert.equal(onPostStartStallTimeout(stallState, 3, stallCtx).action, 'ignore');

  // Native MediaError decode
  const nativeState = createPlaybackAttemptState(4);
  const nativeDecision = onNativeVideoError(
    nativeState,
    4,
    makeContext({ attemptId: 4, proxyBaseUrl: null }),
    3,
  );
  assert.equal(nativeDecision.action, 'fail');

  // Credential redaction & mode descriptions
  const cleaned = sanitizeDiagnosticText(
    'Error at https://user:secret@iptv.example.com/live/user/secret/42.m3u8?token=tok123',
  );
  assert.equal(cleaned.includes('secret'), false);
  assert.equal(cleaned.includes('tok123'), false);
  assert.match(getPlayerModeDescription('proxied', 'built-in-server'), /same-origin CORS relay/i);

  const diag = buildStreamFailureDiagnostic({
    channelId: 'ch-1',
    channelName: 'Sample',
    playerMode: 'proxied',
    failureStage: 'initial-load',
    hlsErrorType: 'networkError',
    hlsErrorDetail: 'manifestLoadError',
    httpStatus: 504,
    errorTypeHint: 'networkError',
  });
  assert.equal(diag.httpStatus, 504);
  assert.equal(diag.category, 'expired-or-offline');
});

test('Active live TV playback survives transient 5xx/404/aborted blips and runs bounded recovery + backoff schedule', async () => {
  const {
    getReconnectDelayMs,
    resetPostStartRecoveries,
    shouldAutoFallbackToYouTube,
  } = await import('./playbackLifecycle');

  const liveState = createPlaybackAttemptState(10);
  const liveCtx = makeContext({
    attemptId: 10,
    sourceMode: 'proxied',
    proxyBaseUrl: '/api/hls-proxy',
  });
  onManifestParsed(liveState, 10);
  onVideoPlayable(liveState, 10);

  // Non-fatal 502/503/504/404 sliding-window segment blips during live playback are ignored so hls.js retries silently
  assert.equal(
    onHlsError(liveState, 10, liveCtx, {
      fatal: false,
      type: 'networkError',
      details: 'fragLoadError',
      responseCode: 503,
      resource: 'segment',
    }).action,
    'ignore',
  );
  assert.equal(
    onHlsError(liveState, 10, liveCtx, {
      fatal: false,
      type: 'networkError',
      details: 'fragLoadError',
      responseCode: 404,
      resource: 'segment',
    }).action,
    'ignore',
  );

  // Fatal mid-stream network error triggers live-edge recovery + quality step-down before failing into No Signal
  const r1 = onHlsError(liveState, 10, liveCtx, {
    fatal: true,
    type: 'networkError',
    details: 'fragLoadError',
    responseCode: 0,
    resource: 'segment',
  });
  assert.equal(r1.action, 'recover-network');
  if (r1.action === 'recover-network') {
    assert.equal(r1.jumpToLiveEdge, true);
    assert.equal(r1.stepDownQuality, false);
  }

  const r2 = onHlsError(liveState, 10, liveCtx, {
    fatal: true,
    type: 'networkError',
    details: 'fragLoadError',
    responseCode: 0,
    resource: 'segment',
  });
  assert.equal(r2.action, 'recover-network');
  if (r2.action === 'recover-network') {
    assert.equal(r2.stepDownQuality, true);
  }

  // Sustained smooth playback resets counters
  resetPostStartRecoveries(liveState);
  assert.equal(liveState.postStartNetworkRecoveries, 0);

  // Exhausting all 4 post-start network recoveries finally transitions to fail (TV No Signal auto-reconnect)
  for (let i = 0; i < 4; i++) {
    assert.equal(
      onHlsError(liveState, 10, liveCtx, {
        fatal: true,
        type: 'networkError',
        details: 'levelLoadTimeOut',
      }).action,
      'recover-network',
    );
  }
  assert.equal(
    onHlsError(liveState, 10, liveCtx, {
      fatal: true,
      type: 'networkError',
      details: 'levelLoadTimeOut',
    }).action,
    'fail',
  );

  // Reconnect backoff schedule grows smoothly and caps cleanly
  assert.equal(getReconnectDelayMs(0), 1500);
  assert.equal(getReconnectDelayMs(1), 3000);
  assert.equal(getReconnectDelayMs(2), 5000);
  assert.equal(getReconnectDelayMs(5), 15000);
  assert.equal(getReconnectDelayMs(20), 15000);

  // Auto-fallback to YouTube only happens on initial tune-in, never mid-broadcast
  assert.equal(shouldAutoFallbackToYouTube(false, true), true);
  assert.equal(shouldAutoFallbackToYouTube(true, true), false);
  assert.equal(shouldAutoFallbackToYouTube(false, false), false);
});

test('parseM3U preserves iptv-org #EXTVLCOPT http-referrer & http-user-agent and triggers proxy-first routing', async () => {
  const { parseM3U } = await import('./m3uParser');
  const sample = `#EXTM3U
#EXTINF:-1 tvg-id="Demo.us" group-title="Sports",Demo Sports HD
#EXTVLCOPT:http-referrer=https://broadcaster.example/live
#EXTVLCOPT:http-user-agent=Mozilla/5.0 CustomPlayer/1.0
https://cdn.broadcaster.example/live/index.m3u8
`;
  const channels = parseM3U(sample, { playlistId: 'iptv-test' });
  assert.equal(channels.length, 1);
  assert.equal(channels[0].streamReferer, 'https://broadcaster.example/live');
  assert.equal(channels[0].streamUserAgent, 'Mozilla/5.0 CustomPlayer/1.0');
  assert.equal(
    shouldPreferProxyFirst(
      channels[0].streamUrl!,
      'https:',
      Boolean(channels[0].streamReferer || channels[0].streamUserAgent),
    ),
    true,
  );
  const relayUrl = buildProxiedHlsUrl(
    '/api/hls-proxy',
    channels[0].streamUrl!,
    channels[0].streamReferer,
    channels[0].streamUserAgent,
  );
  assert.ok(relayUrl.includes('referer='));
  assert.ok(relayUrl.includes('ua='));
});
