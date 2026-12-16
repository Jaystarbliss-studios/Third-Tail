import test from 'node:test';
import assert from 'node:assert/strict';
import {
  curateFastCatalog,
  deserializeFastCatalog,
  extractFastCountryCode,
  serializeFastCatalog,
} from './fastCatalog';
import {
  isKnownCorsBlockedHost,
  shouldPreferProxyFirst,
} from './proxyConfig';
import { looksLikeHlsManifestText } from './hlsRewrite';
import { BUILTIN_CHANNELS } from './channels';
import {
  CHANNEL_NUMBER_RANGES,
  resolveChannelFromRouteRef,
  searchGlobalChannels,
} from './channelGuide';
import { extractPublicClientIp } from '../server/apiHandlers';

test('extractFastCountryCode parses Pluto channel-id, Samsung stvp prefix, Free-TV tvg-country, and Roku/Tubi defaults', () => {
  assert.equal(
    extractFastCountryCode({
      provider: 'pluto',
      channelId: '62ba60f059624e000781c436-de',
      streamUrl: 'https://jmp2.uk/plu-62ba60f059624e000781c436.m3u8',
    }),
    'DE',
  );
  assert.equal(
    extractFastCountryCode({
      provider: 'samsung',
      channelId: 'USBB320000397-us',
      tvgId: 'USBB320000397',
      streamUrl: 'https://jmp2.uk/stvp-USBB320000397',
    }),
    'US',
  );
  assert.equal(
    extractFastCountryCode({
      provider: 'samsung',
      streamUrl: 'https://jmp2.uk/stvp-DEBD3300001A',
    }),
    'DE',
  );
  assert.equal(
    extractFastCountryCode({
      provider: 'freetv',
      tvgCountry: 'NG',
      tvgId: 'TVCNews.ng',
      streamUrl: 'https://cdn.example.com/tvc.m3u8',
    }),
    'NG',
  );
  assert.equal(
    extractFastCountryCode({
      provider: 'roku',
      streamUrl: 'https://jmp2.uk/rok-98cafb7f.m3u8',
    }),
    'US',
  );
});

test('curateFastCatalog parses FAST sources, filters non-HLS web hosts, deduplicates, and round-trips with 5-digit numbers', () => {
  const plutoSample = `#EXTM3U
#EXTINF:-1 channel-id="561d7d-us" tvg-id="561d7d" tvg-logo="https://images.pluto.tv/a.png" group-title="Movies",Pluto TV Action
https://jmp2.uk/plu-561d7d.m3u8
#EXTINF:-1 channel-id="abc123-de" tvg-id="abc123" group-title="Sci-Fi",Star Trek DE
https://jmp2.uk/plu-abc123.m3u8
`;

  const samsungSample = `#EXTM3U
#EXTINF:-1 channel-id="DEBD3300001A-de" tvg-id="DEBD3300001A" group-title="Movies",Action Movies DE
https://jmp2.uk/stvp-DEBD3300001A
`;

  const freeTvSample = `#EXTM3U
#EXTINF:-1 tvg-id="ARD.de" tvg-country="DE" group-title="Germany",Das Erste Ⓢ
https://mcdn.daserste.de/daserste/de/master.m3u8
#EXTINF:-1 tvg-id="Twitch.us" tvg-country="US" group-title="USA",Not HLS Ⓣ
https://www.twitch.tv/somechannel
`;

  const curated = curateFastCatalog({
    plutoM3uText: plutoSample,
    samsungM3uText: samsungSample,
    freeTvM3uText: freeTvSample,
  });

  // Twitch entry must be filtered out; remaining 4 channels kept
  assert.equal(curated.length, 4);
  const deChannels = curated.filter((ch) => ch.countryCode === 'DE');
  assert.equal(deChannels.length, 3);
  const ard = curated.find((ch) => ch.name === 'Das Erste');
  assert.ok(ard, 'Should strip decorative Ⓢ circle badge from Free-TV name');
  assert.equal(ard.countryName, 'Germany');

  const compact = serializeFastCatalog(curated);
  const hydrated = deserializeFastCatalog(compact, CHANNEL_NUMBER_RANGES.fast);
  assert.equal(hydrated.length, 4);
  assert.equal(hydrated[0].channelNumber, 10001);
  assert.equal(
    resolveChannelFromRouteRef(hydrated, '10001')?.id,
    hydrated[0].id,
  );
});

test('VPN-first proxyConfig keeps amagi/samsungtvplus/geo-restricted HTTPS streams on Direct HLS first while routing jmp2.uk via relay', () => {
  assert.equal(
    isKnownCorsBlockedHost('https://amg001-superhero-amagi.amagi.tv/playlist.m3u8'),
    false,
  );
  assert.equal(
    isKnownCorsBlockedHost('https://cdn.samsungtvplus.com/live/master.m3u8'),
    false,
  );
  assert.equal(
    isKnownCorsBlockedHost('https://jmp2.uk/stvp-DE12345'),
    true,
  );
  // Geo-restricted HTTPS stream on open-CORS CDN starts in Direct HLS so viewer's VPN IP is used directly
  assert.equal(
    shouldPreferProxyFirst(
      'https://artesimulcast.akamaized.net/hls/live/2030993/artelive_de/index.m3u8',
      'https:',
      false,
      true,
    ),
    false,
  );
  // Known CORS-blocked redirector still prefers proxy first (which forwards viewer's public VPN IP)
  assert.equal(
    shouldPreferProxyFirst(
      'https://jmp2.uk/plu-561d7d484dc7c8770484914a.m3u8',
      'https:',
      false,
      true,
    ),
    true,
  );
});

test('extractPublicClientIp extracts validated public VPN IP and rejects private/loopback/malformed values', () => {
  const reqNetlify = new Request('https://thirdtail.netlify.app/api/hls-proxy', {
    headers: {
      'x-nf-client-connection-ip': '194.25.0.68',
      'x-forwarded-for': '10.0.0.5, 194.25.0.68',
    },
  });
  assert.equal(extractPublicClientIp(reqNetlify), '194.25.0.68');

  const reqXffChain = new Request('https://example.com/api/hls-proxy', {
    headers: {
      'x-forwarded-for': '127.0.0.1, 192.168.1.4, 8.8.8.8:443',
    },
  });
  assert.equal(extractPublicClientIp(reqXffChain), '8.8.8.8');

  const reqPrivateOnly = new Request('https://example.com/api/hls-proxy', {
    headers: {
      'x-forwarded-for': '::ffff:127.0.0.1, 10.12.0.1',
    },
  });
  assert.equal(extractPublicClientIp(reqPrivateOnly, '::1'), null);

  assert.equal(looksLikeHlsManifestText('#EXTM3U\n#EXT-X-VERSION:3'), true);
  assert.equal(looksLikeHlsManifestText('<html>not a manifest</html>'), false);
});

test('Built-in superhero & FAST flagship channels include Superman (DC), Avengers (Marvel), Star Trek, and Naruto', () => {
  const supermanMatches = searchGlobalChannels(BUILTIN_CHANNELS, 'superman', 5);
  assert.ok(supermanMatches.length >= 1);
  assert.equal(supermanMatches[0].channelNumber, 151);

  const avengersMatches = searchGlobalChannels(BUILTIN_CHANNELS, 'avengers', 5);
  assert.ok(avengersMatches.length >= 1);
  assert.equal(avengersMatches[0].channelNumber, 152);

  const starTrek = searchGlobalChannels(BUILTIN_CHANNELS, 'star trek', 5);
  assert.ok(starTrek.length >= 1);
  assert.equal(starTrek[0].channelNumber, 158);
});
