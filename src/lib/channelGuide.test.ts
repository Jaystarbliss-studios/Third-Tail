import test from 'node:test';
import assert from 'node:assert/strict';
import {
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
import { parseM3U } from './m3uParser';

test('3-digit channel numbering, formatting, and direct lookup work cleanly', () => {
  assert.equal(formatChannelNumber(101), '101');
  assert.equal(formatChannelNumber(7), '007');
  assert.equal(formatChannelNumber(undefined), '---');

  const found103 = findChannelByNumber(BUILTIN_CHANNELS, '103');
  assert.equal(found103?.id, 'red-bull-tv');

  const found108 = findChannelByNumber(BUILTIN_CHANNELS, 108);
  assert.equal(found108?.id, 'dw-deutsch');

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

  const germanOnly = filterChannels({
    channels: BUILTIN_CHANNELS,
    view: 'discover',
    category: 'Featured',
    query: '',
    favoriteIds: new Set(),
    language: 'German',
    preScopedCategory: true,
  });
  assert.equal(germanOnly.length, 1);
  assert.equal(germanOnly[0].id, 'dw-deutsch');

  const alphaAsc = sortChannels(BUILTIN_CHANNELS, 'name-asc');
  assert.equal(alphaAsc[0].name, 'Africanews Français');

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
    seekableEnd: 122,
    currentTime: 119.5,
    pausedSeconds: 0,
  });
  assert.equal(onLive.isBehindLive, false);
  assert.equal(onLive.lagSeconds, 3);

  const behindBySeekable = computeLiveEdgeLagSeconds({
    liveSyncPosition: 145,
    seekableEnd: 148,
    currentTime: 120,
    pausedSeconds: 0,
  });
  assert.equal(behindBySeekable.isBehindLive, true);
  assert.equal(behindBySeekable.lagSeconds, 28);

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
    108,
  );
});
