import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRegionCounts,
  curateWorldCatalog,
  deserializeWorldCatalog,
  isNigerianChannel,
  mapWorldGroupToCategory,
  matchesWorldRegion,
  resolveChannelWorldRegion,
  serializeWorldCatalog,
} from './worldCatalog';
import { BUILTIN_CHANNELS } from './channels';
import {
  CHANNEL_NUMBER_RANGES,
  findChannelByNumber,
  searchGlobalChannels,
} from './channelGuide';
import { filterChannels } from './channelFilters';

test('curated built-in Nigerian flagship channels (Channels TV, TVC, STV, Galaxy TV, AIT, Arise, Wazobia) are immediately searchable', () => {
  const expectedQueries = [
    { query: 'Channels TV', expectedId: 'channels-tv-nigeria' },
    { query: 'TVC', expectedId: 'tvc-nigeria' },
    { query: 'STV', expectedId: 'stv-silverbird-nigeria' },
    { query: 'Silverbird', expectedId: 'stv-silverbird-nigeria' },
    { query: 'Galaxy TV', expectedId: 'galaxy-tv-nigeria' },
    { query: 'AIT', expectedId: 'ait-nigeria' },
    { query: 'Arise News', expectedId: 'arise-news-nigeria' },
    { query: 'Wazobia', expectedId: 'wazobia-max-tv-nigeria' },
    { query: 'Soundcity', expectedId: 'soundcity-tv-nigeria' },
  ];

  for (const { query, expectedId } of expectedQueries) {
    const hits = searchGlobalChannels(BUILTIN_CHANNELS, query, 5);
    assert.ok(
      hits.some((ch) => ch.id === expectedId),
      `Expected search "${query}" to include "${expectedId}"`,
    );
  }

  assert.equal(findChannelByNumber(BUILTIN_CHANNELS, '139')?.id, 'channels-tv-nigeria');
  assert.equal(findChannelByNumber(BUILTIN_CHANNELS, '140')?.id, 'tvc-nigeria');
  assert.equal(findChannelByNumber(BUILTIN_CHANNELS, '141')?.id, 'stv-silverbird-nigeria');
  assert.equal(findChannelByNumber(BUILTIN_CHANNELS, '142')?.id, 'galaxy-tv-nigeria');
  assert.equal(findChannelByNumber(BUILTIN_CHANNELS, '143')?.id, 'ait-nigeria');
});

test('worldCatalog maps continents accurately for Africa, Europe, Americas, Asia, Middle East, and Oceania', () => {
  assert.equal(
    resolveChannelWorldRegion({ countryCode: 'NG', countryName: 'Nigeria', name: 'TVC' }),
    'Africa',
  );
  assert.equal(
    resolveChannelWorldRegion({ countryCode: 'GH', countryName: 'Ghana', name: 'Joy News' }),
    'Africa',
  );
  assert.equal(
    resolveChannelWorldRegion({ countryCode: 'KE', countryName: 'Kenya', name: 'Citizen TV' }),
    'Africa',
  );
  assert.equal(
    resolveChannelWorldRegion({ countryCode: 'DE', countryName: 'Germany', name: 'DW' }),
    'Europe',
  );
  assert.equal(
    resolveChannelWorldRegion({ countryCode: 'US', countryName: 'United States', name: 'CBS' }),
    'Americas',
  );
  assert.equal(
    resolveChannelWorldRegion({ countryCode: 'JP', countryName: 'Japan', name: 'NHK' }),
    'Asia',
  );
  assert.equal(
    resolveChannelWorldRegion({ countryCode: 'QA', countryName: 'Qatar', name: 'Al Jazeera' }),
    'Middle East',
  );
  assert.equal(
    resolveChannelWorldRegion({ countryCode: 'AU', countryName: 'Australia', name: 'ABC Australia' }),
    'Oceania',
  );

  assert.equal(
    isNigerianChannel({ countryCode: 'NG', countryName: 'Nigeria' }),
    true,
  );
  assert.equal(
    matchesWorldRegion({ countryCode: 'NG', countryName: 'Nigeria', name: 'TVC' }, 'Nigeria'),
    true,
  );
  assert.equal(
    matchesWorldRegion({ countryCode: 'NG', countryName: 'Nigeria', name: 'TVC' }, 'Africa'),
    true,
  );
  assert.equal(
    matchesWorldRegion({ countryCode: 'GH', countryName: 'Ghana', name: 'TV3' }, 'Nigeria'),
    false,
  );
});

test('curateWorldCatalog filters non-HLS/geo-blocked feeds, prioritizes Nigeria & Africa, and round-trips compact serialization', () => {
  const ngSample = `#EXTM3U
#EXTINF:-1 tvg-id="TVC.ng" tvg-logo="https://cdn.example/tvc.png" group-title="News",TVC (Nigeria) (1080p)
https://tvce.gridpapaservers.com/TVCSEPT/ngrp:myStream_all/playlist.m3u8
#EXTINF:-1 tvg-id="GalaxyTV.ng" group-title="General",Galaxy TV (Nigeria) (1080p) [Not 24/7]
https://www.galaxytvonline.com/hls/flip/master.m3u8
`;

  const worldSample = `#EXTM3U
#EXTINF:-1 tvg-id="TVC.ng" group-title="News",TVC (Nigeria) (1080p)
https://tvce.gridpapaservers.com/TVCSEPT/ngrp:myStream_all/playlist.m3u8
#EXTINF:-1 tvg-id="CitizenTV.ke" group-title="General",Citizen TV Kenya (720p)
https://streams.kenya.example/citizen.m3u8
#EXTINF:-1 tvg-id="BBCNews.uk" group-title="News",BBC News UK [Geo-blocked]
https://streams.uk.example/bbc.m3u8
#EXTINF:-1 tvg-id="BadDash.us" group-title="Sports",Bad DASH Feed
https://streams.us.example/manifest.mpd
#EXTINF:-1 tvg-id="BadSrt.fr" group-title="General",Bad SRT Stream
srt://streams.fr.example:9000
#EXTINF:-1 tvg-id="NHK.jp" group-title="Culture",NHK World Japan (1080p)
https://streams.jp.example/nhk.m3u8
`;

  const curated = curateWorldCatalog({
    worldM3uText: worldSample,
    nigeriaM3uText: ngSample,
  });

  // Should deduplicate TVC, keep Galaxy TV (NG allows daytime stations), Citizen TV, NHK;
  // skip BBC [Geo-blocked], Bad DASH (.mpd), and Bad SRT (srt://).
  assert.equal(curated.length, 4);
  assert.equal(curated[0].countryCode, 'NG');
  assert.equal(curated[1].countryCode, 'NG');
  assert.ok(curated.some((c) => c.name.includes('Citizen TV') && c.countryCode === 'KE'));
  assert.ok(curated.some((c) => c.name.includes('NHK World') && c.countryCode === 'JP'));
  assert.equal(curated.some((c) => c.name.includes('BBC News')), false);
  assert.equal(curated.some((c) => c.streamUrl?.endsWith('.mpd')), false);

  const payload = serializeWorldCatalog(curated, '2026-12-16T00:00:00.000Z');
  assert.equal(payload.version, 1);
  assert.equal(payload.count, 4);
  assert.equal(payload.nigeriaCount, 2);
  assert.equal(payload.africaCount, 3);
  assert.equal(payload.countryCount, 3);

  const hydrated = deserializeWorldCatalog(payload, CHANNEL_NUMBER_RANGES.world);
  assert.equal(hydrated.length, 4);
  assert.equal(hydrated[0].channelNumber, 1001);
  assert.equal(hydrated[0].countryName, 'Nigeria');
  assert.equal(hydrated[2].countryName, 'Kenya');

  // Verify 4-digit channel number search and lookup work cleanly
  const found1001 = findChannelByNumber(hydrated, '1001');
  assert.equal(found1001?.id, hydrated[0].id);
  const searched1001 = searchGlobalChannels(hydrated, '1001', 5);
  assert.equal(searched1001[0]?.channelNumber, 1001);

  // Verify region filter & region counts
  const counts = buildRegionCounts(hydrated);
  assert.equal(counts.ALL, 4);
  assert.equal(counts.Nigeria, 2);
  assert.equal(counts.Africa, 3);
  assert.equal(counts.Asia, 1);

  const africaFiltered = filterChannels({
    channels: hydrated,
    view: 'discover',
    category: 'All Channels',
    region: 'Africa',
    query: '',
    favoriteIds: new Set(),
    preScopedCategory: true,
  });
  assert.equal(africaFiltered.length, 3);
  assert.equal(mapWorldGroupToCategory('General', 'Galaxy TV'), 'General');
  assert.equal(mapWorldGroupToCategory('Business', 'Bloomberg'), 'News');
});
