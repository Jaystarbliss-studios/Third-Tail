import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeImportedCategory,
  parseM3U,
  transformXtreamStreams,
} from './m3uParser';
import {
  isPrivateOrReservedIp,
  sanitizeMediaUrl,
  validatePublicHttpUrl,
} from './urlSecurity';
import {
  classifyHlsDiagnostic,
  getActiveSourceLabel,
  getYouTubeEmbedUrl,
} from './playerDiagnostics';
import {
  buildProxiedHlsUrl,
  isMixedContentStream,
  normalizeProxyBaseUrl,
} from './proxyConfig';
import {
  IPTV_CATEGORY_FEEDS,
  buildCountryFilterBuckets,
  categoryToFeedKey,
  curateCategoryFeedChannels,
  curateCategoryFeedChannelsSplit,
  extractCountryCode,
  isGeoBlockedOrIntermittentChannel,
  resolveCountryName,
  stripGeoBlockedLabel,
} from './iptvFeeds';
import {
  formatEpgStartTime,
  formatEpgTimeRange,
  getEpgProgressPercent,
  lookupEpgForChannel,
  parseXmltvNowAndNext,
  parseXmltvTimestamp,
  parseXtreamShortEpg,
  safeDecodeBase64Utf8,
} from './epgParser';
import {
  cleanWhisperCaption,
  computeRmsEnergy,
  findEnglishSubtitleTrackIndex,
  isAllZeroPcm,
  resampleTo16kMono,
} from './audioResampler';
import {
  filterChannels,
  filterPersistableM3uChannels,
  filterPersistableM3uPlaylists,
  mergeImportedPlaylist,
  recordRecentlyWatched,
} from './channelFilters';
import { BUILTIN_CHANNELS } from './channels';
import worker, { resetRateLimitStore } from '../../cloudflare-worker/worker.js';

test('parseM3U extracts #EXTINF attributes, logos, groups, and sanitizes unsafe schemes', () => {
  const sampleM3u = `#EXTM3U
#EXTINF:-1 tvg-id="nick.us" tvg-name="Nickelodeon" tvg-logo="https://cdn.example.com/nick.png" group-title="Kids & Family",Nickelodeon HD
https://streams.example.com/nick/index.m3u8
#EXTINF:-1 tvg-logo="javascript:alert(1)" group-title="Motorsport",Racing Live
https://streams.example.com/race/master.m3u8
#EXTINF:-1 group-title="Bad Scheme",Malicious Entry
javascript:alert(2)
`;

  const parsed = parseM3U(sampleM3u, { playlistId: 'pl-1' });
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].name, 'Nickelodeon HD');
  assert.equal(parsed[0].tvgId, 'nick.us');
  assert.equal(parsed[0].countryCode, 'US');
  assert.equal(parsed[0].countryName, 'United States');
  assert.equal(parsed[0].category, 'Kids');
  assert.equal(parsed[1].category, 'Sports');
  assert.equal(parsed[1].logoUrl, undefined);
  assert.equal(parsed[1].countryName, 'Unknown Region');
});

test('transformXtreamStreams marks channels as ephemeralSource xtream so they stay out of localStorage', () => {
  const channels = transformXtreamStreams({
    serverUrl: 'https://iptv.provider.example:8443/',
    username: 'alice',
    password: 'secret pass',
    categories: [{ category_id: '7', category_name: 'Documentary Nature' }],
    streams: [
      {
        stream_id: 402,
        name: 'Earth Docs',
        category_id: '7',
        stream_icon: 'https://cdn.provider.example/earth.png',
      },
    ],
    playlistId: 'xt-1',
  });

  assert.equal(channels.length, 1);
  assert.equal(channels[0].category, 'Documentary');
  assert.equal(channels[0].ephemeralSource, 'xtream');
  assert.equal(channels[0].xtreamStreamId, '402');
  assert.equal(filterPersistableM3uChannels(channels).length, 0);
  assert.equal(
    filterPersistableM3uPlaylists([
      {
        id: 'xt-1',
        name: 'Xtream',
        sourceType: 'xtream',
        sourceLabel: 'iptv.provider.example',
        importedAt: '2026-01-01T00:00:00.000Z',
        channelCount: 1,
      },
    ]).length,
    0,
  );
});

test('urlSecurity blocks localhost, private/link-local IPs, embedded creds, and prefers https when scheme omitted', () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('0.0.0.0'), true);
  assert.equal(isPrivateOrReservedIp('10.0.0.15'), true);
  assert.equal(isPrivateOrReservedIp('172.20.1.5'), true);
  assert.equal(isPrivateOrReservedIp('192.168.1.1'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('fe80::1'), true);
  assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);

  assert.equal(validatePublicHttpUrl('http://localhost:3000/test.m3u').ok, false);
  assert.equal(validatePublicHttpUrl('http://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(validatePublicHttpUrl('https://user:pass@example.com/a.m3u').ok, false);
  assert.equal(sanitizeMediaUrl('javascript:alert(1)'), undefined);
});

test('3-stage proxyConfig and playerDiagnostics helpers construct valid URLs and labels', () => {
  assert.equal(
    normalizeProxyBaseUrl('https://third-tail-proxy.example.workers.dev/'),
    'https://third-tail-proxy.example.workers.dev',
  );
  assert.equal(normalizeProxyBaseUrl('javascript:alert(1)'), null);

  assert.equal(
    buildProxiedHlsUrl(
      'https://third-tail-proxy.example.workers.dev',
      'http://stream.example.com/live/master.m3u8',
    ),
    'https://third-tail-proxy.example.workers.dev/?url=http%3A%2F%2Fstream.example.com%2Flive%2Fmaster.m3u8',
  );

  assert.equal(isMixedContentStream('http://a.com/x.m3u8', 'https:'), true);
  assert.equal(isMixedContentStream('https://a.com/x.m3u8', 'https:'), false);
  assert.equal(isMixedContentStream('http://a.com/x.m3u8', 'http:'), false);

  assert.equal(getActiveSourceLabel('direct'), 'Live HLS');
  assert.equal(getActiveSourceLabel('proxied'), 'Proxied HLS');
  assert.equal(
    getYouTubeEmbedUrl({ type: 'youtube-video', videoId: 'jfKfPfyJRdk' }),
    'https://www.youtube.com/embed/jfKfPfyJRdk?autoplay=1&mute=1&rel=0&cc_load_policy=1&cc_lang_pref=en',
  );
  assert.equal(
    getYouTubeEmbedUrl({ type: 'youtube-playlist', playlistId: 'UU5M_h2S8Ldoc9M6f7B-_m6A' }),
    'https://www.youtube.com/embed?listType=playlist&list=UU5M_h2S8Ldoc9M6f7B-_m6A&autoplay=1&mute=1&rel=0&cc_load_policy=1&cc_lang_pref=en',
  );
  assert.equal(
    getYouTubeEmbedUrl({
      type: 'youtube-channel-link',
      channelUrl: 'https://www.youtube.com/@cartoonnetwork',
    }),
    null,
  );
  assert.equal(
    classifyHlsDiagnostic({ errorType: 'networkError', responseCode: 0 }),
    'Blocked by stream CORS policy',
  );
});

test('iptvFeeds prioritizes HTTPS streams ahead of HTTP, deduplicates, and caps at 100', () => {
  assert.equal(Object.keys(IPTV_CATEGORY_FEEDS).length, 6);
  assert.equal(categoryToFeedKey('Sports'), 'sports');
  assert.equal(categoryToFeedKey('Featured'), null);

  assert.equal(isGeoBlockedOrIntermittentChannel('ESPN [Geo-blocked]'), true);
  assert.equal(isGeoBlockedOrIntermittentChannel('Rally TV [Not 24/7]'), true);
  assert.equal(isGeoBlockedOrIntermittentChannel('Red Bull TV (1080p)'), false);

  const sampleFeed = [
    {
      id: '1',
      tvgId: 'http.us',
      name: 'HTTP Channel',
      category: 'Custom' as const,
      sourceType: 'Live HLS' as const,
      streamUrl: 'http://cdn.example.com/a.m3u8',
      countryName: 'Unknown Region',
    },
    {
      id: '2',
      tvgId: 'https.de',
      name: 'HTTPS Channel',
      category: 'Custom' as const,
      sourceType: 'Live HLS' as const,
      streamUrl: 'https://cdn.example.com/b.m3u8',
      countryName: 'Unknown Region',
    },
    {
      id: '3',
      name: 'Duplicate HTTPS',
      category: 'Custom' as const,
      sourceType: 'Live HLS' as const,
      streamUrl: 'https://cdn.example.com/b.m3u8',
      countryName: 'Unknown Region',
    },
    {
      id: '4',
      name: 'Broken Local',
      category: 'Custom' as const,
      sourceType: 'Live HLS' as const,
      streamUrl: 'http://localhost:8000/bad.m3u8',
      countryName: 'Unknown Region',
    },
    {
      id: '5',
      tvgId: 'BBCNews.uk@SD',
      name: 'BBC News (720p) [Geo-blocked]',
      category: 'Custom' as const,
      sourceType: 'Live HLS' as const,
      streamUrl: 'https://cdn.example.com/geo-uk.m3u8',
      countryName: 'Unknown Region',
    },
    {
      id: '6',
      tvgId: 'CBCNews.ca',
      name: 'CBC News [Geo-blocked]',
      category: 'Custom' as const,
      sourceType: 'Live HLS' as const,
      streamUrl: 'https://cdn.example.com/geo-ca.m3u8',
      countryName: 'Unknown Region',
    },
    {
      id: '7',
      name: 'Event Feed [Not 24/7]',
      category: 'Custom' as const,
      sourceType: 'Live HLS' as const,
      streamUrl: 'https://cdn.example.com/not247.m3u8',
      countryName: 'Unknown Region',
    },
  ];

  const curated = curateCategoryFeedChannels(sampleFeed, 'Sports', 100);
  assert.equal(curated.length, 2);
  assert.equal(curated[0].name, 'HTTPS Channel');
  assert.equal(curated[0].tvgId, 'https.de');
  assert.equal(curated[0].countryCode, 'DE');
  assert.equal(curated[0].countryName, 'Germany');
  assert.equal(curated[0].category, 'Sports');
  assert.equal(curated[1].name, 'HTTP Channel');
  assert.equal(curated[1].countryCode, 'US');
  assert.equal(curated[1].countryName, 'United States');

  const split = curateCategoryFeedChannelsSplit(sampleFeed, 'Sports', 100);
  assert.equal(split.channels.length, 2);
  assert.equal(split.geoRestrictedChannels.length, 2);
  assert.equal(split.geoRestrictedChannels[0].isGeoRestricted, true);
  assert.equal(split.geoRestrictedChannels[0].name, 'BBC News (720p)');
  assert.equal(split.geoRestrictedChannels[0].countryCode, 'GB');
  assert.equal(split.geoRestrictedChannels[0].countryName, 'United Kingdom');
  assert.equal(split.geoRestrictedChannels[1].name, 'CBC News');
  assert.equal(split.geoRestrictedChannels[1].countryCode, 'CA');
  assert.equal(split.geoRestrictedChannels[1].countryName, 'Canada');
});

test('country extraction, Intl.DisplayNames resolution, and country filter buckets work accurately', () => {
  assert.equal(extractCountryCode('CNN.us'), 'US');
  assert.equal(extractCountryCode('ITV1.uk@HD'), 'GB');
  assert.equal(extractCountryCode('NHKWorld.jp'), 'JP');
  assert.equal(extractCountryCode('NoCountry'), undefined);
  assert.equal(extractCountryCode('NoCountry', 'ca'), 'CA');

  assert.equal(resolveCountryName('US'), 'United States');
  assert.equal(resolveCountryName('UK'), 'United Kingdom');
  assert.equal(resolveCountryName('CA'), 'Canada');
  assert.equal(resolveCountryName(undefined), 'Unknown Region');

  assert.equal(
    stripGeoBlockedLabel('TSN 1 (1080p) [Geo-blocked]'),
    'TSN 1 (1080p)',
  );

  const buckets = buildCountryFilterBuckets([
    { id: 'a', name: 'A', category: 'Sports', sourceType: 'Live HLS', countryName: 'Unknown Region' },
    { id: 'b', name: 'B', category: 'Sports', sourceType: 'Live HLS', countryCode: 'CA', countryName: 'Canada' },
    { id: 'c', name: 'C', category: 'Sports', sourceType: 'Live HLS', countryCode: 'US', countryName: 'United States' },
    { id: 'd', name: 'D', category: 'Sports', sourceType: 'Live HLS', countryCode: 'US', countryName: 'United States' },
  ]);
  assert.equal(buckets.length, 3);
  assert.equal(buckets[0].countryName, 'United States');
  assert.equal(buckets[0].count, 2);
  assert.equal(buckets[1].countryName, 'Canada');
  assert.equal(buckets[1].count, 1);
  assert.equal(buckets[2].countryName, 'Unknown Region');
});

const TEST_WORKER_ENV = {
  PROXY_AUTH_TOKEN: 'test-worker-secret-token',
  ALLOWED_UPSTREAM_HOSTS:
    'example.com,cdn.broadcaster.example,edge.broadcaster.example',
};

test('Cloudflare Worker handles OPTIONS CORS preflight with Expose-Headers * and blocks SSRF targets', async () => {
  resetRateLimitStore();
  const preflight = await worker.fetch(
    new Request('https://proxy.workers.dev/?url=https://example.com/a.m3u8', {
      method: 'OPTIONS',
    }),
    TEST_WORKER_ENV,
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(preflight.headers.get('Access-Control-Expose-Headers'), '*');

  const ssrfBlocked = await worker.fetch(
    new Request('https://proxy.workers.dev/?url=http://169.254.169.254/latest/meta-data', {
      headers: { 'X-Proxy-Token': TEST_WORKER_ENV.PROXY_AUTH_TOKEN },
    }),
    TEST_WORKER_ENV,
  );
  assert.equal(ssrfBlocked.status, 400);

  const loopbackBlocked = await worker.fetch(
    new Request('https://proxy.workers.dev/?url=http://localhost:3000/secret', {
      headers: { 'X-Proxy-Token': TEST_WORKER_ENV.PROXY_AUTH_TOKEN },
    }),
    TEST_WORKER_ENV,
  );
  assert.equal(loopbackBlocked.status, 400);
});

test('Cloudflare Worker GET /region returns request.cf.country with browser-to-worker scope and no-store', async () => {
  resetRateLimitStore();
  const reqWithCf = new Request('https://proxy.workers.dev/region');
  Object.defineProperty(reqWithCf, 'cf', { value: { country: 'CA' } });
  const resWithCf = await worker.fetch(reqWithCf, {});
  assert.equal(resWithCf.status, 200);
  assert.equal(resWithCf.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(resWithCf.headers.get('Cache-Control'), 'no-store');
  const payloadWithCf = (await resWithCf.json()) as {
    countryCode: string | null;
    scope: string;
    note: string;
  };
  assert.equal(payloadWithCf.countryCode, 'CA');
  assert.equal(payloadWithCf.scope, 'browser-to-worker');
  assert.match(payloadWithCf.note, /browser-to-Worker/i);

  const reqNoCf = new Request('https://proxy.workers.dev/region');
  const resNoCf = await worker.fetch(reqNoCf, {});
  assert.equal(resNoCf.status, 200);
  const payloadNoCf = (await resNoCf.json()) as {
    countryCode: string | null;
    scope: string;
  };
  assert.equal(payloadNoCf.countryCode, null);
  assert.equal(payloadNoCf.scope, 'browser-to-worker');
});

test('Cloudflare Worker rewrites M3U8 relative paths, absolute URLs, and URI attributes cleanly for approved hosts', async () => {
  resetRateLimitStore();
  const originalFetch = globalThis.fetch;
  const sampleManifest = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    '#EXT-X-KEY:METHOD=AES-128,URI="keys/enc.key"',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="English",URI="../audio/en.m3u8"',
    '#EXTINF:6.0,',
    'segment01.ts',
    '#EXTINF:6.0,',
    'https://edge.broadcaster.example/live/segment02.ts',
  ].join('\n');

  globalThis.fetch = (async () =>
    new Response(sampleManifest, {
      status: 200,
      headers: { 'content-type': 'application/vnd.apple.mpegurl' },
    })) as typeof fetch;

  try {
    const res = await worker.fetch(
      new Request(
        'https://proxy.workers.dev/?url=' +
          encodeURIComponent('https://cdn.broadcaster.example/hls/channel/index.m3u8') +
          '&referer=' +
          encodeURIComponent('https://broadcaster.example/'),
        {
          headers: { 'X-Proxy-Token': TEST_WORKER_ENV.PROXY_AUTH_TOKEN },
        },
      ),
      TEST_WORKER_ENV,
    );

    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
    const rewritten = await res.text();

    assert.ok(
      rewritten.includes(
        'URI="https://proxy.workers.dev/?url=' +
          encodeURIComponent('https://cdn.broadcaster.example/hls/channel/keys/enc.key'),
      ),
    );
    assert.ok(
      rewritten.includes(
        'URI="https://proxy.workers.dev/?url=' +
          encodeURIComponent('https://cdn.broadcaster.example/hls/audio/en.m3u8'),
      ),
    );
    assert.ok(
      rewritten.includes(
        'https://proxy.workers.dev/?url=' +
          encodeURIComponent('https://cdn.broadcaster.example/hls/channel/segment01.ts'),
      ),
    );
    assert.ok(
      rewritten.includes(
        'https://proxy.workers.dev/?url=' +
          encodeURIComponent('https://edge.broadcaster.example/live/segment02.ts'),
      ),
    );
    // Header-authenticated requests must not leak the proxy token into rewritten manifest URLs
    assert.equal(rewritten.includes(TEST_WORKER_ENV.PROXY_AUTH_TOKEN), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('recordRecentlyWatched, channel filtering, and playlist merge work cleanly', () => {
  let recents: string[] = [];
  for (let i = 1; i <= 10; i++) {
    recents = recordRecentlyWatched(recents, `ch-${i}`);
  }
  assert.equal(recents.length, 8);
  assert.equal(recents[0], 'ch-10');

  const matches = filterChannels({
    channels: BUILTIN_CHANNELS,
    view: 'discover',
    category: 'Featured',
    query: 'red bull',
    favoriteIds: new Set(),
    preScopedCategory: true,
  });
  assert.equal(matches.length, 1);
  assert.equal(matches[0].id, 'red-bull-tv');

  const merged = mergeImportedPlaylist({
    existingChannels: [],
    existingPlaylists: [],
    newPlaylist: {
      id: 'pl-kids',
      name: 'Demo Kids',
      sourceType: 'm3u',
      sourceLabel: 'iptv-org.github.io',
      importedAt: '2026-01-01T00:00:00.000Z',
      channelCount: 1,
    },
    newChannels: [
      {
        id: 'pl-kids-1',
        name: 'Kids Channel 1',
        category: 'Kids',
        sourceType: 'Live HLS',
        streamUrl: 'https://example.com/kids.m3u8',
        playlistId: 'pl-kids',
        countryName: 'Unknown Region',
      },
    ],
  });
  assert.equal(merged.playlists.length, 1);
  assert.equal(normalizeImportedCategory('World Sports'), 'Sports');
});

test('XMLTV EPG parser extracts only Now Playing and Up Next programs per tvg-id', () => {
  const nowMs = Date.UTC(2026, 11, 13, 14, 30, 0);
  assert.equal(
    parseXmltvTimestamp('20261213140000 +0000'),
    Date.UTC(2026, 11, 13, 14, 0, 0),
  );
  assert.equal(
    parseXmltvTimestamp('20261213160000 +0200'),
    Date.UTC(2026, 11, 13, 14, 0, 0),
  );

  const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
<tv>
  <programme start="20261213120000 +0000" stop="20261213130000 +0000" channel="DWEnglish.de">
    <title lang="en">Past Bulletin</title>
  </programme>
  <programme start="20261213140000 +0000" stop="20261213150000 +0000" channel="DWEnglish.de">
    <title lang="en">DW News Live</title>
    <desc lang="en">Global headlines and analysis.</desc>
  </programme>
  <programme start="20261213150000 +0000" stop="20261213160000 +0000" channel="DWEnglish.de">
    <title lang="en">Global 3000</title>
  </programme>
  <programme start="20261213160000 +0000" stop="20261213170000 +0000" channel="DWEnglish.de">
    <title lang="en">Later Program</title>
  </programme>
</tv>`;

  const programs = parseXmltvNowAndNext(sampleXml, nowMs);
  const matched = lookupEpgForChannel(programs, { tvgId: 'dwenglish.de' });
  assert.ok(matched);
  assert.equal(matched.now?.title, 'DW News Live');
  assert.equal(matched.now?.description, 'Global headlines and analysis.');
  assert.equal(matched.next?.title, 'Global 3000');
  assert.equal(
    getEpgProgressPercent(matched.now!.start, matched.now!.end, nowMs),
    50,
  );
  assert.ok(formatEpgTimeRange(matched.now!.start, matched.now!.end).includes('–'));
});

test('audioResampler downsamples to 16kHz, detects zeroed CORS PCM, cleans captions, and picks English tracks', () => {
  const input48k = new Float32Array(4800);
  for (let i = 0; i < input48k.length; i++) {
    input48k[i] = Math.sin((2 * Math.PI * 440 * i) / 48000) * 0.5;
  }
  const downsampled = resampleTo16kMono(input48k, 48000);
  assert.equal(downsampled.length, 1600);
  assert.ok(computeRmsEnergy(downsampled) > 0.2);
  assert.equal(isAllZeroPcm(downsampled), false);
  assert.equal(isAllZeroPcm(new Float32Array(1600)), true);

  assert.equal(cleanWhisperCaption('  [BLANK_AUDIO]  '), '');
  assert.equal(cleanWhisperCaption('  Breaking   news from Berlin. '), 'Breaking news from Berlin.');

  assert.equal(
    findEnglishSubtitleTrackIndex([
      { lang: 'fr', name: 'Français' },
      { lang: 'eng', name: 'English CC' },
    ]),
    1,
  );
  assert.equal(
    findEnglishSubtitleTrackIndex([{ lang: 'es', name: 'Español' }]),
    -1,
  );
});

test('Xtream Short EPG safely Base64-decodes UTF-8 titles/descriptions and returns unified now + next', () => {
  const nowSec = Math.floor(Date.UTC(2026, 11, 13, 14, 20, 0) / 1000);
  const startNow = Math.floor(Date.UTC(2026, 11, 13, 14, 0, 0) / 1000);
  const endNow = Math.floor(Date.UTC(2026, 11, 13, 15, 0, 0) / 1000);
  const startNext = endNow;
  const endNext = Math.floor(Date.UTC(2026, 11, 13, 16, 0, 0) / 1000);

  const b64 = (s: string) => Buffer.from(s, 'utf-8').toString('base64');

  assert.equal(safeDecodeBase64Utf8(b64('Café Europa — Live')), 'Café Europa — Live');
  assert.equal(safeDecodeBase64Utf8('Plain Fallback Title'), 'Plain Fallback Title');

  const entry = parseXtreamShortEpg(
    {
      epg_listings: [
        {
          title: b64('Café Europa — Live'),
          description: b64('Live cultural roundup from Berlin & Paris.'),
          start_timestamp: String(startNow),
          stop_timestamp: String(endNow),
        },
        {
          title: b64('Evening World News'),
          start_timestamp: String(startNext),
          stop_timestamp: String(endNext),
        },
      ],
    },
    nowSec * 1000,
  );

  assert.equal(entry.now?.title, 'Café Europa — Live');
  assert.equal(entry.now?.description, 'Live cultural roundup from Berlin & Paris.');
  assert.equal(entry.next?.title, 'Evening World News');
  assert.match(formatEpgStartTime(entry.next!.start), /^\d{2}:\d{2}$/);
});
