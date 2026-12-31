import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { rallyDevHarness } from '../src/vite.ts';

test('the charset is declared before the harness, within the first bytes of the page', async () => {
  const root = fileURLToPath(new URL('../../../games/sumo/client', import.meta.url));
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true },
    plugins: [rallyDevHarness({ gameDir: '..' })],
  });
  try {
    const page = await server.transformIndexHtml(
      '/',
      '<!doctype html><html><head><title>x</title></head><body></body></html>',
    );
    const at = page.search(/<meta charset="UTF-8"/i);
    assert.ok(at > 0 && at < 1024, `charset at ${at}`);
    assert.ok(at < page.indexOf('<script data-rally-dev-harness'), 'before the harness');
  } finally {
    await server.close();
  }
});
