import test from 'node:test';
import assert from 'node:assert/strict';
import allChannelsFn from '../../netlify/functions/all-channels';
import categoryFeedFn from '../../netlify/functions/category-feed';
import epgFn from '../../netlify/functions/epg';
import hlsProxyStatusFn from '../../netlify/functions/hls-proxy-status';
import hlsProxyFn from '../../netlify/functions/hls-proxy';
import parseM3uFn from '../../netlify/functions/parse-m3u';
import xtreamFn from '../../netlify/functions/xtream';
import xtreamEpgFn from '../../netlify/functions/xtream-epg';
import worldChannelsFn from '../../netlify/functions/world-channels';
import fastChannelsFn from '../../netlify/functions/fast-channels';
import {
  isSameOriginOrLocalWebRequest,
  resetApiHandlerCachesForTests,
} from './apiHandlers';

test('Netlify hls-proxy-status returns available: true with no-store cache header', async () => {
  const prevNetlify = process.env.NETLIFY;
  process.env.NETLIFY = 'true';
  try {
    const res = await hlsProxyStatusFn();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const body = (await res.json()) as { available: boolean; mode: string };
    assert.equal(body.available, true);
    assert.equal(body.mode, 'netlify-function');
  } finally {
    if (prevNetlify === undefined) delete process.env.NETLIFY;
    else process.env.NETLIFY = prevNetlify;
  }
});

test('Netlify hls-proxy enforces CORS preflight, method allowlist, same-origin check, and SSRF protection', async () => {
  resetApiHandlerCachesForTests();

  // OPTIONS preflight
  const optRes = await hlsProxyFn(
    new Request('https://thirdtail.netlify.app/api/hls-proxy', {
      method: 'OPTIONS',
    }),
  );
  assert.equal(optRes.status, 204);
  assert.equal(optRes.headers.get('access-control-allow-origin'), '*');

  // Disallowed method
  const postRes = await hlsProxyFn(
    new Request('https://thirdtail.netlify.app/api/hls-proxy', {
      method: 'POST',
    }),
  );
  assert.equal(postRes.status, 405);

  // External origin rejected
  const crossOriginReq = new Request(
    'https://thirdtail.netlify.app/api/hls-proxy?url=https%3A%2F%2Fexample.com%2Fstream.m3u8',
    {
      method: 'GET',
      headers: {
        host: 'thirdtail.netlify.app',
        origin: 'https://evil-hotlinker.example',
      },
    },
  );
  assert.equal(isSameOriginOrLocalWebRequest(crossOriginReq), false);
  const crossRes = await hlsProxyFn(crossOriginReq);
  assert.equal(crossRes.status, 403);

  // Same-origin Netlify request allowed past origin check, then blocked by SSRF guard for metadata IP
  const ssrfRes = await hlsProxyFn(
    new Request(
      'https://thirdtail.netlify.app/api/hls-proxy?url=http%3A%2F%2F169.254.169.254%2Flatest%2Fmeta-data%2F',
      {
        method: 'GET',
        headers: {
          host: 'thirdtail.netlify.app',
          origin: 'https://thirdtail.netlify.app',
        },
      },
    ),
  );
  assert.equal(ssrfRes.status, 400);
  const ssrfBody = (await ssrfRes.json()) as { error: string };
  assert.match(ssrfBody.error, /private|loopback|blocked/i);

  // Missing url param
  const missingRes = await hlsProxyFn(
    new Request('https://thirdtail.netlify.app/api/hls-proxy', {
      method: 'GET',
      headers: { host: 'thirdtail.netlify.app' },
    }),
  );
  assert.equal(missingRes.status, 400);
});

test('Netlify category-feed validates category key and returns clean Animation JSON', async () => {
  resetApiHandlerCachesForTests();

  const badRes = await categoryFeedFn(
    new Request('https://thirdtail.netlify.app/api/category-feed?category=invalid-cat'),
  );
  assert.equal(badRes.status, 400);
  const badBody = (await badRes.json()) as { error: string };
  assert.match(badBody.error, /invalid category/i);

  const okRes = await categoryFeedFn(
    new Request('https://thirdtail.netlify.app/api/category-feed?category=animation'),
  );
  assert.equal(okRes.status, 200);
  assert.match(okRes.headers.get('content-type') || '', /application\/json/i);
  assert.match(okRes.headers.get('cdn-cache-control') || '', /max-age=3600/);
  const okBody = (await okRes.json()) as {
    category: string;
    key: string;
    channels: unknown[];
    geoRestrictedChannels: unknown[];
  };
  assert.equal(okBody.key, 'animation');
  assert.equal(okBody.category, 'Animation');
  assert.ok(Array.isArray(okBody.channels));
  assert.ok(Array.isArray(okBody.geoRestrictedChannels));
  assert.ok(okBody.channels.length > 0);
});

test('Netlify all-channels returns unified multi-category JSON payload', async () => {
  const res = await allChannelsFn();
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cdn-cache-control') || '', /max-age=3600/);
  const body = (await res.json()) as {
    feeds: Record<string, { channels: unknown[] }>;
    totalGlobal: number;
  };
  assert.ok(body.feeds.animation && body.feeds.animation.channels.length > 0);
  assert.ok(body.feeds.sports && body.feeds.sports.channels.length > 0);
  assert.ok(body.totalGlobal > 50);
});

test('Netlify world-channels serves thousands of global, African, and Nigerian channels safely under 6 MB limit', async () => {
  const res = await worldChannelsFn();
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cdn-cache-control') || '', /max-age=3600/);
  const rawText = await res.text();
  assert.ok(
    rawText.length < 4.5 * 1024 * 1024,
    `Expected compact world catalog payload < 4.5 MB, got ${(rawText.length / 1024 / 1024).toFixed(2)} MB`,
  );
  const body = JSON.parse(rawText) as {
    count: number;
    nigeriaCount: number;
    africaCount: number;
    countryCount: number;
    rows: unknown[];
  };
  assert.ok(body.count >= 2000, `Expected >= 2000 global channels, got ${body.count}`);
  assert.ok(body.nigeriaCount >= 20, `Expected >= 20 Nigerian channels, got ${body.nigeriaCount}`);
  assert.ok(body.africaCount >= 150, `Expected >= 150 African channels, got ${body.africaCount}`);
  assert.ok(body.countryCount >= 80, `Expected >= 80 countries, got ${body.countryCount}`);
});

test('Netlify fast-channels serves thousands of 24/7 FAST channels (Pluto, Samsung, Roku, Tubi, Free-TV) safely under 6 MB limit', async () => {
  const res = await fastChannelsFn();
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cdn-cache-control') || '', /max-age=3600/);
  const rawText = await res.text();
  assert.ok(
    rawText.length < 4.5 * 1024 * 1024,
    `Expected compact FAST catalog payload < 4.5 MB, got ${(rawText.length / 1024 / 1024).toFixed(2)} MB`,
  );
  const body = JSON.parse(rawText) as {
    count: number;
    countryCount: number;
    rows: unknown[];
  };
  assert.ok(body.count >= 2500, `Expected >= 2500 FAST channels, got ${body.count}`);
  assert.ok(body.countryCount >= 10, `Expected >= 10 countries in FAST catalog, got ${body.countryCount}`);
});

test('Netlify epg, parse-m3u, xtream, and xtream-epg validate inputs and reject SSRF targets', async () => {
  // EPG when unconfigured returns valid empty JSON
  const prevEpg = process.env.EPG_XML_URL;
  delete process.env.EPG_XML_URL;
  try {
    const epgRes = await epgFn();
    assert.equal(epgRes.status, 200);
    const epgBody = (await epgRes.json()) as {
      programs: Record<string, unknown>;
      configured: boolean;
    };
    assert.equal(epgBody.configured, false);
    assert.deepEqual(epgBody.programs, {});
  } finally {
    if (prevEpg !== undefined) process.env.EPG_XML_URL = prevEpg;
  }

  // parse-m3u blocks private network targets
  const m3uRes = await parseM3uFn(
    new Request('https://thirdtail.netlify.app/api/parse-m3u', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://127.0.0.1:8080/internal.m3u' }),
    }),
  );
  assert.equal(m3uRes.status, 400);

  // xtream requires credentials
  const xtreamMissingRes = await xtreamFn(
    new Request('https://thirdtail.netlify.app/api/xtream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ serverUrl: 'https://example.com' }),
    }),
  );
  assert.equal(xtreamMissingRes.status, 400);

  // xtream-epg validates streamId strictly
  const xtreamBadIdRes = await xtreamEpgFn(
    new Request('https://thirdtail.netlify.app/api/xtream/epg', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        serverUrl: 'https://example.com',
        username: 'u',
        password: 'p',
        streamId: '../etc/passwd',
      }),
    }),
  );
  assert.equal(xtreamBadIdRes.status, 400);
});
