import assert from 'node:assert/strict';
import test from 'node:test';
import { VITE_NO_HMR_CLIENT_MODULE } from './viteClientShim';

test('viteClientShim has zero WebSocket references and exports required Vite client API', async () => {
  assert.equal(/\bWebSocket\b/.test(VITE_NO_HMR_CLIENT_MODULE), false);

  const dataUrl = `data:text/javascript;base64,${Buffer.from(VITE_NO_HMR_CLIENT_MODULE, 'utf8').toString('base64')}`;
  const mod = (await import(dataUrl)) as {
    updateStyle: unknown;
    removeStyle: unknown;
    createHotContext: (owner: string) => Record<string, unknown>;
    injectQuery: (url: string, q: string) => string;
    ErrorOverlay: unknown;
  };

  assert.equal(typeof mod.updateStyle, 'function');
  assert.equal(typeof mod.removeStyle, 'function');
  assert.equal(typeof mod.createHotContext, 'function');
  assert.equal(typeof mod.injectQuery, 'function');
  assert.equal(typeof mod.ErrorOverlay, 'function');

  const hot = mod.createHotContext('/src/index.css');
  assert.equal(hot.ownerPath, '/src/index.css');
  assert.equal(typeof hot.accept, 'function');
  assert.equal(typeof hot.prune, 'function');
  assert.equal(typeof hot.dispose, 'function');

  assert.equal(mod.injectQuery('/src/App.tsx?foo=1#bar', 't=123'), '/src/App.tsx?t=123&foo=1#bar');
  assert.equal(mod.injectQuery('https://example.com/a.js', 't=123'), 'https://example.com/a.js');
});
