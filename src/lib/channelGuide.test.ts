import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHANNEL_NUMBER_RANGES,
  assignChannelNumbers,
  buildLanguageBuckets,
  computeLiveEdgeLagSeconds,
  findChannelByNumber,
  formatChannelNumber,
  getAdjacentChannel,
  resolveChannelLanguage,
  searchGlobalChannels,
  sortChannels,
} from './channelGuide';
import { BUILTIN_CHANNELS } from './channels';
import { filterChannels } from './channelFilters';
import {
  ALL_DYNAMIC_FEED_KEYS,
  IPTV_CATEGORY_FEEDS,
  curateCategoryFeedChannelsSplit,
} from './iptvFeeds';
import { parseM3U } from './m3uParser';

test('3-digit channel numbering, formatting, and direct lookup work cleanly', () => {
  assert.equal(formatChannelNumber(101), '101');
  assert.equal(formatChannelNumber(7), '007');
  assert.equal(formatChannelNumber(undefined), '---');

  const found103 = findChannelByNumber(BUILTIN_CHANNELS, '103');
  assert.equal(found103?.id, 'red-bull-tv');

  const found119 = findChannelByNumber(BUILTIN_CHANNELS, 119);
  assert.equal(found119?.id, 'dw-deutsch');

  assert.equal(findChannelByNumber(BUILTIN_CHANNELS, '999'), null);

  const numbered = assignChannelNumbers(
    [
      {
        id: 'dyn-1',
        name: 'ARD Tagesschau24',
        category: 'News',
        sourceType: 'Live HLS',
        countryCode: 'DE',
        countryName: 'Germany',
      },
      {
        id: 'dyn-2',
        name: 'TV5Monde',
        category: 'News',
        sourceType: 'Live HLS',
        countryCode: 'FR',
        countryName: 'France',
      },
    ],
    201,
  );
  assert.equal(numbered[0].channelNumber, 201);
  assert.equal(numbered[0].language, 'German');
  assert.equal(numbered[1].channelNumber, 202);
  assert.equal(numbered[1].language, 'French');
});

test('language detection handles explicit tvg-language, title cues, and country fallbacks', () => {
  assert.equal(
    resolveChannelLanguage({
      name: 'Channel X',
      language: 'deu',
      countryCode: 'US',
    }),
    'German',
  );
  assert.equal(
    resolveChannelLanguage({
      name: 'DW English',
      countryCode: 'DE',
    }),
    'English',
  );
  assert.equal(
    resolveChannelLanguage({
      name: 'France 24 Français',
      countryCode: 'FR',
    }),
    'French',
  );
  assert.equal(
    resolveChannelLanguage({
      name: 'NHK World',
      countryCode: 'JP',
    }),
    'Japanese',
  );
  assert.equal(
    resolveChannelLanguage({
      name: 'Mystery Feed',
    }),
    'Other',
  );

  const parsed = parseM3U(
    `#EXTM3U
#EXTINF:-1 tvg-id="ZDF.de" tvg-language="German" group-title="News",ZDF Live
https://example.com/zdf.m3u8
`,
  );
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].language, 'German');
});

test('language filtering, bucket aggregation, sorting, and global search prioritize exact 3-digit numbers', () => {
  const buckets = buildLanguageBuckets(BUILTIN_CHANNELS);
  assert.equal(buckets[0].language, 'English');
  assert.ok(buckets.some((b) => b.language === 'German' && b.count >= 1));
  assert.ok(buckets.some((b) => b.language === 'French' && b.count >= 1));
  assert.ok(buckets.some((b) => b.language === 'Arabic' && b.count >= 1));
  assert.ok(buckets.some((b) => b.language === 'Spanish' && b.count >= 1));

  const germanOnly = filterChannels({
    channels: BUILTIN_CHANNELS,
    view: 'discover',
    category: 'All Channels',
    query: '',
    favoriteIds: new Set(),
    language: 'German',
  });
  assert.equal(germanOnly.length, 1);
  assert.equal(germanOnly[0].id, 'dw-deutsch');

  const alphaAsc = sortChannels(BUILTIN_CHANNELS, 'name-asc');
  assert.equal(alphaAsc[0].name, '1KZN TV');

  const search104 = searchGlobalChannels(BUILTIN_CHANNELS, '104');
  assert.equal(search104[0]?.id, 'nasa-tv-public');

  const searchGerman = searchGlobalChannels(BUILTIN_CHANNELS, 'german');
  assert.equal(searchGerman[0]?.id, 'dw-deutsch');
});

test('circular Previous and Next channel navigation wraps cleanly at boundaries', () => {
  const prevFromFirst = getAdjacentChannel(
    BUILTIN_CHANNELS,
    BUILTIN_CHANNELS[0].id,
    'prev',
  );
  assert.equal(prevFromFirst?.id, BUILTIN_CHANNELS[BUILTIN_CHANNELS.length - 1].id);

  const nextFromLast = getAdjacentChannel(
    BUILTIN_CHANNELS,
    BUILTIN_CHANNELS[BUILTIN_CHANNELS.length - 1].id,
    'next',
  );
  assert.equal(nextFromLast?.id, BUILTIN_CHANNELS[0].id);

  const nextFromFirst = getAdjacentChannel(
    BUILTIN_CHANNELS,
    BUILTIN_CHANNELS[0].id,
    'next',
  );
  assert.equal(nextFromFirst?.id, BUILTIN_CHANNELS[1].id);
});

test('live-edge lag calculation detects paused/delayed live streams accurately', () => {
  const onLive = computeLiveEdgeLagSeconds({
    liveSyncPosition: 120,
    seekableEnd: 144,
    currentTime: 119.5,
    pausedSeconds: 0,
  });
  assert.equal(onLive.isBehindLive, false);
  assert.equal(onLive.lagSeconds, 1);

  const behindBySyncPos = computeLiveEdgeLagSeconds({
    liveSyncPosition: 145,
    seekableEnd: 168,
    currentTime: 120,
    pausedSeconds: 0,
  });
  assert.equal(behindBySyncPos.isBehindLive, true);
  assert.equal(behindBySyncPos.lagSeconds, 25);

  const behindByPauseTimer = computeLiveEdgeLagSeconds({
    liveSyncPosition: null,
    seekableEnd: null,
    currentTime: 50,
    pausedSeconds: 9,
  });
  assert.equal(behindByPauseTimer.isBehindLive, true);
  assert.equal(behindByPauseTimer.lagSeconds, 9);
});

test('country resolution, country buckets, and Watch Page URL routing work cleanly', async () => {
  const {
    buildCountryBuckets,
    buildWatchPath,
    parseAppRoute,
    resolveChannelCountry,
    resolveChannelFromRouteRef,
  } = await import('./channelGuide');

  assert.equal(resolveChannelCountry(BUILTIN_CHANNELS[0]), 'Germany');
  const countryBuckets = buildCountryBuckets(BUILTIN_CHANNELS);
  assert.ok(countryBuckets.some((b) => b.country === 'Germany' && b.count >= 2));
  assert.ok(countryBuckets.some((b) => b.country === 'Qatar' && b.count >= 2));

  const qatarOnly = filterChannels({
    channels: BUILTIN_CHANNELS,
    view: 'discover',
    category: 'Featured',
    query: '',
    favoriteIds: new Set(),
    country: 'Qatar',
    preScopedCategory: true,
  });
  assert.equal(qatarOnly.length, 2);
  assert.ok(qatarOnly.every((c) => c.countryName === 'Qatar'));

  assert.deepEqual(parseAppRoute('/'), { page: 'browse', section: 'discover' });
  assert.deepEqual(parseAppRoute('/favorites'), {
    page: 'browse',
    section: 'favorites',
  });
  assert.deepEqual(parseAppRoute('/watch/103'), {
    page: 'watch',
    channelRef: '103',
  });
  assert.equal(buildWatchPath(BUILTIN_CHANNELS[2]), '/watch/103');
  assert.equal(
    resolveChannelFromRouteRef(BUILTIN_CHANNELS, '103')?.id,
    'red-bull-tv',
  );
  assert.equal(
    resolveChannelFromRouteRef(BUILTIN_CHANNELS, 'dw-deutsch')?.channelNumber,
    119,
  );
});

test('dynamic feed 3-digit channel ranges are non-overlapping, include FIFA+ & WWE/Wildlife/Discovery, and filter out DASH .mpd', () => {
  const ranges: Array<{ key: string; start: number; end: number }> = [
    { key: 'featured', start: CHANNEL_NUMBER_RANGES.featured, end: CHANNEL_NUMBER_RANGES.featured + BUILTIN_CHANNELS.length - 1 },
  ];
  for (const key of ALL_DYNAMIC_FEED_KEYS) {
    const start = CHANNEL_NUMBER_RANGES[key];
    const limit = IPTV_CATEGORY_FEEDS[key].limit;
    ranges.push({ key, start, end: start + limit - 1 });
  }
  ranges.sort((a, b) => a.start - b.start);
  for (let i = 1; i < ranges.length; i++) {
    assert.ok(
      ranges[i].start > ranges[i - 1].end,
      `Range overlap between ${ranges[i - 1].key} (${ranges[i - 1].start}-${ranges[i - 1].end}) and ${ranges[i].key} (${ranges[i].start}-${ranges[i].end})`,
    );
  }
  assert.ok(ranges[ranges.length - 1].end < CHANNEL_NUMBER_RANGES.geo);

  // Verify user-requested flagship channels are built-in & immediately searchable
  assert.ok(findChannelByNumber(BUILTIN_CHANNELS, '127')?.name.includes('FIFA+'));
  assert.ok(findChannelByNumber(BUILTIN_CHANNELS, '128')?.name.includes('TNA Wrestling'));
  assert.equal(findChannelByNumber(BUILTIN_CHANNELS, '129')?.name, 'WWE');
  assert.equal(findChannelByNumber(BUILTIN_CHANNELS, '131')?.name, 'Nat Geo Wild');
  assert.equal(findChannelByNumber(BUILTIN_CHANNELS, '132')?.name, 'Discovery Family');

  const curated = curateCategoryFeedChannelsSplit(
    [
      {
        id: 'fifa-1',
        name: 'FIFA+ Women (1080p)',
        category: 'Sports',
        sourceType: 'Live HLS',
        countryName: 'International',
        streamUrl: 'https://a62dad94.wurl.com/master/fifa.m3u8',
      },
      {
        id: 'dash-1',
        name: 'Unplayable DASH Stream',
        category: 'Sports',
        sourceType: 'Live HLS',
        countryName: 'Japan',
        streamUrl: 'https://example.com/stream/manifest.mpd',
      },
      {
        id: 'obscure-1',
        name: 'AAA Regional Bowling',
        category: 'Sports',
        sourceType: 'Live HLS',
        countryName: 'United States',
        streamUrl: 'http://obscure.example.org/live.m3u8',
      },
      {
        id: 'bein-1',
        name: 'beIN SPORTS XTRA (1080p)',
        category: 'Sports',
        sourceType: 'Live HLS',
        countryName: 'United States',
        streamUrl: 'https://bein-esp-xumo.amagi.tv/playlist.m3u8',
      },
      {
        id: 'nfl-1',
        name: 'NFL Channel (1080p)',
        category: 'Sports',
        sourceType: 'Live HLS',
        countryName: 'United States',
        streamUrl: 'https://amg001-nfl.amagi.tv/playlist.m3u8',
      },
    ],
    'Sports',
    10,
  );

  assert.equal(curated.channels.some((c) => /fifa\+/i.test(c.name)), true);
  assert.equal(curated.channels.some((c) => c.streamUrl?.endsWith('.mpd')), false);
  assert.equal(curated.channels.length, 4);
  assert.equal(
    curated.channels[curated.channels.length - 1].id,
    'obscure-1',
    'Expected recognized HD broadcasters (beIN, FIFA+, NFL) to rank ahead of obscure HTTP feeds',
  );
});

